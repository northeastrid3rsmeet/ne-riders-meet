import logging
import os
import secrets
from datetime import timedelta
from html import escape

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core import audit, current_user, db, has_role, hash_pw, make_token, mod_clubs, new_id, next_seq, now, now_iso, public_user, require, verify_pw
from emailer import EMAIL_FROM_NAME, gmail_configured, send_email, smtp_configured
from logic import ACTIVE_REG

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api")
P = {"_id": 0}


def _mail(heading: str, body: str) -> str:
    return (f'<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;color:#2b1a0e">'
            f'<h2 style="color:#c8521a;margin:0 0 12px">{escape(heading)}</h2>{body}'
            f'<p style="font-size:12px;color:#888;margin-top:24px">Sent by {escape(EMAIL_FROM_NAME)}.</p></td></tr></table>')


# ---------- club admin OTP login ----------
class OtpReq(BaseModel):
    email: str = Field(max_length=200)


class OtpVerify(BaseModel):
    email: str = Field(max_length=200)
    code: str = Field(pattern=r"^\d{6}$")


@router.post("/auth/otp/request")
async def otp_request(body: OtpReq):
    email = body.email.strip().lower()
    u = await db.users.find_one({"email": email, "otp_login": True, "status": "active"}, {"_id": 0, "id": 1, "name": 1, "phone": 1})
    prev = await db.login_otps.find_one({"email": email}, P)
    if u and not (prev and prev["created_at"] > (now() - timedelta(seconds=60)).isoformat()):
        code = f"{secrets.randbelow(10 ** 6):06d}"
        await db.login_otps.update_one({"email": email}, {"$set": {"email": email, "code_hash": hash_pw(code), "attempts": 0, "created_at": now_iso(),
                                                                   "expires_at": (now() + timedelta(minutes=10)).isoformat()}}, upsert=True)
        html = _mail("Your NERM club login code", f'<p>Hi {escape(u["name"])},</p><p>Use this code to sign in to your club account. It works for 10 minutes.</p>'
                     f'<p style="font-size:32px;letter-spacing:8px;font-weight:bold;margin:16px 0">{code}</p><p>Never share this code.</p>')
        try:
            await send_email(to=[email], subject="Your NERM club login code", html=html)
        except Exception as exc:
            logger.warning("otp email failed: %s", exc)
            await db.login_otps.delete_one({"email": email})
            raise HTTPException(503, "We couldn't send the code right now. Please try again in a few minutes.")
    return {"ok": True, "message": "If this is a registered club login, a 6-digit code was emailed.",
            "sms": bool(os.environ.get("SMS_PROVIDER_KEY"))}


@router.post("/auth/otp/verify")
async def otp_verify(body: OtpVerify):
    email = body.email.strip().lower()
    doc = await db.login_otps.find_one_and_update({"email": email, "attempts": {"$lt": 5}, "expires_at": {"$gte": now_iso()}},
                                                  {"$inc": {"attempts": 1}}, projection=P)
    if not doc or not verify_pw(body.code, doc["code_hash"]):
        raise HTTPException(400, "That code is not correct or has expired")
    if not (await db.login_otps.delete_one({"email": email, "code_hash": doc["code_hash"]})).deleted_count:
        raise HTTPException(400, "This code was already used")
    u = await db.users.find_one({"email": email, "otp_login": True, "status": "active"}, P)
    if not u:
        raise HTTPException(400, "That code is not correct or has expired")
    await audit(u, "auth.otp_login", "user", u["id"])
    return {"token": make_token(u), "user": public_user(u)}


class ClubLoginIn(BaseModel):
    club_id: str
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(max_length=200)
    phone: str = Field(default="", max_length=20)


