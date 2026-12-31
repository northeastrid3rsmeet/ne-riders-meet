import csv
import io
import re
import secrets

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field

from core import ROLES, audit, csv_safe, current_user, db, mod_clubs, normalize_identity_brands, notify_user, spoc_states, has_role, hash_pw, is_staff, new_id, now_iso, paging, public_user, require
from logic import ACTIVE_REG, confirm_booking, event_or_404, expire_overdue, profile_missing, push_history, recalc_amount, refresh_booking
from notify_mail import DEFAULT_SITE_URL, DEFAULTS as EMAIL_TPL_DEFAULTS, payment_verified, registration_verified, render_email
from routes_public import ProfileIn, apply_profile, booking_detail

router = APIRouter(prefix="/api/admin")
P = {"_id": 0}
REG_ADMIN = require("registration_admin")
FIN_ADMIN = require("finance_admin")
REPORTERS = require("registration_admin", "finance_admin", "auditor")
REVIEWERS = require("registration_admin", "state_spoc", "club_moderator", "coordinator")
READERS = require("registration_admin", "state_spoc", "club_moderator", "coordinator", "finance_admin", "auditor")


def write_scope(user: dict) -> dict:
    if has_role(user, "registration_admin"):
        return {}
    return scope_filter({**user, "roles": [r for r in user.get("roles", []) if r in ("club_moderator", "state_spoc", "coordinator")]})


def scope_filter(user: dict) -> dict:
    if has_role(user, "registration_admin", "finance_admin", "auditor"):
        return {}
    ors = []
    if "club_moderator" in user.get("roles", []) and user.get("club_scope"):
        ors.append({"club_id": {"$in": user["club_scope"]}, "category": {"$ne": "international"}})
        ors.append({"category": "solo", "approver_club_id": {"$in": user["club_scope"]}})
    if "coordinator" in user.get("roles", []) and user.get("country_scope"):
        ors.append({"category": "international", "country": {"$in": [re.compile(f"^{re.escape(c.strip())}$", re.I) for c in user["country_scope"]]}})
    if "state_spoc" in user.get("roles", []) and user.get("state_scope"):
        ors.append({"state_id": {"$in": user["state_scope"]}})
    if not ors:
        raise HTTPException(403, "No club or state is assigned to you yet")
    return {"$or": ors}


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60] or new_id()[:8]


# ---------- dashboard ----------
@router.get("/me")
async def admin_me(user=Depends(current_user)):
    if not user.get("roles"):
        raise HTTPException(403, "Not an admin")
    return {"roles": user["roles"], "club_scope": user.get("club_scope", []), "state_scope": user.get("state_scope", [])}


async def group_count(match: dict, field: str):
    rows = await db.registrations.aggregate([{"$match": match}, {"$group": {"_id": f"${field}", "n": {"$sum": 1}}}]).to_list(500)
    return {str(r["_id"]): r["n"] for r in rows}


@router.get("/dashboard")
async def dashboard(event_id: str, user=Depends(READERS)):
    await expire_overdue()
    scope = scope_filter(user)
    if not has_role(user, "registration_admin") and (mod_clubs(user) or spoc_states(user)):
        ors = ([{"club_id": {"$in": mod_clubs(user)}}] if mod_clubs(user) else []) + ([{"state_id": {"$in": spoc_states(user)}}] if spoc_states(user) else [])
        scope = {"$or": ors}
    m = {"event_id": event_id} | scope
    by_status = await group_count(m, "status")
    active = m | {"status": {"$in": ACTIVE_REG}}
    states = {s["id"]: s["name"] for s in await db.states.find({}, P).to_list(100)}
    by_state = {states.get(k, "Not set"): v for k, v in (await group_count(active, "state_id")).items()}
    by_club = {(k if k != "None" else "Independent"): v for k, v in (await group_count(active, "club_name")).items()}
    by_package = await group_count(active, "package_name")
    if scope:
        return {"by_status": by_status, "by_state": by_state, "by_club": by_club, "by_package": by_package, "bookings": {},
                "pending_verification": await db.registrations.count_documents(m | {"status": "PENDING_VERIFICATION"}),
                "payment_review": None, "riders_total": sum(by_status.values()), "scoped": True}
    pay = await db.bookings.aggregate([{"$match": {"event_id": event_id}},
                                       {"$group": {"_id": "$status", "n": {"$sum": 1}, "amt": {"$sum": {"$ifNull": ["$payment.received_amount", "$amount"]}}}}]).to_list(50)
    pending_verify = await db.registrations.count_documents(m | {"status": "PENDING_VERIFICATION"})
    return {"by_status": by_status, "by_state": by_state, "by_club": by_club, "by_package": by_package,
            "bookings": {p["_id"]: {"count": p["n"], "amount": p["amt"]} for p in pay},
            "pending_verification": pending_verify,
            "payment_review": await db.bookings.count_documents({"event_id": event_id, "status": "payment_review"}),
            "riders_total": await db.users.count_documents({})}


# ---------- registrations ----------
@router.get("/registrations")
async def registrations(event_id: str, status: str | None = None, state_id: str | None = None, club_id: str | None = None,
                        package_id: str | None = None, q: str | None = None, pg=Depends(paging), user=Depends(READERS)):
    await expire_overdue()
    m = {"event_id": event_id} | scope_filter(user)
    for k, v in (("status", status), ("state_id", state_id), ("club_id", club_id), ("package_id", package_id)):
        if v:
            m[k] = v
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        m["$and"] = [{"$or": [{"rider_name": rx}, {"rider_code": rx}, {"code": rx}]}]
    total = await db.registrations.count_documents(m)
    items = await db.registrations.find(m, {"_id": 0, "pass_token": 0}).sort("created_at", -1) \
        .skip(pg["skip"]).limit(pg["limit"]).to_list(pg["limit"])
    riders = {u["id"]: u for u in await db.users.find({"id": {"$in": [i["rider_id"] for i in items]}},
                                                      {"_id": 0, "id": 1, "phone": 1, "email": 1, "photo_path": 1, "club_status": 1}).to_list(500)}
    bookings = {b["id"]: b for b in await db.bookings.find({"id": {"$in": [i["booking_id"] for i in items]}},
                                                           {"_id": 0, "id": 1, "ref": 1, "status": 1}).to_list(500)}
    for i in items:
        i["rider"] = riders.get(i["rider_id"], {})
        i["booking"] = bookings.get(i["booking_id"], {})
    return {"items": items, "total": total, "page": pg["page"], "size": pg["size"]}


