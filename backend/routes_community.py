import asyncio
import json
import re
import secrets
import time
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from core import audit, current_user, db, has_role, new_id, next_seq, notify_approvers, now, now_iso, require, rider_query
from logic import ACTIVE_REG, profile_missing

router = APIRouter(prefix="/api")
P = {"_id": 0}
RIDER_PUBLIC = {"_id": 0, "id": 1, "name": 1, "rider_code": 1, "photo_path": 1, "club_id": 1, "last_seen_at": 1, "club_status": 1}
ONLINE_MIN = 3
OPEN_REG = ["PENDING_VERIFICATION", "NEEDS_INFORMATION", "VERIFIED", "PAYMENT_PENDING", "CONFIRMED"]


def online_since():
    return (now() - timedelta(minutes=ONLINE_MIN)).isoformat()


# ---------- clubs & membership ----------
@router.get("/clubs/{cid}")
async def club_detail(cid: str, user=Depends(current_user)):
    c = await db.clubs.find_one({"id": cid}, P)
    if not c:
        raise HTTPException(404, "Club not found")
    st = await db.states.find_one({"id": c.get("state_id")}, P)
    members = await db.users.find({"club_id": cid, "club_status": "verified"}, RIDER_PUBLIC).sort("name", 1).to_list(1000)
    since = online_since()
    for m in members:
        m["online"] = (m.pop("last_seen_at", None) or "") >= since
    mods = await db.users.find({"roles": "club_moderator", "club_scope": cid}, {"_id": 0, "name": 1, "rider_code": 1, "photo_path": 1}).to_list(20)
    return {**c, "zone": st["name"] if st else None, "members": members, "moderators": mods,
            "pending_count": await db.users.count_documents({"club_id": cid, "club_status": "pending"})}


class JoinIn(BaseModel):
    membership_ref: str = ""
    message: str = ""


@router.post("/clubs/{cid}/join")
async def join_club(cid: str, body: JoinIn, user=Depends(current_user)):
    c = await db.clubs.find_one({"id": cid, "status": "active"}, P)
    if not c:
        raise HTTPException(404, "Club not found")
    if user.get("club_status") == "verified" and user.get("club_id") != cid:
        if await db.registrations.find_one({"rider_id": user["id"], "status": {"$in": OPEN_REG}}):
            raise HTTPException(400, "You have an active NERM registration with your current club. Leave after the event or ask the NERM team.")
    if user.get("club_id") == cid and user.get("club_status") in ("pending", "verified"):
        raise HTTPException(400, "You have already requested to join / are a member of this club")
    await db.users.update_one({"id": user["id"]}, {"$set": {"club_id": cid, "club_status": "pending", "membership_ref": body.membership_ref,
                                                            "join_message": body.message, "join_requested_at": now_iso()}})
    await audit(user, "club.join_requested", "club", cid)
    await notify_approvers(f"{user['name']} requested to join {c['name']} — awaiting approval",
                           kind="club", link="/admin/members", club_id=cid, exclude_uid=user["id"])
    return {"ok": True}


@router.post("/me/club/leave")
async def leave_club(user=Depends(current_user)):
    if await db.registrations.find_one({"rider_id": user["id"], "status": {"$in": OPEN_REG}}):
        raise HTTPException(400, "You have an active NERM registration; you cannot leave your club now")
    await db.users.update_one({"id": user["id"]}, {"$set": {"club_id": "", "club_status": "none"}})
    await audit(user, "club.left", "club", user.get("club_id") or "")
    return {"ok": True}


@router.get("/members/online")
async def online_members(user=Depends(current_user)):
    items = await db.users.find({"last_seen_at": {"$gte": online_since()}, "status": {"$ne": "disabled"}}, RIDER_PUBLIC) \
        .sort("last_seen_at", -1).limit(100).to_list(100)
    clubs = {c["id"]: c["name"] for c in await db.clubs.find({}, {"_id": 0, "id": 1, "name": 1}).to_list(1000)}
    for i in items:
        i["club_name"] = clubs.get(i.get("club_id")) if i.get("club_status") == "verified" else None
        i.pop("last_seen_at", None)
    return {"count": len(items), "items": items}


