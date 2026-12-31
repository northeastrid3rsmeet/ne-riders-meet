import secrets
import string
from datetime import timedelta

from fastapi import HTTPException

from core import db, NO_ID, new_id, now, now_iso, next_seq, audit

ACTIVE_REG = ["PENDING_VERIFICATION", "NEEDS_INFORMATION", "VERIFIED", "PAYMENT_PENDING", "CONFIRMED", "CHECKED_IN"]
ATTENDED = ["CONFIRMED", "CHECKED_IN"]
REQUIRED_PROFILE = {"name": "Full name", "phone": "Phone", "photo_path": "Photo", "dl_number": "Driving licence number",
                    "blood_group": "Blood group", "state_id": "State"}


def profile_missing(u: dict) -> list[str]:
    missing = [label for key, label in REQUIRED_PROFILE.items() if not u.get(key)]
    if not u.get("emergency_contacts"):
        missing.append("Emergency number")
    return missing


def event_year(event: dict) -> int:
    for key in ("edition_year", "year"):
        try:
            if event.get(key):
                return int(event[key])
        except (TypeError, ValueError):
            pass
    for key in ("start_date", "end_date"):
        value = str(event.get(key) or "")
        if len(value) >= 4 and value[:4].isdigit():
            return int(value[:4])
    return now().year


def user_ban_years(user: dict) -> list[int]:
    years = []
    for value in user.get("ban_years") or []:
        try:
            years.append(int(value))
        except (TypeError, ValueError):
            continue
    return sorted(set(years))


def is_banned_for_year(user: dict, year: int) -> bool:
    return int(year) in user_ban_years(user)


def registration_eligibility(user: dict, event: dict) -> tuple[str | None, str | None]:
    year = event_year(event)
    if is_banned_for_year(user, year):
        reason = (user.get("ban_reason") or "").strip()
        extra = f" Reason: {reason}." if reason else ""
        years = ", ".join(str(y) for y in user_ban_years(user))
        return "banned", f"is banned from registering for NERM {year} (banned for {years}).{extra}"
    missing = profile_missing(user)
    if missing:
        return "profile", f"must complete their profile first: {', '.join(missing)}"
    if user.get("club_status") != "verified" or not user.get("club_id"):
        if user.get("club_status") == "pending":
            return "club", "is waiting for their club moderator to approve their membership"
        if user.get("club_status") == "rejected":
            return "club", "must join a club again (the last club request was rejected) and get moderator approval"
        return "club", "must join a club and get moderator approval before registering"
    return None, None


def rand_code(n=6):
    return "".join(secrets.choice(string.ascii_uppercase + string.digits) for _ in range(n))


async def push_history(booking_id: str, status: str, note: str, actor: dict | None):
    await db.bookings.update_one({"id": booking_id}, {"$push": {"history": {
        "at": now_iso(), "status": status, "note": note, "by": actor.get("name") if actor else "System"}}})


async def expire_overdue():
    overdue = await db.bookings.find({"status": "payment_pending", "payment_deadline": {"$lt": now_iso()}},
                                     NO_ID).to_list(500)
    for b in overdue:
        if await db.pay_orders.find_one({"booking_id": b["id"]}, {"_id": 1}):
            res = await db.bookings.update_one({"id": b["id"], "status": "payment_pending"}, {"$set": {
                "status": "slot_hold", "hold_reason": "Online payment was started but not completed before the deadline"}})
            if res.modified_count:
                await push_history(b["id"], "slot_hold", "Online payment not completed – slot kept on hold for the NERM team", None)
            continue
        await db.bookings.update_one({"id": b["id"], "status": "payment_pending"}, {"$set": {"status": "expired"}})
        await db.registrations.update_many({"booking_id": b["id"], "status": "PAYMENT_PENDING"},
                                           {"$set": {"status": "EXPIRED", "updated_at": now_iso()}, "$unset": {"active_key": ""}})
        await push_history(b["id"], "expired", "Payment window ended; slots released", None)
        await audit(None, "booking.expired", "booking", b["id"])