@router.get("/registrations/{reg_id}")
async def registration_detail(reg_id: str, user=Depends(READERS)):
    r = await db.registrations.find_one({"id": reg_id} | scope_filter(user), {"_id": 0, "pass_token": 0})
    if not r:
        raise HTTPException(404, "Registration not found")
    rider = await db.users.find_one({"id": r["rider_id"]}, {"_id": 0, "password_hash": 0})
    booking = await db.bookings.find_one({"id": r["booking_id"]}, P)
    if booking and not has_role(user, "registration_admin", "finance_admin", "auditor"):
        booking = {k: booking.get(k) for k in ("id", "ref", "status", "booking_type", "created_by_name", "created_at")}
    logs = await db.audit_logs.find({"entity_id": {"$in": [reg_id, r["booking_id"]]}}, P).sort("occurred_at", -1).to_list(100)
    return {"registration": r, "rider": rider, "booking": booking, "audit": logs,
            "profile_missing": profile_missing(rider) if rider else []}


class DecisionIn(BaseModel):
    decision: str = Field(pattern="^(approve|needs_info|reject)$")
    remarks: str = ""


@router.post("/registrations/{reg_id}/decision")
async def decide(reg_id: str, body: DecisionIn, user=Depends(REVIEWERS)):
    r = await db.registrations.find_one({"id": reg_id} | write_scope(user), P)
    if not r:
        raise HTTPException(404, "Registration not found")
    if r["status"] not in ("PENDING_VERIFICATION", "NEEDS_INFORMATION"):
        raise HTTPException(400, "This registration is not awaiting verification")
    if r["rider_id"] == user["id"] and not has_role(user, "registration_admin"):
        raise HTTPException(403, "You cannot verify your own registration")
    if r.get("category") == "international" and not has_role(user, "registration_admin") and \
            (r.get("country") or "").lower() not in [c.strip().lower() for c in (user.get("country_scope") or []) if "coordinator" in user.get("roles", [])]:
        raise HTTPException(403, "International riders are approved by their Country/District coordinator")
    if body.decision != "approve" and not body.remarks.strip():
        raise HTTPException(400, "Please add remarks for the rider")
    new = {"approve": "VERIFIED", "needs_info": "NEEDS_INFORMATION", "reject": "REJECTED"}[body.decision]
    await db.registrations.update_one({"id": reg_id}, {"$set": {"status": new, "updated_at": now_iso(), "verification": {
        "by": user["name"], "by_id": user["id"], "at": now_iso(), "decision": body.decision, "remarks": body.remarks}},
        **({"$unset": {"active_key": ""}} if new == "REJECTED" else {})})
    if new == "REJECTED":
        await recalc_amount(r["booking_id"])
    await push_history(r["booking_id"], new.lower(), f"{r['rider_name']}: {body.decision.replace('_', ' ')}"
                       + (f" – {body.remarks}" if body.remarks else ""), user)
    await audit(user, f"verification.{body.decision}", "registration", reg_id, before={"status": r["status"]},
                after={"status": new}, reason=body.remarks)
    await refresh_booking(r["booking_id"], user)
    dec_text = {
        "approve": f"Your registration {r.get('reg_code') or reg_id} was approved by {user['name']}.",
        "needs_info": f"More information is needed for your registration {r.get('reg_code') or reg_id}: {body.remarks.strip()}",
        "reject": f"Your registration {r.get('reg_code') or reg_id} was rejected by {user['name']}: {body.remarks.strip()}",
    }[body.decision]
    await notify_user(r["rider_id"], dec_text, kind="registration", link="/bookings")
    if new == "VERIFIED":
        await registration_verified({**r, "status": new})
    return {"ok": True, "status": new}


class OverrideIn(BaseModel):
    status: str
    reason: str = Field(min_length=3)
    package_id: str | None = None


@router.post("/registrations/{reg_id}/override")
async def override(reg_id: str, body: OverrideIn, user=Depends(REG_ADMIN)):
    allowed = ["PENDING_VERIFICATION", "VERIFIED", "CONFIRMED", "CHECKED_IN", "REJECTED", "CANCELLED", "WAITLISTED"]
    if body.status not in allowed:
        raise HTTPException(400, "Status not allowed")
    r = await db.registrations.find_one({"id": reg_id}, P)
    if not r:
        raise HTTPException(404, "Registration not found")
    upd = {"status": body.status, "updated_at": now_iso()}
    booking = await db.bookings.find_one({"id": r["booking_id"]}, P)
    if body.status in ("CONFIRMED", "CHECKED_IN") and booking["status"] != "confirmed" and float(r.get("price") or 0) > 0:
        raise HTTPException(400, "Payment for this booking is not confirmed yet. Approve the payment first.")
    if body.status == "CONFIRMED" and not r.get("pass_token"):
        upd |= {"pass_token": secrets.token_urlsafe(18), "pass_status": "active", "confirmed_at": now_iso()}
    if body.package_id:
        pkg = await db.packages.find_one({"id": body.package_id, "event_id": r["event_id"]}, P)
        if not pkg:
            raise HTTPException(400, "Unknown package")
        upd |= {"package_id": pkg["id"], "package_name": pkg["name"], "price": float(pkg.get("price") or 0)}
    unset = {"active_key": ""} if body.status in ("REJECTED", "CANCELLED") else {}
    if body.status not in ("REJECTED", "CANCELLED") and r["status"] not in ACTIVE_REG:
        upd["active_key"] = f"{r['event_id']}:{r['rider_id']}"
    await db.registrations.update_one({"id": reg_id}, {"$set": upd, **({"$unset": unset} if unset else {})})
    await recalc_amount(r["booking_id"])
    await refresh_booking(r["booking_id"], user)
    if body.status != r["status"]:
        await notify_user(r["rider_id"], f"Your registration {r.get('reg_code') or reg_id} status was changed to {body.status.replace('_', ' ').title()} by {user['name']}: {body.reason}",
                          kind="registration", link="/bookings")
    if body.status in ("VERIFIED", "CONFIRMED"):
        await registration_verified({**r, **upd})
    await push_history(r["booking_id"], body.status.lower(), f"Admin override for {r['rider_name']}: {body.reason}", user)
    await audit(user, "registration.override", "registration", reg_id, before={"status": r["status"]},
                after={k: v for k, v in upd.items() if k != "pass_token"}, reason=body.reason)
    return {"ok": True}


@router.post("/registrations/{reg_id}/reissue-pass")
async def reissue(reg_id: str, body: dict, user=Depends(REG_ADMIN)):
    r = await db.registrations.find_one({"id": reg_id}, P)
    if not r or r["status"] not in ("CONFIRMED", "CHECKED_IN"):
        raise HTTPException(400, "Only confirmed registrations have a pass")
    await db.registrations.update_one({"id": reg_id}, {"$set": {"pass_token": secrets.token_urlsafe(18), "pass_status": "active"}})
    await audit(user, "pass.reissued", "registration", reg_id, reason=body.get("reason"))
    return {"ok": True}