@router.get("/me/notifications")
async def notifications(user=Depends(current_user)):
    return await db.notifications.find({"user_id": user["id"]}, P).sort("created_at", -1).limit(100).to_list(100)


@router.post("/me/notifications/read")
async def notifications_read(user=Depends(current_user)):
    await db.notifications.update_many({"user_id": user["id"]}, {"$set": {"read": True}})
    return {"ok": True}


@router.delete("/me/notifications")
async def notifications_clear(user=Depends(current_user)):
    res = await db.notifications.delete_many({"user_id": user["id"]})
    return {"ok": True, "deleted": res.deleted_count}


@router.delete("/me/notifications/{nid}")
async def notification_dismiss(nid: str, user=Depends(current_user)):
    res = await db.notifications.delete_one({"id": nid, "user_id": user["id"]})
    if not res.deleted_count:
        raise HTTPException(404, "Notification not found")
    return {"ok": True}


NOTIF_PROTOCOL_VERSION = 1
NOTIF_POLL_SECONDS = 0.5
NOTIF_HEARTBEAT_SECONDS = 15.0
NOTIF_POLL_BATCH = 50
NOTIF_REPLAY_LIMIT = 100
MAX_NOTIF_STREAM_TOTAL = 500
MAX_NOTIF_STREAM_PER_USER = 10
_notif_stream_total = 0
_notif_stream_users: dict[str, int] = {}


def _notif_envelope(kind: str, data: dict, *, event_id: str | None = None, ts: str | None = None) -> dict:
    return {"v": NOTIF_PROTOCOL_VERSION, "type": kind, "id": event_id or new_id(), "ts": ts or now_iso(), "data": data}


def _notif_sse(event: dict) -> str:
    lines = [f"event: {event['type']}", f"id: {event['id']}", f"data: {json.dumps(event, default=str, separators=(',', ':'))}"]
    return "\n".join(lines) + "\n\n"


def _notif_after(cursor_at: str, cursor_id: str) -> dict:
    return {"$or": [{"created_at": {"$gt": cursor_at}}, {"created_at": cursor_at, "id": {"$gt": cursor_id}}]}