async def confirm_booking(b: dict, actor: dict | None):
    event = await db.events.find_one({"id": b["event_id"]}, NO_ID)
    regs = await db.registrations.find({"booking_id": b["id"], "status": {"$in": ["PAYMENT_PENDING", "VERIFIED"]}},
                                       NO_ID).to_list(200)
    for r in regs:
        await db.registrations.update_one({"id": r["id"]}, {"$set": {
            "status": "CONFIRMED", "confirmed_at": now_iso(), "updated_at": now_iso(),
            "pass_token": secrets.token_urlsafe(18), "pass_status": "active"}})
    receipt = f"RCPT-{event.get('reg_prefix', 'NERM')}-{await next_seq('receipt_' + event['id']):05d}"
    await db.bookings.update_one({"id": b["id"]}, {"$set": {"status": "confirmed", "receipt_no": receipt,
                                                            "confirmed_at": now_iso()}})
    await push_history(b["id"], "confirmed", "Registration confirmed, passes issued", actor)


async def refresh_booking(booking_id: str, actor: dict | None):
    b = await db.bookings.find_one({"id": booking_id}, NO_ID)
    if not b or b["status"] != "awaiting_verification":
        return
    regs = await db.registrations.find({"booking_id": booking_id}, NO_ID).to_list(200)
    active = [r for r in regs if r["status"] in ACTIVE_REG]
    if not active:
        await db.bookings.update_one({"id": booking_id}, {"$set": {"status": "rejected"}})
        await push_history(booking_id, "rejected", "No rider in this booking was approved", actor)
        return
    if any(r["status"] in ("PENDING_VERIFICATION", "NEEDS_INFORMATION") for r in active):
        return
    amount = sum(r.get("price", 0) for r in active)
    event = await db.events.find_one({"id": b["event_id"]}, NO_ID)
    await db.bookings.update_one({"id": booking_id}, {"$set": {"amount": amount}})
    if amount <= 0:
        await confirm_booking(b, actor)
        return
    deadline = (now() + timedelta(hours=float(event.get("hold_hours") or 48))).isoformat()
    await db.registrations.update_many({"booking_id": booking_id, "status": "VERIFIED"},
                                       {"$set": {"status": "PAYMENT_PENDING", "updated_at": now_iso()}})
    await db.bookings.update_one({"id": booking_id}, {"$set": {"status": "payment_pending", "payment_deadline": deadline}})
    await push_history(booking_id, "payment_pending", "Verification complete, payment window opened", actor)


async def usage(event_id: str, field: str) -> dict:
    rows = await db.registrations.aggregate([
        {"$match": {"event_id": event_id, "status": {"$in": ACTIVE_REG}}},
        {"$group": {"_id": f"${field}", "n": {"$sum": 1}}}]).to_list(1000)
    return {r["_id"]: r["n"] for r in rows}


def has_cap(v) -> bool:
    return v not in (None, "")


async def recalc_amount(booking_id: str):
    regs = await db.registrations.find({"booking_id": booking_id, "status": {"$in": ACTIVE_REG}}, {"_id": 0, "price": 1}).to_list(200)
    await db.bookings.update_one({"id": booking_id, "status": {"$in": ["awaiting_verification", "payment_pending"]}},
                                 {"$set": {"amount": sum(r.get("price", 0) for r in regs)}})


def phase_open(p: dict) -> bool:
    t = now_iso()
    return p.get("active", True) and (not p.get("opens_at") or p["opens_at"] <= t) and \
        (not p.get("closes_at") or p["closes_at"] >= t)


def eligible_phase(phases: list, club: dict | None, full: set | None = None):
    if not phases:
        return {"id": None, "name": "General"}
    for p in sorted(phases, key=lambda x: x.get("priority", 0)):
        if not phase_open(p) or p.get("id") in (full or ()):
            continue
        el = p.get("eligibility", "open")
        if el == "open" or (club and el == "near_club" and club.get("club_type") == "NEAR") or \
                (club and el == "non_near_club" and club.get("club_type") == "NON_NEAR"):
            return p
    return None


async def event_or_404(event_id: str) -> dict:
    e = await db.events.find_one({"id": event_id}, NO_ID)
    if not e:
        raise HTTPException(404, "Event not found")
    return e