@router.post("/registrations/{reg_id}/revoke-pass")
async def revoke(reg_id: str, body: dict, user=Depends(REG_ADMIN)):
    await db.registrations.update_one({"id": reg_id}, {"$set": {"pass_status": "revoked"}})
    await audit(user, "pass.revoked", "registration", reg_id, reason=body.get("reason"))
    return {"ok": True}


# ---------- payments ----------
@router.get("/bookings")
async def bookings(event_id: str, status: str | None = None, q: str | None = None, pg=Depends(paging), user=Depends(REPORTERS)):
    await expire_overdue()
    m = {"event_id": event_id} | ({"status": status} if status else {})
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        m["$or"] = [{"ref": rx}, {"payment.utr": rx}, {"created_by_name": rx}]
    total = await db.bookings.count_documents(m)
    items = await db.bookings.find(m, P).sort("created_at", -1).skip(pg["skip"]).limit(pg["limit"]).to_list(pg["limit"])
    for b in items:
        b["registrations"] = await db.registrations.find({"booking_id": b["id"]}, {"_id": 0, "pass_token": 0}).to_list(100)
    return {"items": items, "total": total}


@router.get("/bookings/{booking_id}")
async def admin_booking(booking_id: str, user=Depends(REPORTERS)):
    return await booking_detail(booking_id, user)


class PayDecisionIn(BaseModel):
    approve: bool
    reason: str = ""
    received_amount: float | None = None


async def _notify_booking_riders(booking_id: str, booking: dict, text: str, *, kind: str = "info"):
    uids = {booking.get("created_by"), booking.get("rider_id")}
    for r in await db.registrations.find({"booking_id": booking_id}, {"_id": 0, "rider_id": 1}).to_list(50):
        uids.add(r.get("rider_id"))
    for uid in uids:
        await notify_user(uid, text, kind=kind, link="/bookings")


@router.post("/bookings/{booking_id}/payment-decision")
async def payment_decision(booking_id: str, body: PayDecisionIn, user=Depends(FIN_ADMIN)):
    b = await db.bookings.find_one({"id": booking_id}, P)
    if not b or b["status"] != "payment_review":
        raise HTTPException(400, "This booking has no payment waiting for review")
    if body.approve:
        received = body.received_amount if body.received_amount is not None else b["amount"]
        if float(received) < float(b["amount"]):
            raise HTTPException(400, f"Received amount is less than the amount due (₹{b['amount']:.0f}). Reject the proof or ask the rider to pay the balance.")
        res = await db.bookings.update_one({"id": booking_id, "status": "payment_review"}, {"$set": {
            "status": "confirming", "payment.verified_by": user["name"], "payment.verified_at": now_iso(),
            "payment.received_amount": float(received)}})
        if not res.modified_count:
            raise HTTPException(400, "This payment was already processed")
        await confirm_booking(b, user)
        await payment_verified(booking_id)
        await _notify_booking_riders(booking_id, b, f"Payment for booking {b.get('ref') or booking_id} was approved by {user['name']}. Your pass is ready.",
                                     kind="payment")
        await audit(user, "payment.approved", "booking", booking_id, after={"utr": b["payment"]["utr"]}, reason=body.reason)
    else:
        if not body.reason.strip():
            raise HTTPException(400, "Please give the reason for rejecting the payment")
        ev = await event_or_404(b["event_id"])
        from datetime import timedelta
        from core import now
        deadline = (now() + timedelta(hours=float(ev.get("hold_hours") or 48))).isoformat()
        await db.bookings.update_one({"id": booking_id}, {"$set": {
            "status": "payment_pending", "payment_deadline": deadline, "payment.rejected_reason": body.reason,
            "payment.rejected_by": user["name"], "payment.utr": None, "last_rejection": body.reason}})
        await push_history(booking_id, "payment_rejected", f"Payment proof rejected: {body.reason}", user)
        await _notify_booking_riders(booking_id, b, f"Payment proof for booking {b.get('ref') or booking_id} was rejected by {user['name']}: {body.reason}. Please upload a new proof.",
                                     kind="payment")
        await audit(user, "payment.rejected", "booking", booking_id, reason=body.reason)
    return await booking_detail(booking_id, user)


class RefundIn(BaseModel):
    action: str = Field(pattern="^(request|complete)$")
    amount: float | None = None
    reference: str = ""
    reason: str = Field(min_length=3)
    release_slots: bool = True


@router.post("/bookings/{booking_id}/refund")
async def refund(booking_id: str, body: RefundIn, user=Depends(FIN_ADMIN)):
    b = await db.bookings.find_one({"id": booking_id}, P)
    if not b or b["status"] not in ("confirmed", "payment_review", "refund_pending", "cancelled"):
        raise HTTPException(400, "Refund is not applicable for this booking")
    status = "refund_pending" if body.action == "request" else "refunded"
    await db.bookings.update_one({"id": booking_id}, {"$set": {"status": status, "refund": {
        "amount": body.amount, "reference": body.reference, "reason": body.reason, "by": user["name"], "at": now_iso()}}})
    if body.release_slots:
        await db.registrations.update_many({"booking_id": booking_id, "status": {"$in": ACTIVE_REG}},
                                           {"$set": {"status": "CANCELLED", "pass_status": "revoked", "updated_at": now_iso()}, "$unset": {"active_key": ""}})
    await push_history(booking_id, status, f"Refund {body.action}: {body.reason}", user)
    await audit(user, f"refund.{body.action}", "booking", booking_id, after=body.model_dump())
    return {"ok": True}


@router.post("/bookings/{booking_id}/cancel")
async def admin_cancel(booking_id: str, body: dict, user=Depends(REG_ADMIN)):
    if not (body.get("reason") or "").strip():
        raise HTTPException(400, "Reason is required")
    await db.bookings.update_one({"id": booking_id}, {"$set": {"status": "cancelled"}})
    await db.registrations.update_many({"booking_id": booking_id, "status": {"$in": ACTIVE_REG}},
                                       {"$set": {"status": "CANCELLED", "pass_status": "revoked", "updated_at": now_iso()}, "$unset": {"active_key": ""}})
    await push_history(booking_id, "cancelled", f"Cancelled by admin: {body['reason']}", user)
    await audit(user, "booking.cancelled_admin", "booking", booking_id, reason=body["reason"])
    return {"ok": True}