@router.get("/me/notifications/stream")
async def notifications_stream(request: Request, since: str = Query(default="", max_length=64),
                               after_id: str = Query(default="", max_length=64), user: dict = Depends(current_user)):
    global _notif_stream_total
    if _notif_stream_total >= MAX_NOTIF_STREAM_TOTAL or _notif_stream_users.get(user["id"], 0) >= MAX_NOTIF_STREAM_PER_USER:
        async def limited():
            event = _notif_envelope("error", {"code": "connection_limit", "message": "Too many notification connections. Close another tab and retry."})
            yield _notif_sse(event)
        return StreamingResponse(limited(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    async def events():
        global _notif_stream_total
        _notif_stream_total += 1
        _notif_stream_users[user["id"]] = _notif_stream_users.get(user["id"], 0) + 1
        try:
            if since:
                cursor_at, cursor_id = since, after_id
                replayed = 0
                while True:
                    batch = await db.notifications.find({"user_id": user["id"], **_notif_after(cursor_at, cursor_id)}, P) \
                        .sort([("created_at", 1), ("id", 1)]).limit(NOTIF_REPLAY_LIMIT).to_list(NOTIF_REPLAY_LIMIT)
                    for n in batch:
                        cursor_at, cursor_id = n["created_at"], n["id"]
                        replayed += 1
                        yield _notif_sse(_notif_envelope("notification", n, event_id=n["id"], ts=n["created_at"]))
                    if len(batch) < NOTIF_REPLAY_LIMIT:
                        break
                yield _notif_sse(_notif_envelope("ready", {"cursor": cursor_at, "cursor_id": cursor_id, "replayed": replayed}))
            else:
                latest = await db.notifications.find({"user_id": user["id"]}, P).sort([("created_at", -1), ("id", -1)]).limit(1).to_list(1)
                cursor_at = latest[0]["created_at"] if latest else now_iso()
                cursor_id = latest[0]["id"] if latest else ""
                yield _notif_sse(_notif_envelope("ready", {"cursor": cursor_at, "cursor_id": cursor_id, "replayed": 0}))
            last_beat = time.monotonic()
            while True:
                if await request.is_disconnected():
                    break
                batch = await db.notifications.find({"user_id": user["id"], **_notif_after(cursor_at, cursor_id)}, P) \
                    .sort([("created_at", 1), ("id", 1)]).limit(NOTIF_POLL_BATCH).to_list(NOTIF_POLL_BATCH)
                for n in batch:
                    cursor_at, cursor_id = n["created_at"], n["id"]
                    yield _notif_sse(_notif_envelope("notification", n, event_id=n["id"], ts=n["created_at"]))
                if batch:
                    last_beat = time.monotonic()
                    if len(batch) == NOTIF_POLL_BATCH:
                        continue
                elif time.monotonic() - last_beat >= NOTIF_HEARTBEAT_SECONDS:
                    last_beat = time.monotonic()
                    yield ": heartbeat\n\n"
                await asyncio.sleep(NOTIF_POLL_SECONDS)
        finally:
            _notif_stream_total -= 1
            left = _notif_stream_users.get(user["id"], 0) - 1
            if left > 0:
                _notif_stream_users[user["id"]] = left
            else:
                _notif_stream_users.pop(user["id"], None)

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ---------- support contacts ----------
SC_FIELDS = ["kind", "title", "state_id", "club_id", "name", "phone", "whatsapp", "email", "hours", "sort", "active"]


@router.get("/support/contacts")
async def support_contacts():
    return await db.support_contacts.find({"active": {"$ne": False}}, P).sort("sort", 1).to_list(300)


@router.get("/admin/support-contacts")
async def admin_contacts(user=Depends(require("registration_admin"))):
    return await db.support_contacts.find({}, P).sort("sort", 1).to_list(300)


@router.post("/admin/support-contacts")
async def add_contact(body: dict, user=Depends(require("registration_admin"))):
    c = {"id": new_id(), "kind": "zone", "active": True, "sort": 0} | {k: body[k] for k in SC_FIELDS if k in body}
    await db.support_contacts.insert_one(c.copy())
    await audit(user, "support_contact.created", "support", c["id"])
    return c


@router.put("/admin/support-contacts/{sid}")
async def update_contact(sid: str, body: dict, user=Depends(require("registration_admin"))):
    await db.support_contacts.update_one({"id": sid}, {"$set": {k: body[k] for k in SC_FIELDS if k in body}})
    await audit(user, "support_contact.updated", "support", sid)
    return {"ok": True}


@router.delete("/admin/support-contacts/{sid}")
async def delete_contact(sid: str, user=Depends(require("registration_admin"))):
    await db.support_contacts.update_one({"id": sid}, {"$set": {"active": False}})
    await audit(user, "support_contact.deactivated", "support", sid)
    return {"ok": True}


# ---------- tickets ----------
class TicketIn(BaseModel):
    category: str = Field(pattern="^(registration|payment|pass|club|account|other)$")
    subject: str = Field(min_length=3, max_length=120)
    message: str = Field(min_length=5, max_length=3000)
    route_to: str = Field(default="webmaster", pattern="^(webmaster|zone|club)$")


class ReplyIn(BaseModel):
    message: str = Field(min_length=1, max_length=3000)
    status: str | None = None


def ticket_scope(user):
    if has_role(user, "registration_admin"):
        return {}
    ors = []
    if "club_moderator" in (user.get("roles") or []) and user.get("club_scope"):
        ors.append({"club_id": {"$in": user["club_scope"]}, "route_to": "club"})
    if "state_spoc" in (user.get("roles") or []) and user.get("state_scope"):
        ors.append({"state_id": {"$in": user["state_scope"]}, "route_to": "zone"})
    if not ors:
        raise HTTPException(403, "No tickets in your scope")
    return {"$or": ors}


@router.post("/support/tickets")
async def create_ticket(body: TicketIn, user=Depends(current_user)):
    t = {"id": new_id(), "ref": f"TKT-{await next_seq('ticket'):05d}", "user_id": user["id"], "user_name": user["name"],
         "rider_code": user["rider_code"], "club_id": user.get("club_id") or None, "state_id": user.get("state_id") or None,
         "status": "open", "created_at": now_iso(), "updated_at": now_iso(),
         "messages": [{"by": user["name"], "staff": False, "text": body.message, "at": now_iso()}]} | body.model_dump(exclude={"message"})
    await db.tickets.insert_one(t.copy())
    club_scope = t.get("club_id") if t.get("route_to") == "club" else None
    state_scope = t.get("state_id") if t.get("route_to") == "zone" else None
    await notify_approvers(f"New support ticket {t['ref']} from {user['name']}: {t['subject']} — awaiting reply",
                           kind="support", link="/admin/support", club_id=club_scope, state_id=state_scope,
                           exclude_uid=user["id"])
    return t


@router.get("/support/tickets")
async def my_tickets(user=Depends(current_user)):
    return await db.tickets.find({"user_id": user["id"]}, P).sort("updated_at", -1).to_list(100)


@router.post("/support/tickets/{tid}/reply")
async def rider_reply(tid: str, body: ReplyIn, user=Depends(current_user)):
    res = await db.tickets.update_one({"id": tid, "user_id": user["id"]}, {"$push": {"messages": {
        "by": user["name"], "staff": False, "text": body.message, "at": now_iso()}}, "$set": {"status": "open", "updated_at": now_iso()}})
    if not res.matched_count:
        raise HTTPException(404, "Ticket not found")
    t = await db.tickets.find_one({"id": tid}, P)
    if t:
        club_scope = t.get("club_id") if t.get("route_to") == "club" else None
        state_scope = t.get("state_id") if t.get("route_to") == "zone" else None
        await notify_approvers(f"{user['name']} replied on support ticket {t['ref']} — awaiting reply",
                               kind="support", link="/admin/support", club_id=club_scope, state_id=state_scope,
                               exclude_uid=user["id"])
    return {"ok": True}


@router.get("/admin/tickets")
async def admin_tickets(status: str | None = None, user=Depends(require("registration_admin", "club_moderator", "state_spoc"))):
    m = ticket_scope(user) | ({"status": status} if status else {})
    return await db.tickets.find(m, P).sort("updated_at", -1).limit(200).to_list(200)


@router.post("/admin/tickets/{tid}/reply")
async def staff_reply(tid: str, body: ReplyIn, user=Depends(require("registration_admin", "club_moderator", "state_spoc"))):
    upd = {"$push": {"messages": {"by": user["name"], "staff": True, "text": body.message, "at": now_iso()}},
           "$set": {"updated_at": now_iso(), "status": body.status if body.status in ("open", "in_progress", "resolved", "closed") else "in_progress"}}
    res = await db.tickets.update_one({"id": tid} | ticket_scope(user), upd)
    if not res.matched_count:
        raise HTTPException(404, "Ticket not found")
    t = await db.tickets.find_one({"id": tid}, P)
    await db.notifications.insert_one({"id": new_id(), "user_id": t["user_id"], "read": False, "created_at": now_iso(),
                                       "text": f"New reply on your support ticket {t['ref']}"})
    return {"ok": True}


# ---------- slot transfer ----------
class TransferIn(BaseModel):
    to_rider_code: str
    reason: str = Field(min_length=3, max_length=500)


async def check_target(code: str, event_id: str) -> dict:
    t = await db.users.find_one(rider_query(code), P)
    if not t:
        raise HTTPException(400, "No rider with this Rider ID")
    if profile_missing(t):
        raise HTTPException(400, f"{t['name']} must complete their profile first")
    if t.get("club_status") != "verified":
        raise HTTPException(400, f"{t['name']} must be an approved member of a club")
    if await db.registrations.find_one({"event_id": event_id, "rider_id": t["id"], "status": {"$in": ACTIVE_REG}}):
        raise HTTPException(400, f"{t['name']} is already registered for this event")
    return t


@router.post("/registrations/{reg_id}/transfer")
async def request_transfer(reg_id: str, body: TransferIn, user=Depends(current_user)):
    r = await db.registrations.find_one({"id": reg_id, "rider_id": user["id"]}, P)
    if not r or r["status"] != "CONFIRMED":
        raise HTTPException(400, "Only a confirmed, unused registration can be transferred")
    if await db.transfers.find_one({"registration_id": reg_id, "status": "pending"}):
        raise HTTPException(400, "A transfer request is already pending")
    t = await check_target(body.to_rider_code, r["event_id"])
    if t["id"] == user["id"]:
        raise HTTPException(400, "You cannot transfer to yourself")
    tc = await db.clubs.find_one({"id": t.get("club_id")}, P)
    tr = {"id": new_id(), "registration_id": reg_id, "registration_code": r["code"], "event_id": r["event_id"],
          "from_id": user["id"], "from_name": user["name"], "from_code": user["rider_code"], "from_club": r.get("club_name"),
          "to_id": t["id"], "to_name": t["name"], "to_code": t["rider_code"], "to_club": tc["name"] if tc else None,
          "reason": body.reason, "status": "pending", "created_at": now_iso()}
    try:
        await db.transfers.insert_one(tr.copy())
    except DuplicateKeyError:
        raise HTTPException(400, "A transfer request is already pending")
    await audit(user, "transfer.requested", "registration", reg_id, after={"to": t["rider_code"]})
    await notify_approvers(f"Slot transfer requested: {user['name']} ({r['code']}) → {t['name']} ({t['rider_code']}) — awaiting your confirmation",
                           kind="transfer", link="/admin/transfers", exclude_uid=user["id"])
    return tr


@router.get("/me/transfers")
async def my_transfers(user=Depends(current_user)):
    return await db.transfers.find({"$or": [{"from_id": user["id"]}, {"to_id": user["id"]}]}, P).sort("created_at", -1).to_list(50)


@router.post("/me/transfers/{tid}/cancel")
async def cancel_transfer(tid: str, user=Depends(current_user)):
    await db.transfers.update_one({"id": tid, "from_id": user["id"], "status": "pending"}, {"$set": {"status": "cancelled"}})
    return {"ok": True}


@router.get("/admin/transfers")
async def admin_transfers(status: str | None = None, user=Depends(require("registration_admin"))):
    return await db.transfers.find({"status": status} if status else {}, P).sort("created_at", -1).to_list(200)


@router.post("/admin/transfers/{tid}/decision")
async def transfer_decision(tid: str, body: dict, user=Depends(require("registration_admin"))):
    tr = await db.transfers.find_one({"id": tid, "status": "pending"}, P)
    if not tr:
        raise HTTPException(400, "Transfer is not pending")
    if not body.get("approve"):
        await db.transfers.update_one({"id": tid}, {"$set": {"status": "rejected", "remarks": body.get("remarks"), "decided_by": user["name"]}})
        await audit(user, "transfer.rejected", "registration", tr["registration_id"], reason=body.get("remarks"))
        return {"ok": True}
    claim = await db.transfers.update_one({"id": tid, "status": "pending"}, {"$set": {"status": "processing"}})
    if not claim.modified_count:
        raise HTTPException(400, "Transfer is not pending")
    try:
        return await approve_transfer(tr, body, user)
    except Exception:
        await db.transfers.update_one({"id": tid, "status": "processing"}, {"$set": {"status": "pending"}})
        raise


async def approve_transfer(tr: dict, body: dict, user: dict):
    tid = tr["id"]
    r = await db.registrations.find_one({"id": tr["registration_id"]}, P)
    if not r or r["status"] != "CONFIRMED" or r["rider_id"] != tr["from_id"]:
        raise HTTPException(400, "The registration is no longer transferable")
    t = await check_target(tr["to_code"], r["event_id"])
    club = await db.clubs.find_one({"id": t.get("club_id")}, P)
    if club and club["id"] != r.get("club_id"):
        q = await db.quotas.find_one({"event_id": r["event_id"], "club_id": club["id"]}, P)
        if q and q.get("quota") not in (None, ""):
            used = await db.registrations.count_documents({"event_id": r["event_id"], "club_id": club["id"], "status": {"$in": ACTIVE_REG}})
            if used + 1 > int(q["quota"]):
                raise HTTPException(400, f"{club['name']} has used its full quota of {q['quota']} slots")
    new_code = f"{r['code'].split('-T')[0]}-T{secrets.randbelow(9000) + 1000}"
    try:
        res = await db.registrations.update_one({"id": r["id"], "status": "CONFIRMED", "rider_id": tr["from_id"]}, {"$set": {
            "code": new_code, "rider_id": t["id"], "rider_code": t["rider_code"], "rider_name": t["name"], "state_id": t.get("state_id"),
            "club_id": club["id"] if club else None, "club_name": club["name"] if club else None,
            "club_type": club.get("club_type") if club else None, "active_key": f"{r['event_id']}:{t['id']}",
            "pass_token": secrets.token_urlsafe(18), "pass_status": "active", "updated_at": now_iso(),
            "transferred_from": {"rider_code": tr["from_code"], "name": tr["from_name"], "code": r["code"], "at": now_iso()}}})
    except DuplicateKeyError:
        raise HTTPException(400, f"{t['name']} is already registered for this event")
    if not res.modified_count:
        raise HTTPException(400, "The registration changed while approving; please refresh and try again")
    try:
        return await finish_transfer(tr, r, t, new_code, body, user)
    except Exception:
        await db.registrations.update_one({"id": r["id"], "rider_id": t["id"]}, {"$set": {k: r.get(k) for k in REG_SWAP}})
        await db.bookings.update_one({"id": r["booking_id"]}, {"$pull": {"history": {"ref": tr["id"]}, "revoked_ids": tr["from_id"]},
                                                             "$addToSet": {"rider_ids": tr["from_id"]}})
        if not await db.registrations.find_one({"booking_id": r["booking_id"], "rider_id": t["id"]}):
            await db.bookings.update_one({"id": r["booking_id"]}, {"$pull": {"rider_ids": t["id"]}})
        await db.transfers.update_many({"cancelled_by": tr["id"]}, {"$set": {"status": "pending"}, "$unset": {"cancelled_by": "", "remarks": ""}})
        await db.notifications.delete_many({"ref": tr["id"]})
        await db.transfers.update_one({"id": tr["id"]}, {"$set": {"status": "processing"}, "$unset": {"decided_by": "", "decided_at": ""}})
        raise


REG_SWAP = ["code", "rider_id", "rider_code", "rider_name", "state_id", "club_id", "club_name", "club_type", "active_key",
            "pass_token", "pass_status", "transferred_from"]


async def finish_transfer(tr: dict, r: dict, t: dict, new_code: str, body: dict, user: dict):
    tid = tr["id"]
    dest = t.get("club_id") if t.get("club_status") == "verified" else None
    q = await db.quotas.find_one({"event_id": r["event_id"], "club_id": dest}, P) if dest and dest != r.get("club_id") else None
    if q and q.get("quota") not in (None, "") and await db.registrations.count_documents(
            {"event_id": r["event_id"], "club_id": dest, "status": {"$in": ACTIVE_REG}}) > int(q["quota"]):
        raise HTTPException(400, "The receiving club's quota was just filled. The slot stays with its owner.")
    r = {**r, "code": new_code}
    await db.bookings.update_one({"id": r["booking_id"]}, {"$addToSet": {"rider_ids": t["id"], "revoked_ids": tr["from_id"]}, "$push": {"history": {
        "ref": tid, "at": now_iso(), "status": "transferred", "note": f"Slot transferred from {tr['from_name']} to {t['name']} (new ID {new_code})", "by": user["name"]}}})
    if not await db.registrations.find_one({"booking_id": r["booking_id"], "rider_id": tr["from_id"]}):
        await db.bookings.update_one({"id": r["booking_id"]}, {"$pull": {"rider_ids": tr["from_id"]}})
    await db.transfers.update_many({"registration_id": r["id"], "status": "pending"}, {"$set": {"status": "cancelled", "remarks": "Slot already transferred", "cancelled_by": tid}})
    await db.transfers.update_one({"id": tid}, {"$set": {"status": "approved", "remarks": body.get("remarks"), "decided_by": user["name"], "decided_at": now_iso()}})
    for uid, txt in ((tr["from_id"], f"Your slot {r['code']} was transferred to {t['name']}"), (t["id"], f"{tr['from_name']} transferred NERM slot {r['code']} to you – your pass is ready")):
        await db.notifications.insert_one({"id": new_id(), "user_id": uid, "read": False, "created_at": now_iso(), "text": txt, "ref": tid})
    await audit(user, "transfer.approved", "registration", r["id"], before={"rider": tr["from_code"]}, after={"rider": t["rider_code"]})
    return {"ok": True}