@router.post("/admin/club-logins")
async def create_club_login(body: ClubLoginIn, user=Depends(require())):
    club = await db.clubs.find_one({"id": body.club_id}, P)
    if not club:
        raise HTTPException(404, "Club not found")
    email = body.email.strip().lower()
    u = await db.users.find_one({"email": email}, P)
    if u:
        if "super_admin" in (u.get("roles") or []):
            raise HTTPException(400, "This email belongs to the super admin")
        await db.users.update_one({"id": u["id"]}, {"$set": {"otp_login": True, "status": "active"},
                                                     "$addToSet": {"roles": "club_moderator", "club_scope": club["id"]}})
    else:
        u = {"id": new_id(), "rider_code": f"NERM-{await next_seq('rider'):06d}", "name": body.name, "email": email, "phone": body.phone,
             "password_hash": hash_pw(secrets.token_urlsafe(24)), "roles": ["club_moderator"], "club_scope": [club["id"]], "state_scope": [],
             "status": "active", "club_status": "verified", "club_id": club["id"], "otp_login": True, "token_version": 0, "created_at": now_iso()}
        await db.users.insert_one(u.copy())
    await audit(user, "club_login.created", "club", club["id"], after={"email": email})
    return {"ok": True, "email": email, "club": club["name"]}


@router.get("/admin/club-logins")
async def list_club_logins(user=Depends(require())):
    return await db.users.find({"otp_login": True}, {"_id": 0, "id": 1, "name": 1, "email": 1, "phone": 1, "club_scope": 1, "status": 1}).to_list(500)


# ---------- club self-registration ----------
class ClubRegIn(BaseModel):
    name: str = Field(min_length=3, max_length=100)
    logo_path: str = Field(min_length=3)
    email: str = Field(max_length=200)
    whatsapp: str = Field(min_length=8, max_length=20)
    president_name: str = Field(min_length=2, max_length=80)
    state_id: str | None = None
    city: str = Field(default="", max_length=80)


@router.post("/clubs/register")
async def register_club(body: ClubRegIn, user=Depends(current_user)):
    if await db.clubs.find_one({"name": {"$regex": f"^{body.name.strip()}$", "$options": "i"}}):
        raise HTTPException(400, "A club with this name is already registered")
    if await db.clubs.find_one({"submitted_by": user["id"], "status": "pending"}):
        raise HTTPException(400, "You already have a club waiting for approval")
    c = {"id": new_id(), "name": body.name.strip(), "logo_path": body.logo_path, "email": body.email.strip().lower(), "whatsapp": body.whatsapp,
         "president_name": body.president_name, "contact_name": body.president_name, "state_id": body.state_id, "city": body.city,
         "club_type": "Non-NEAR", "status": "pending", "submitted_by": user["id"], "submitted_by_name": user["name"], "created_at": now_iso()}
    await db.clubs.insert_one(c.copy())
    await audit(user, "club.submitted", "club", c["id"])
    return {k: v for k, v in c.items() if k != "_id"}


async def near_reviewer(user: dict) -> bool:
    if has_role(user, "registration_admin"):
        return True
    ids = mod_clubs(user)
    return bool(ids) and bool(await db.clubs.find_one({"id": {"$in": ids}, "club_type": {"$regex": "^near$", "$options": "i"}, "status": "active"}))


@router.get("/club-approvals")
async def club_approvals(user=Depends(current_user)):
    if not await near_reviewer(user):
        raise HTTPException(403, "Only NEAR affiliated club admins or the website moderator can approve clubs")
    return await db.clubs.find({"status": {"$in": ["pending", "declined"]}}, P).sort("created_at", -1).to_list(200)


@router.get("/me/club-submissions")
async def my_club_submissions(user=Depends(current_user)):
    return await db.clubs.find({"submitted_by": user["id"]}, P).sort("created_at", -1).to_list(20)


class ClubDecision(BaseModel):
    decision: str = Field(pattern="^(approve|decline)$")
    remarks: str = Field(default="", max_length=300)


@router.post("/club-approvals/{cid}")
async def decide_club(cid: str, body: ClubDecision, user=Depends(current_user)):
    if not await near_reviewer(user):
        raise HTTPException(403, "Only NEAR affiliated club admins or the website moderator can approve clubs")
    new = "active" if body.decision == "approve" else "declined"
    c = await db.clubs.find_one_and_update({"id": cid, "status": "pending"}, {"$set": {"status": new, "decided_by": user["name"], "decided_at": now_iso(),
                                                                                      "decision_remarks": body.remarks}}, projection=P)
    if not c:
        raise HTTPException(400, "This club is not waiting for approval")
    if new == "active" and c.get("submitted_by"):
        await db.users.update_one({"id": c["submitted_by"]}, {"$addToSet": {"roles": "club_moderator", "club_scope": cid},
                                                              "$set": {"club_id": cid, "club_status": "verified"}})
    if c.get("submitted_by"):
        await db.notifications.insert_one({"id": new_id(), "user_id": c["submitted_by"], "read": False, "created_at": now_iso(),
                                           "text": f"Your club {c['name']} was {'approved' if new == 'active' else 'declined'}{': ' + body.remarks if body.remarks else ''}"})
    await audit(user, f"club.{new}", "club", cid, reason=body.remarks)
    return {"ok": True, "status": new}