# ---------- events / packages / phases / quotas ----------
EVENT_FIELDS = ["code", "title", "edition_year", "tagline", "description", "venue", "map_url", "start_date", "end_date",
                "status", "capacity", "hold_hours", "reg_prefix", "require_verification", "max_riders_per_booking",
                "club_booking_max", "upi_id", "payee_name", "bank_name", "account_name", "account_number", "ifsc", "branch",
                "upi_qr_path", "banner_path", "host_logo_path", "host_club", "host_club_id", "payment_instructions", "rules_text", "refund_policy", "privacy_notice",
                "privacy_version", "pass_instructions", "show_bank_public"]


def pick(body: dict, fields):
    return {k: body[k] for k in fields if k in body}


@router.get("/events")
async def admin_events(user=Depends(current_user)):
    if not user.get("roles"):
        raise HTTPException(403, "Not an admin")
    return await db.events.find({}, P).sort("edition_year", -1).to_list(100)


@router.post("/events")
async def create_event(body: dict, user=Depends(REG_ADMIN)):
    if not body.get("title") or not body.get("code"):
        raise HTTPException(400, "Title and code are required")
    if await db.events.find_one({"code": body["code"]}):
        raise HTTPException(400, "Event code already exists")
    ev = {"id": new_id(), "status": "draft", "hold_hours": 48, "require_verification": True,
          "max_riders_per_booking": 5, "club_booking_max": 60, "created_at": now_iso()} | pick(body, EVENT_FIELDS)
    await db.events.insert_one(ev.copy())
    await audit(user, "event.created", "event", ev["id"], after={"title": ev["title"]})
    return ev


@router.get("/events/{event_id}")
async def admin_event(event_id: str, user=Depends(current_user)):
    if not user.get("roles"):
        raise HTTPException(403, "Not an admin")
    ev = await event_or_404(event_id)
    ev["packages"] = await db.packages.find({"event_id": event_id}, P).sort("sort", 1).to_list(50)
    ev["phases"] = await db.phases.find({"event_id": event_id}, P).sort("priority", 1).to_list(20)
    ev["quotas"] = await db.quotas.find({"event_id": event_id}, P).to_list(500)
    return ev


@router.put("/events/{event_id}")
async def update_event(event_id: str, body: dict, user=Depends(REG_ADMIN)):
    before = await event_or_404(event_id)
    upd = pick(body, EVENT_FIELDS)
    if body.get("status") and body["status"] not in ("draft", "open", "closed", "completed"):
        raise HTTPException(400, "Invalid status")
    await db.events.update_one({"id": event_id}, {"$set": upd | {"updated_at": now_iso()}})
    await audit(user, "event.updated", "event", event_id, before={k: before.get(k) for k in upd}, after=upd)
    return await event_or_404(event_id)


@router.post("/events/{event_id}/packages")
async def add_package(event_id: str, body: dict, user=Depends(REG_ADMIN)):
    await event_or_404(event_id)
    p = {"id": new_id(), "event_id": event_id, "active": False, "sort": 0} | pick(
        body, ["name", "description", "price", "capacity", "active", "sort", "per_unit"])
    await db.packages.insert_one(p.copy())
    await audit(user, "package.created", "package", p["id"], after=pick(p, ["name", "price"]))
    return p


@router.put("/packages/{pid}")
async def update_package(pid: str, body: dict, user=Depends(REG_ADMIN)):
    upd = pick(body, ["name", "description", "price", "capacity", "active", "sort", "per_unit"])
    await db.packages.update_one({"id": pid}, {"$set": upd})
    await audit(user, "package.updated", "package", pid, after=upd)
    return {"ok": True}


@router.delete("/packages/{pid}")
async def delete_package(pid: str, user=Depends(REG_ADMIN)):
    if await db.registrations.find_one({"package_id": pid}):
        raise HTTPException(400, "This package has registrations; deactivate it instead")
    await db.packages.delete_one({"id": pid})
    await audit(user, "package.deleted", "package", pid)
    return {"ok": True}


PHASE_FIELDS = ["name", "eligibility", "opens_at", "closes_at", "priority", "active", "description", "capacity"]


@router.post("/events/{event_id}/phases")
async def add_phase(event_id: str, body: dict, user=Depends(REG_ADMIN)):
    await event_or_404(event_id)
    p = {"id": new_id(), "event_id": event_id, "active": False, "priority": 0, "eligibility": "open"} | pick(body, PHASE_FIELDS)
    await db.phases.insert_one(p.copy())
    await audit(user, "phase.created", "phase", p["id"], after=pick(p, PHASE_FIELDS))
    return p


@router.put("/phases/{pid}")
async def update_phase(pid: str, body: dict, user=Depends(REG_ADMIN)):
    upd = pick(body, PHASE_FIELDS)
    await db.phases.update_one({"id": pid}, {"$set": upd})
    await audit(user, "phase.updated", "phase", pid, after=upd)
    return {"ok": True}


@router.delete("/phases/{pid}")
async def delete_phase(pid: str, user=Depends(REG_ADMIN)):
    await db.phases.delete_one({"id": pid})
    await audit(user, "phase.deleted", "phase", pid)
    return {"ok": True}


@router.put("/events/{event_id}/quotas")
async def set_quota(event_id: str, body: dict, user=Depends(REG_ADMIN)):
    if not body.get("club_id"):
        raise HTTPException(400, "Club is required")
    if body.get("quota") in (None, ""):
        await db.quotas.delete_one({"event_id": event_id, "club_id": body["club_id"]})
    else:
        await db.quotas.update_one({"event_id": event_id, "club_id": body["club_id"]},
                                   {"$set": {"quota": int(body["quota"])}, "$setOnInsert": {"id": new_id()}}, upsert=True)
    await audit(user, "quota.set", "event", event_id, after=pick(body, ["club_id", "quota"]), reason=body.get("reason"))
    return {"ok": True}


# ---------- clubs / states / editions ----------
CLUB_FIELDS = ["cover_path", "whatsapp", "code", "name", "state_id", "club_type", "status", "city", "description", "logo_path", "contact_name",
               "contact_phone", "founded_year", "parent_near_club_id", "email", "president_name"]


@router.post("/clubs")
async def add_club(body: dict, user=Depends(REG_ADMIN)):
    if not body.get("name"):
        raise HTTPException(400, "Club name is required")
    c = {"id": new_id(), "status": "active", "club_type": "NEAR", "created_at": now_iso()} | pick(body, CLUB_FIELDS)
    await db.clubs.insert_one(c.copy())
    await audit(user, "club.created", "club", c["id"], after={"name": c["name"]})
    return c


@router.put("/clubs/{cid}")
async def update_club(cid: str, body: dict, user=Depends(REG_ADMIN)):
    upd = pick(body, CLUB_FIELDS)
    await db.clubs.update_one({"id": cid}, {"$set": upd})
    await audit(user, "club.updated", "club", cid, after=upd)
    return {"ok": True}


@router.get("/clubs/all")
async def all_clubs(user=Depends(current_user)):
    if not is_staff(user):
        raise HTTPException(403, "Not an admin")
    return await db.clubs.find({}, P).sort("name", 1).to_list(1000)


@router.get("/clubs/{cid}/members")
async def club_members(cid: str, user=Depends(REVIEWERS)):
    if not has_role(user, "registration_admin") and cid not in mod_clubs(user):
        club = await db.clubs.find_one({"id": cid}, P)
        if not club or club.get("state_id") not in spoc_states(user):
            raise HTTPException(403, "Not your club")
    return await db.users.find({"club_id": cid}, {"_id": 0, "password_hash": 0, "emergency_contacts": 0}).sort("name", 1).to_list(1000)


@router.post("/members/{uid}/club-status")
async def member_club_status(uid: str, body: dict, user=Depends(REVIEWERS)):
    u = await db.users.find_one({"id": uid}, P)
    if not u or not u.get("club_id"):
        raise HTTPException(404, "Member not found")
    if not has_role(user, "registration_admin") and u["club_id"] not in mod_clubs(user):
        club = await db.clubs.find_one({"id": u["club_id"]}, P)
        if not club or club.get("state_id") not in spoc_states(user):
            raise HTTPException(403, "Not your club")
    if uid == user["id"] and not has_role(user, "registration_admin"):
        raise HTTPException(403, "You cannot approve your own membership")
    if body.get("status") not in ("verified", "rejected", "pending"):
        raise HTTPException(400, "Invalid status")
    await db.users.update_one({"id": uid}, {"$set": {"club_status": body["status"], "club_decided_by": user["name"], "club_decided_at": now_iso()}})
    await db.notifications.insert_one({"id": new_id(), "user_id": uid, "read": False, "created_at": now_iso(),
                                       "text": f"Your join request was {'approved' if body['status'] == 'verified' else body['status']} by {user['name']}"})
    await audit(user, "club_membership." + body["status"], "user", uid, after={"club_id": u["club_id"]})
    return {"ok": True}


async def _reviewable_member(uid: str, user: dict) -> dict:
    u = await db.users.find_one({"id": uid}, P)
    if not u or not u.get("club_id"):
        raise HTTPException(404, "Member not found")
    if not has_role(user, "registration_admin") and u["club_id"] not in mod_clubs(user):
        club = await db.clubs.find_one({"id": u["club_id"]}, P)
        if not club or club.get("state_id") not in spoc_states(user):
            raise HTTPException(403, "Not your club")
    return u


def _parse_ban_years(body: dict) -> list[int]:
    raw = body.get("years")
    if raw is None and body.get("year") is not None:
        raw = [body.get("year")]
    if not isinstance(raw, list) or not raw:
        raise HTTPException(400, "Select at least one year for the ban")
    years = []
    for value in raw:
        try:
            year = int(value)
        except (TypeError, ValueError):
            raise HTTPException(400, "Ban years must be valid years")
        if year < 2000 or year > 2100:
            raise HTTPException(400, "Ban years must be between 2000 and 2100")
        years.append(year)
    return sorted(set(years))


@router.post("/members/{uid}/ban")
async def member_ban(uid: str, body: dict, user=Depends(REVIEWERS)):
    u = await _reviewable_member(uid, user)
    if uid == user["id"]:
        raise HTTPException(403, "You cannot ban yourself")
    years = _parse_ban_years(body)
    reason = str(body.get("reason") or "").strip()[:300]
    await db.users.update_one({"id": uid}, {"$set": {
        "ban_years": years, "ban_reason": reason, "banned_at": now_iso(), "banned_by": user["name"],
        "banned_by_id": user["id"]}})
    await db.notifications.insert_one({"id": new_id(), "user_id": uid, "read": False, "created_at": now_iso(),
                                       "text": f"You are banned from NERM registration for {', '.join(map(str, years))} by {user['name']}"})
    await audit(user, "club_membership.banned", "user", uid, before={"ban_years": u.get("ban_years") or []},
                after={"ban_years": years, "reason": reason})
    return {"ok": True, "ban_years": years}


@router.post("/members/{uid}/reinstate")
async def member_reinstate(uid: str, user=Depends(REVIEWERS)):
    u = await _reviewable_member(uid, user)
    await db.users.update_one({"id": uid}, {"$set": {
        "ban_years": [], "ban_reason": "", "reinstated_at": now_iso(), "reinstated_by": user["name"]},
        "$unset": {"banned_at": "", "banned_by": "", "banned_by_id": ""}})
    await db.notifications.insert_one({"id": new_id(), "user_id": uid, "read": False, "created_at": now_iso(),
                                       "text": f"Your NERM registration ban was removed by {user['name']}"})
    await audit(user, "club_membership.reinstated", "user", uid, before={"ban_years": u.get("ban_years") or []},
                after={"ban_years": []})
    return {"ok": True}


@router.post("/states")
async def add_state(body: dict, user=Depends(REG_ADMIN)):
    s = {"id": new_id()} | pick(body, ["code", "name"])
    await db.states.insert_one(s.copy())
    return s


@router.put("/states/{sid}")
async def update_state(sid: str, body: dict, user=Depends(REG_ADMIN)):
    await db.states.update_one({"id": sid}, {"$set": pick(body, ["code", "name"])})
    return {"ok": True}


EDITION_FIELDS = ["venue", "host_club", "notes", "edition", "story", "host_logo_path"]


@router.post("/editions")
async def add_edition(body: dict, user=Depends(REG_ADMIN)):
    if not body.get("year"):
        raise HTTPException(400, "Year is required")
    e = {"id": new_id(), "year": int(body["year"])} | pick(body, EDITION_FIELDS)
    await db.editions.insert_one(e.copy())
    return e


@router.put("/editions/{eid}")
async def update_edition(eid: str, body: dict, user=Depends(REG_ADMIN)):
    upd = pick(body, EDITION_FIELDS) | ({"year": int(body["year"])} if body.get("year") else {})
    await db.editions.update_one({"id": eid}, {"$set": upd})
    return {"ok": True}


@router.delete("/editions/{eid}")
async def delete_edition(eid: str, user=Depends(REG_ADMIN)):
    e = await db.editions.find_one({"id": eid}, {"_id": 0, "year": 1})
    await db.editions.delete_one({"id": eid})
    if e:
        await db.settings.update_one({"id": "site"}, {"$addToSet": {"removed_edition_years": e["year"]}})
    return {"ok": True}