# ---------- live slot board ----------
@router.get("/events/{event_id}/live-slots")
async def live_slots(event_id: str):
    ev = await db.events.find_one({"id": event_id}, {"_id": 0, "capacity": 1, "title": 1})
    if not ev:
        raise HTTPException(404, "Event not found")
    ev["phases"] = await db.phases.find({"event_id": event_id}, P).sort("priority", 1).to_list(20)
    rows = await db.registrations.aggregate([{"$match": {"event_id": event_id, "status": {"$in": ACTIVE_REG}}},
                                             {"$lookup": {"from": "bookings", "localField": "booking_id", "foreignField": "id", "as": "b"}},
                                             {"$project": {"phase_id": 1, "status": 1, "bstatus": {"$arrayElemAt": ["$b.status", 0]}}}]).to_list(100000)
    def bucket(r):
        if r["status"] == "CONFIRMED":
            return "sold"
        return "awaiting_payment" if r.get("bstatus") in ("payment_pending", "payment_review") else "in_review"
    phases = []
    for p in ev.get("phases") or []:
        mine = [r for r in rows if r.get("phase_id") == p.get("id")]
        cap = int(p["capacity"]) if str(p.get("capacity") or "").isdigit() else None
        counts = {k: sum(1 for r in mine if bucket(r) == k) for k in ("sold", "awaiting_payment", "in_review")}
        phases.append({"id": p.get("id"), "name": p.get("name"), "opens_at": p.get("opens_at"), "active": p.get("active"), "capacity": cap, **counts,
                       "available": max(cap - len(mine), 0) if cap is not None else None})
    total = {k: sum(1 for r in rows if bucket(r) == k) for k in ("sold", "awaiting_payment", "in_review")}
    cap = int(ev["capacity"]) if str(ev.get("capacity") or "").isdigit() else None
    return {"phases": phases, "total": total | {"capacity": cap, "available": max(cap - len(rows), 0) if cap is not None else None},
            "updated_at": now_iso()}


# ---------- email settings ----------
@router.get("/admin/email/status")
async def email_status(user=Depends(require())):
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "email_order": 1}) or {}
    return {"gmail_connected": gmail_configured(), "app_password_set": smtp_configured(),
            "address": os.environ.get("GMAIL_SMTP_USER"), "order": s.get("email_order") or "gmail_first"}


class TestMail(BaseModel):
    to: str = Field(max_length=200)


@router.post("/admin/email/test")
async def email_test(body: TestMail, user=Depends(require())):
    res = await send_email(to=[body.to.strip()], subject="NERM test email", html=_mail("Test email", "<p>Your NERM email setup works.</p>"))
    return {"ok": True, "via": ("gmail" if res.startswith("gmail:") else "app_password") if res else "skipped_test_address"}


# ---------- SBI ePay (ready, waiting for bank credentials) ----------
SBI_KEYS = ("SBI_EPAY_MERCHANT_ID", "SBI_EPAY_AGGREGATOR_ID", "SBI_EPAY_ENCRYPTION_KEY")


@router.get("/payments/sbi-epay/status")
async def sbi_status():
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "sbi_epay_enabled": 1}) or {}
    return {"enabled": bool(s.get("sbi_epay_enabled")), "configured": all(os.environ.get(k) for k in SBI_KEYS)}


@router.post("/payments/sbi-epay/start/{booking_id}")
async def sbi_start(booking_id: str, user=Depends(current_user)):
    b = await db.bookings.find_one({"id": booking_id, "rider_ids": user["id"]}, {"_id": 0, "id": 1})
    if not b:
        raise HTTPException(404, "Booking not found")
    raise HTTPException(503, "Online payment with SBI ePay is being set up. Please pay by UPI or bank transfer for now.")