# ---------- users / roles ----------
@router.get("/users")
async def users(q: str | None = None, role: str | None = None, club_id: str | None = None, status: str | None = None, pg=Depends(paging),
                user=Depends(REG_ADMIN)):
    m = {}
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        m["$or"] = [{"name": rx}, {"email": rx}, {"rider_code": rx}, {"phone": rx}]
    if role:
        m["roles"] = role
    if status == "deleted":
        m["status"] = "deleted"
    elif status:
        m["status"] = status
    else:
        m["status"] = {"$ne": "deleted"}
    if club_id:
        m["club_id"] = club_id
    total = await db.users.count_documents(m)
    items = await db.users.find(m, {"_id": 0, "password_hash": 0}).sort("created_at", -1).skip(pg["skip"]).limit(pg["limit"]).to_list(pg["limit"])
    for u in items:
        u["profile_missing"] = profile_missing(u)
    return {"items": items, "total": total}


@router.get("/users/{uid}")
async def user_detail(uid: str, user=Depends(REG_ADMIN)):
    u = await db.users.find_one({"id": uid}, {"_id": 0, "password_hash": 0})
    if not u:
        raise HTTPException(404, "User not found")
    regs = await db.registrations.find({"rider_id": uid}, {"_id": 0, "pass_token": 0}).to_list(50)
    return {"user": u, "registrations": regs, "profile_missing": profile_missing(u)}


@router.put("/users/{uid}/profile")
async def admin_edit_profile(uid: str, body: ProfileIn, user=Depends(REG_ADMIN)):
    target = await db.users.find_one({"id": uid}, P)
    if not target:
        raise HTTPException(404, "User not found")
    return public_user(await apply_profile(target, body, user))


class AccessIn(BaseModel):
    roles: list[str] = []
    club_scope: list[str] = []
    state_scope: list[str] = []
    status: str = "active"
    email: str | None = None
    country_scope: list[str] = []


@router.put("/users/{uid}/access")
async def set_access(uid: str, body: AccessIn, user=Depends(require())):
    if any(r not in ROLES for r in body.roles):
        raise HTTPException(400, "Unknown role")
    target = await db.users.find_one({"id": uid}, P)
    if not target:
        raise HTTPException(404, "User not found")
    if uid == user["id"] and "super_admin" not in body.roles:
        raise HTTPException(400, "You cannot remove your own super admin role")
    upd = {"roles": body.roles, "club_scope": body.club_scope, "state_scope": body.state_scope, "country_scope": body.country_scope,
           "status": body.status if body.status in ("active", "disabled") else "active"}
    if body.email and body.email.lower() != target["email"]:
        if await db.users.find_one({"email": body.email.lower()}):
            raise HTTPException(400, "Email already in use")
        upd["email"] = body.email.lower()
    await db.users.update_one({"id": uid}, {"$set": upd})
    await audit(user, "user.access_changed", "user", uid, before=pick(target, ["roles", "club_scope", "state_scope", "status"]), after=upd)
    return {"ok": True}


@router.post("/users/{uid}/reset-password")
async def reset_password(uid: str, body: dict, user=Depends(require())):
    pw = body.get("new_password") or ""
    if len(pw) < 8:
        raise HTTPException(400, "Password must be at least 8 characters")
    await db.users.update_one({"id": uid}, {"$set": {"password_hash": hash_pw(pw)}, "$inc": {"token_version": 1}})
    await audit(user, "user.password_reset", "user", uid)
    return {"ok": True}


# ---------- content ----------
SETTINGS_FIELDS = ["site_name", "tagline", "hero_title", "hero_subtitle", "about_title", "about_text", "contact_email",
                   "contact_phone", "whatsapp", "facebook", "instagram", "youtube", "logo_url", "hero_image_url",
                   "featured_event_id", "footer_text", "privacy_notice", "announcement", "highlights", "stats_text", "timeline_title",
                   "seo_title", "seo_description", "seo_keywords", "app_short_name", "email_from_name", "email_reply_to",
                   "home_video_url", "home_video_path", "home_video_title", "email_order", "sbi_epay_enabled", "razorpay_enabled", "manual_payment_enabled", "site_url",
                   "theme_preset", "theme_primary", "theme_highlight", "theme_dark", "theme_green", "theme_background", "help_title", "help_subtitle",
                   "steps_title", "steps_text", "join_card_title", "join_card_text", "faq_title",
                   "footer_cta_title", "footer_cta_subtitle", "footer_cta_button", "extra_countries",
                   "identity_badge", "identity_title", "identity_text", "identity_brands",
                   "hero_eyebrow", "hero_cta_primary_guest", "hero_cta_primary_member", "hero_cta_secondary", "hero_event_line", "hero_logo_url", "about_image_path",
                   "showroom_meet_image", "showroom_ride_image", "showroom_pack_image", "showroom_pass_image",
                   "event_badge_open", "event_badge_closed", "event_cta_member", "event_cta_guest", "register_buttons_open",
                   "live_chat_enabled", "live_chat_title", "live_chat_image", "live_chat_greeting",
                   "register_fee_show", "register_fee_eyebrow", "register_fee_title", "register_fee_badge",
                   "register_fee_reg_show", "register_fee_reg_label", "register_fee_reg_amount", "register_fee_reg_desc",
                   "register_fee_coupon_show", "register_fee_coupon_label", "register_fee_coupon_amount", "register_fee_coupon_desc",
                   "register_fee_total_label", "register_fee_total_desc", "register_fee_note",
                   "sponsor_hero_title", "sponsor_hero_subtitle", "sponsor_hero_stats", "sponsor_effect_title", "sponsor_effect_text",
                   "sponsor_effect_stats", "sponsor_cards", "sponsor_reach", "sponsor_brand_fit", "sponsor_enquiry_text",
                   "sponsor_hero_eyebrow", "sponsor_cta_primary", "sponsor_cta_secondary", "sponsor_effect_eyebrow",
                   "sponsor_cards_eyebrow", "sponsor_cards_title", "sponsor_why_eyebrow", "sponsor_why_title", "sponsor_why",
                   "sponsor_cat_eyebrow", "sponsor_cat_title", "sponsor_categories", "sponsor_extra_title", "sponsor_extras",
                   "sponsor_interests", "sponsor_reach_eyebrow", "sponsor_reach_title", "sponsor_brandfit_title",
                   "sponsor_enquiry_eyebrow", "sponsor_enquiry_title", "sponsor_enquiry_location", "sponsor_enquiry_help",
                   "sponsor_form_title", "sponsor_form_subtitle", "sponsor_sent_text",
                   "confirmed_eyebrow", "confirmed_title", "confirmed_subtitle", "confirmed_steps", "confirmed_help_text",
                   "confirmed_primary_cta", "confirmed_secondary_cta", "confirmed_footer",
                   "email_tpl_brand", "email_tpl_tagline", "email_tpl_badge", "email_tpl_accent",
                   "email_tpl_subject", "email_tpl_payment_subject", "email_tpl_greeting", "email_tpl_intro",
                   "email_tpl_cta_label", "email_tpl_cta_url", "email_tpl_footer"]


@router.get("/settings")
async def get_settings(user=Depends(REG_ADMIN)):
    s = await db.settings.find_one({"id": "site"}, P) or {}
    s.pop("smtp_app_password_enc", None)
    return s


@router.put("/settings")
async def put_settings(body: dict, user=Depends(REG_ADMIN)):
    upd = pick(body, SETTINGS_FIELDS)
    for k in ("theme_primary", "theme_highlight", "theme_dark", "theme_green", "theme_background"):
        if upd.get(k) and not re.match(r"^#[0-9a-fA-F]{6}$", str(upd[k])):
            raise HTTPException(400, "Colours must look like #b3121b")
    for k in ("live_chat_title", "live_chat_image", "live_chat_greeting"):
        if k in upd:
            upd[k] = str(upd[k] or "").strip()
    if upd.get("live_chat_image") and not re.match(r"^(https?://|/)", upd["live_chat_image"]):
        raise HTTPException(400, "Live chat image must be an uploaded file or a full URL")
    for k in ("showroom_meet_image", "showroom_ride_image", "showroom_pack_image", "showroom_pass_image"):
        if k in upd:
            upd[k] = str(upd[k] or "").strip()
            if upd[k] and not re.match(r"^(https?://|/)", upd[k]):
                raise HTTPException(400, "Showroom slide image must be an uploaded file or a full URL")
    if "live_chat_enabled" in upd:
        upd["live_chat_enabled"] = bool(upd["live_chat_enabled"])
    if "identity_brands" in upd:
        try:
            upd["identity_brands"] = normalize_identity_brands(upd["identity_brands"])
        except ValueError as exc:
            raise HTTPException(400, str(exc))
    await db.settings.update_one({"id": "site"}, {"$set": upd}, upsert=True)
    await audit(user, "settings.updated", "settings", "site", after=upd)
    return await db.settings.find_one({"id": "site"}, P)


EMAIL_PREVIEW_SAMPLES = {
    "registration": ("Registration confirmed", "Your NERM registration is confirmed",
                     ["Your registration NEM-2027-1042 for Northeast Riders Meet 2027 is confirmed.",
                      "Your rally pass with QR code is ready in the app. Show it at the gate."]),
    "payment": ("Payment verified", "Payment verified – your NERM pass is ready",
                ["The payment for booking NERM-24A9K2 (Northeast Riders Meet 2027) has been verified.",
                 "Confirmed riders: Ananya Sharma (NEM-2027-1042), Rohit Das (NEM-2027-1043).",
                 "Your rally pass with QR code is now ready in the app. Show it at the gate."]),
}


@router.post("/templates/preview")
async def template_preview(body: dict, user=Depends(REG_ADMIN)):
    saved = await db.settings.find_one({"id": "site"}, P) or {}
    tpl = {k: (str(saved.get(k) or "").strip() or d) for k, d in EMAIL_TPL_DEFAULTS.items()}
    for k in EMAIL_TPL_DEFAULTS:
        if k in body:
            tpl[k] = str(body.get(k) or "").strip() or EMAIL_TPL_DEFAULTS[k]
    kind = "payment" if body.get("kind") == "payment" else "registration"
    heading, subject, lines = EMAIL_PREVIEW_SAMPLES[kind]
    html = render_email("Ananya Sharma", heading, lines, tpl, saved.get("site_url") or DEFAULT_SITE_URL)
    return {"html": html, "subject": tpl["email_tpl_payment_subject" if kind == "payment" else "email_tpl_subject"]}


HELP_FIELDS = ["title", "slug", "category", "summary", "body", "sort", "published", "is_faq", "video_url", "video_path"]


@router.get("/help")
async def admin_help(user=Depends(REG_ADMIN)):
    return await db.help_articles.find({}, P).sort("sort", 1).to_list(500)


@router.post("/help")
async def add_help(body: dict, user=Depends(REG_ADMIN)):
    a = {"id": new_id(), "published": True, "sort": 0, "category": "General", "is_faq": False} | pick(body, HELP_FIELDS)
    a["slug"] = slugify(a.get("slug") or a.get("title") or "")
    if await db.help_articles.find_one({"slug": a["slug"]}):
        a["slug"] += "-" + new_id()[:4]
    await db.help_articles.insert_one(a.copy())
    await audit(user, "help.created", "help", a["id"], after={"title": a.get("title")})
    return a


@router.put("/help/{aid}")
async def update_help(aid: str, body: dict, user=Depends(REG_ADMIN)):
    upd = pick(body, HELP_FIELDS)
    if "slug" in upd:
        upd["slug"] = slugify(upd["slug"])
    await db.help_articles.update_one({"id": aid}, {"$set": upd})
    await audit(user, "help.updated", "help", aid)
    return {"ok": True}


@router.delete("/help/{aid}")
async def delete_help(aid: str, user=Depends(REG_ADMIN)):
    await db.help_articles.update_one({"id": aid}, {"$set": {"published": False, "deleted": True}})
    await audit(user, "help.deleted", "help", aid)
    return {"ok": True}


# ---------- reports ----------
def to_csv(rows: list[dict], cols: list[str]) -> Response:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(cols)
    for r in rows:
        w.writerow([csv_safe(r.get(c, "")) for c in cols])
    return Response(buf.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": "attachment; filename=report.csv"})


@router.get("/reports/{kind}")
async def report(kind: str, event_id: str, status: str | None = None, user=Depends(REPORTERS)):
    states = {s["id"]: s["name"] for s in await db.states.find({}, P).to_list(100)}
    if kind == "registrations":
        m = {"event_id": event_id} | ({"status": status} if status else {})
        regs = await db.registrations.find(m, {"_id": 0, "pass_token": 0}).sort("created_at", 1).to_list(20000)
        users = {u["id"]: u for u in await db.users.find({"id": {"$in": [r["rider_id"] for r in regs]}},
                                                         {"_id": 0, "password_hash": 0}).to_list(20000)}
        bks = {b["id"]: b for b in await db.bookings.find({"event_id": event_id}, P).to_list(20000)}
        rows = []
        for r in regs:
            u = users.get(r["rider_id"], {})
            b = bks.get(r["booking_id"], {})
            bike = (u.get("motorcycles") or [{}])[0]
            ec = (u.get("emergency_contacts") or [{}])[0]
            rows.append({"registration_code": r["code"], "rider_id": r["rider_code"], "name": r["rider_name"],
                         "phone": u.get("phone"), "email": u.get("email"), "blood_group": u.get("blood_group"),
                         "state": states.get(r.get("state_id"), ""), "club": r.get("club_name") or "Independent",
                         "phase": r.get("phase_name"), "package": r["package_name"], "price": r.get("price"),
                         "status": r["status"], "booking_ref": b.get("ref"), "booking_status": b.get("status"),
                         "utr": (b.get("payment") or {}).get("utr"), "motorcycle": f"{bike.get('make', '')} {bike.get('model', '')}".strip(),
                         "bike_reg_no": bike.get("reg_no"), "tshirt": u.get("tshirt_size"),
                         "emergency_contact": f"{ec.get('name', '')} {ec.get('phone', '')}".strip(),
                         "created_at": r["created_at"], "checked_in_at": r.get("checked_in_at")})
        return to_csv(rows, list(rows[0].keys()) if rows else ["registration_code"])
    if kind == "payments":
        bks = await db.bookings.find({"event_id": event_id} | ({"status": status} if status else {}), P).sort("created_at", 1).to_list(20000)
        rows = [{"booking_ref": b["ref"], "booked_by": b["created_by_name"], "type": b["booking_type"],
                 "riders": len(b["registration_ids"]), "amount": b.get("amount"), "status": b["status"],
                 "method": (b.get("payment") or {}).get("method"), "utr": (b.get("payment") or {}).get("utr"),
                 "submitted_at": (b.get("payment") or {}).get("submitted_at"),
                 "verified_by": (b.get("payment") or {}).get("verified_by"), "receipt_no": b.get("receipt_no"),
                 "received_amount": (b.get("payment") or {}).get("received_amount"),
                 "refund_amount": (b.get("refund") or {}).get("amount"),
                 "refund_status": (b.get("refund") or {}).get("reference"), "created_at": b["created_at"]} for b in bks]
        return to_csv(rows, list(rows[0].keys()) if rows else ["booking_ref"])
    if kind == "attendance":
        scans = await db.gate_scans.find({"event_id": event_id}, P).sort("scanned_at", 1).to_list(50000)
        rows = [{k: s.get(k) for k in ["scanned_at", "registration_code", "rider_code", "rider_name", "result", "gate",
                                        "operator_name"]} for s in scans]
        return to_csv(rows, ["scanned_at", "registration_code", "rider_code", "rider_name", "result", "gate", "operator_name"])
    raise HTTPException(404, "Unknown report")


# ---------- audit ----------
@router.get("/audit")
async def audit_logs(entity_type: str | None = None, q: str | None = None, pg=Depends(paging),
                     user=Depends(require("auditor"))):
    m = {"entity_type": entity_type} if entity_type else {}
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        m["$or"] = [{"action": rx}, {"actor_name": rx}, {"entity_id": rx}]
    total = await db.audit_logs.count_documents(m)
    items = await db.audit_logs.find(m, P).sort("occurred_at", -1).skip(pg["skip"]).limit(pg["limit"]).to_list(pg["limit"])
    return {"items": items, "total": total}


# ---------- gate ----------
class ScanIn(BaseModel):
    token: str | None = None
    code: str | None = None
    event_id: str
    gate: str = "Main Gate"
    commit: bool = False


@router.post("/gate/scan")
async def gate_scan(body: ScanIn, user=Depends(require("gate_scanner", "registration_admin"))):
    if body.token:
        r = await db.registrations.find_one({"pass_token": body.token.strip()}, P)
    elif body.code and has_role(user, "registration_admin"):
        c = body.code.strip().upper()
        r = await db.registrations.find_one({"$or": [{"code": c}, {"rider_code": c, "event_id": body.event_id,
                                                                    "status": {"$in": ["CONFIRMED", "CHECKED_IN"]}}]}, P)
    else:
        raise HTTPException(400, "Scan a QR or enter a code")
    if not r:
        return {"result": "invalid", "message": "Pass not recognised"}
    rider = await db.users.find_one({"id": r["rider_id"]}, {"_id": 0, "name": 1, "rider_code": 1, "photo_path": 1,
                                                            "blood_group": 1, "motorcycles": 1})
    info = {"registration_code": r["code"], "rider_name": r["rider_name"], "rider_code": r["rider_code"],
            "package": r["package_name"], "club": r.get("club_name") or "Independent",
            "photo_path": (rider or {}).get("photo_path"), "blood_group": (rider or {}).get("blood_group"),
            "bike_reg_no": ((rider or {}).get("motorcycles") or [{}])[0].get("reg_no"), "checked_in_at": r.get("checked_in_at")}
    if r["event_id"] != body.event_id:
        res = ("wrong_event", "This pass belongs to another event")
    elif r.get("pass_status") == "revoked":
        res = ("revoked", "This pass has been revoked")
    elif r["status"] == "CHECKED_IN":
        res = ("already_used", f"Already checked in at {r.get('checked_in_at', '')[:16].replace('T', ' ')} UTC")
    elif r["status"] != "CONFIRMED":
        res = ("not_confirmed", f"Registration is {r['status'].replace('_', ' ').lower()}")
    else:
        res = ("valid", "Valid pass – admit rider")
    if body.commit and res[0] == "valid":
        upd = await db.registrations.update_one({"id": r["id"], "status": "CONFIRMED"},
                                                {"$set": {"status": "CHECKED_IN", "checked_in_at": now_iso(),
                                                          "checked_in_gate": body.gate, "checked_in_by": user["name"]}})
        res = ("checked_in", "Checked in – welcome to NERM!") if upd.modified_count else ("already_used", "Already checked in")
    if body.commit or res[0] != "valid":
        await db.gate_scans.insert_one({"id": new_id(), "event_id": body.event_id, "registration_id": r["id"],
                                        "registration_code": r["code"], "rider_code": r["rider_code"],
                                        "rider_name": r["rider_name"], "result": res[0], "gate": body.gate,
                                        "operator_id": user["id"], "operator_name": user["name"], "scanned_at": now_iso()})
    return {"result": res[0], "message": res[1], "registration_id": r["id"], **info}


@router.get("/gate/recent")
async def gate_recent(event_id: str, user=Depends(require("gate_scanner", "registration_admin"))):
    items = await db.gate_scans.find({"event_id": event_id}, P).sort("scanned_at", -1).limit(30).to_list(30)
    checked = await db.registrations.count_documents({"event_id": event_id, "status": "CHECKED_IN"})
    confirmed = await db.registrations.count_documents({"event_id": event_id, "status": {"$in": ["CONFIRMED", "CHECKED_IN"]}})
    return {"items": items, "checked_in": checked, "expected": confirmed}
