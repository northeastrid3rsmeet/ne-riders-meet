import logging
import os
import re
import secrets
from datetime import timedelta
from html import escape

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core import audit, current_user, db, has_role, hash_pw, make_token, mod_clubs, new_id, new_rider_code, notify_approvers, now, now_iso, public_user, require, verify_pw
from emailer import EMAIL_FROM_NAME, encrypt_secret, send_email, smtp_config, smtp_user
from logic import ACTIVE_REG, has_cap
from email_codes import check_code, send_code
from routes_public import check_captcha
from storage import APP_NAME, MIME_TYPES, put_object
from starlette.concurrency import run_in_threadpool
from fastapi import File, Form, UploadFile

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


async def ensure_club_login(club: dict, email: str, name: str, phone: str = ""):
    email = email.strip().lower()
    u = await db.users.find_one({"email": email}, P)
    if u:
        if "super_admin" in (u.get("roles") or []):
            raise HTTPException(400, "This email belongs to the super admin")
        await db.users.update_one({"id": u["id"]}, {"$set": {"otp_login": True, "status": "active", "club_id": club["id"], "club_status": "verified"},
                                                     "$addToSet": {"roles": "club_moderator", "club_scope": club["id"]}})
        return
    u = {"id": new_id(), "rider_code": await new_rider_code({"state_id": club.get("state_id")}), "name": name, "email": email, "phone": phone, "state_id": club.get("state_id"),
         "password_hash": hash_pw(secrets.token_urlsafe(24)), "roles": ["club_moderator"], "club_scope": [club["id"]], "state_scope": [],
         "status": "active", "club_status": "verified", "club_id": club["id"], "otp_login": True, "token_version": 0, "created_at": now_iso()}
    await db.users.insert_one(u.copy())


@router.post("/admin/club-logins")
async def create_club_login(body: ClubLoginIn, user=Depends(require())):
    club = await db.clubs.find_one({"id": body.club_id}, P)
    if not club:
        raise HTTPException(404, "Club not found")
    email = body.email.strip().lower()
    await ensure_club_login(club, email, body.name, body.phone)
    await welcome_moderator(club, email, body.name)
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
    await _club_name_free(body.name)
    if await db.clubs.find_one({"submitted_by": user["id"], "status": "pending"}):
        raise HTTPException(400, "You already have a club waiting for approval")
    c = {"id": new_id(), "name": body.name.strip(), "logo_path": body.logo_path, "email": body.email.strip().lower(), "whatsapp": body.whatsapp,
         "president_name": body.president_name, "contact_name": body.president_name, "state_id": body.state_id, "city": body.city,
         "club_type": "NON_NEAR", "status": "pending", "submitted_by": user["id"], "submitted_by_name": user["name"], "created_at": now_iso()}
    await db.clubs.insert_one(c.copy())
    await audit(user, "club.submitted", "club", c["id"])
    await notify_approvers(f"New club registration: {c['name']} by {c['president_name']} — awaiting approval",
                           kind="club", link="/admin/clubs", exclude_uid=user["id"])
    return {k: v for k, v in c.items() if k != "_id"}


async def _club_name_free(name: str):
    if await db.clubs.find_one({"name": {"$regex": f"^{re.escape(name.strip())}$", "$options": "i"}}):
        raise HTTPException(400, "A club with this name is already registered")


class ClubCodeIn(BaseModel):
    email: str = Field(max_length=200)
    captcha_id: str
    captcha_answer: str


@router.post("/clubs/register/code")
async def club_register_code(body: ClubCodeIn):
    await check_captcha(body.captcha_id, body.captcha_answer)
    email = body.email.strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        raise HTTPException(400, "Enter a valid club email")
    await send_code("club_register", email, "Confirm your club email", "Enter this code on the NERM club registration page to confirm your club email.")
    return {"ok": True, "message": f"We emailed a 6-digit code to {email}"}


@router.post("/clubs/register/guest")
async def register_club_guest(name: str = Form(..., min_length=3, max_length=100), email: str = Form(..., max_length=200),
                              whatsapp: str = Form(..., min_length=8, max_length=20), president_name: str = Form(..., min_length=2, max_length=80),
                              state_id: str = Form(""), email_code: str = Form(..., pattern=r"^\d{6}$"), logo: UploadFile = File(...)):
    await _club_name_free(name)
    email = email.strip().lower()
    if await db.clubs.find_one({"email": email, "status": "pending"}):
        raise HTTPException(400, "A club with this email is already waiting for approval")
    data = await logo.read()
    ext = logo.filename.rsplit(".", 1)[-1].lower() if "." in (logo.filename or "") else ""
    if ext not in ("jpg", "jpeg", "png", "webp") or len(data) > 5 * 1024 * 1024:
        raise HTTPException(400, "Logo must be a JPG, PNG or WEBP image under 5 MB")
    await check_code("club_register", email, email_code)
    try:
        res = await run_in_threadpool(put_object, f"{APP_NAME}/public/clubs/{new_id()}.{ext}", data, MIME_TYPES[ext])
    except Exception:
        raise HTTPException(502, "Logo upload failed, please try again shortly")
    await db.files.insert_one({"id": new_id(), "owner_id": None, "storage_path": res["path"], "purpose": "club_submission_logo", "public": True,
                               "original_filename": logo.filename, "content_type": MIME_TYPES[ext], "size": len(data), "is_deleted": False, "created_at": now_iso()})
    c = {"id": new_id(), "name": name.strip(), "logo_path": res["path"], "email": email, "whatsapp": whatsapp.strip(), "president_name": president_name.strip(),
         "contact_name": president_name.strip(), "state_id": state_id or None, "city": "", "club_type": "NON_NEAR", "status": "pending",
         "submitted_by": None, "submitted_by_name": f"{president_name.strip()} (club email verified)", "email_verified": True, "created_at": now_iso()}
    await db.clubs.insert_one(c.copy())
    await audit(None, "club.submitted", "club", c["id"])
    await notify_approvers(f"New club registration: {c['name']} by {c['president_name']} — awaiting approval",
                           kind="club", link="/admin/clubs")
    return {"ok": True, "id": c["id"], "status": "pending"}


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
    elif new == "active" and c.get("email"):
        await ensure_club_login(c, c["email"], c.get("president_name") or c["name"], c.get("whatsapp") or "")
    await db.clubs.update_one({"id": cid, "club_type": {"$nin": ["NEAR", "NON_NEAR"]}}, {"$set": {"club_type": "NON_NEAR"}})
    if c.get("submitted_by"):
        await db.notifications.insert_one({"id": new_id(), "user_id": c["submitted_by"], "read": False, "created_at": now_iso(),
                                           "text": f"Your club {c['name']} was {'approved' if new == 'active' else 'declined'}{': ' + body.remarks if body.remarks else ''}"})
    await audit(user, f"club.{new}", "club", cid, reason=body.remarks)
    return {"ok": True, "status": new}


# ---------- admin to-do cards ----------
@router.get("/admin/todos")
async def admin_todos(event_id: str | None = None, user=Depends(current_user)):
    from routes_admin import scope_filter
    from routes_community import ticket_scope
    roles = set(user.get("roles") or [])
    if not roles:
        raise HTTPException(403, "Not an admin")
    reg_admin = has_role(user, "registration_admin")
    out = {}
    if event_id and (reg_admin or roles & {"club_moderator", "state_spoc", "coordinator"}):
        try:
            out["verification"] = await db.registrations.count_documents({"event_id": event_id, "status": {"$in": ["PENDING_VERIFICATION", "NEEDS_INFORMATION"]}} | scope_filter(user))
        except HTTPException:
            out["verification"] = 0
    if event_id and has_role(user, "finance_admin", "registration_admin"):
        out["payments"] = await db.bookings.count_documents({"event_id": event_id, "status": "payment_review"})
        out["held"] = await db.bookings.count_documents({"event_id": event_id, "status": "slot_hold"})
    clubs = None if reg_admin else mod_clubs(user)
    if reg_admin or clubs:
        out["join_requests"] = await db.users.count_documents({"club_status": "pending"} | ({} if reg_admin else {"club_id": {"$in": clubs}}))
    if await near_reviewer(user):
        out["club_approvals"] = await db.clubs.count_documents({"status": "pending"})
    try:
        out["tickets"] = await db.tickets.count_documents({"status": {"$in": ["open", "in_progress"]}} | ticket_scope(user))
    except HTTPException:
        pass
    if reg_admin:
        out["transfers"] = await db.transfers.count_documents({"status": "pending"})
    if reg_admin or clubs:
        sos = {"status": {"$in": ["open", "acknowledged"]}}
        out["sos"] = await db.sos.count_documents(sos if reg_admin else sos | {"club_id": {"$in": clubs}})
    return out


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
        cap = int(p["capacity"]) if has_cap(p.get("capacity")) else None
        counts = {k: sum(1 for r in mine if bucket(r) == k) for k in ("sold", "awaiting_payment", "in_review")}
        phases.append({"id": p.get("id"), "name": p.get("name"), "opens_at": p.get("opens_at"), "active": p.get("active"), "capacity": cap, **counts,
                       "available": max(cap - len(mine), 0) if cap is not None else None, "sold_out": cap is not None and len(mine) >= cap})
    total = {k: sum(1 for r in rows if bucket(r) == k) for k in ("sold", "awaiting_payment", "in_review")}
    cap = int(ev["capacity"]) if has_cap(ev.get("capacity")) else None
    return {"phases": phases, "total": total | {"capacity": cap, "available": max(cap - len(rows), 0) if cap is not None else None,
                                              "sold_out": cap is not None and len(rows) >= cap},
            "updated_at": now_iso()}


# ---------- email settings ----------
@router.get("/admin/email/status")
async def email_status(user=Depends(require())):
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "email_order": 1}) or {}
    return {"gmail_connected": False, "app_password_set": bool(await smtp_config()),
            "address": await smtp_user(), "order": s.get("email_order") or "smtp_first"}


class AppPasswordIn(BaseModel):
    address: str = Field(max_length=200)
    app_password: str = Field(max_length=64)


@router.put("/admin/email/app-password")
async def save_app_password(body: AppPasswordIn, user=Depends(require())):
    address = body.address.strip()
    pw = re.sub(r"\s+", "", body.app_password)
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", address):
        raise HTTPException(400, "Enter the full Gmail address (for example name@gmail.com)")
    if not re.fullmatch(r"[A-Za-z0-9]{16}", pw):
        raise HTTPException(400, "A Google app password is 16 letters/digits – copy it from myaccount.google.com/apppasswords")
    await db.settings.update_one({"id": "site"}, {"$set": {"smtp_user": address, "smtp_app_password_enc": encrypt_secret(pw), "email_order": "smtp_first"}})
    await audit(user, "email.app_password.save", "settings", "site")
    return {"ok": True, "address": address, "app_password_set": True}


@router.delete("/admin/email/app-password")
async def clear_app_password(user=Depends(require())):
    await db.settings.update_one({"id": "site"}, {"$unset": {"smtp_user": "", "smtp_app_password_enc": ""}})
    await audit(user, "email.app_password.clear", "settings", "site")
    return {"ok": True}


class TestMail(BaseModel):
    to: str = Field(max_length=200)


@router.post("/admin/email/test")
async def email_test(body: TestMail, user=Depends(require())):
    res = await send_email(to=[body.to.strip()], subject="NERM test email", html=_mail("Test email", "<p>Your NERM email setup works.</p>"))
    return {"ok": True, "via": ("gmail" if res.startswith("gmail:") else "app_password") if res else "skipped_test_address"}


# ---------- clubs: archive / restore ----------
@router.post("/admin/clubs/{cid}/archive")
async def archive_club(cid: str, user=Depends(require("registration_admin"))):
    c = await db.clubs.find_one({"id": cid}, P)
    if not c or c.get("status") == "archived":
        raise HTTPException(404, "Club not found or already archived")
    await db.clubs.update_one({"id": cid}, {"$set": {"status": "archived", "archived_from": c.get("status"), "archived_at": now_iso(), "archived_by": user["name"]}})
    await audit(user, "club.archived", "club", cid, before={"status": c.get("status")})
    return {"ok": True}


@router.post("/admin/clubs/{cid}/restore")
async def restore_club(cid: str, user=Depends(require("registration_admin"))):
    c = await db.clubs.find_one({"id": cid, "status": "archived"}, P)
    if not c:
        raise HTTPException(404, "Archived club not found")
    await db.clubs.update_one({"id": cid}, {"$set": {"status": c.get("archived_from") if c.get("archived_from") not in (None, "archived") else "active"},
                                            "$unset": {"archived_from": "", "archived_at": "", "archived_by": ""}})
    await audit(user, "club.restored", "club", cid)
    return {"ok": True}


# ---------- Clubs: Excel import + bulk moderator logins ----------
IMPORT_COLS = ["Club Name", "President/Moderator Name", "Email ID", "Phone Number"]
IMPORT_HEADERS = {
    "club name": "name", "club": "name", "name": "name",
    "president/moderator name": "contact_name", "president / moderator name": "contact_name",
    "president or moderator name": "contact_name", "president moderator name": "contact_name",
    "president name": "president_name", "moderator name": "moderator_name",
    "email id": "email_id", "e-mail id": "email_id", "email": "email_id",
    "club email": "club_email", "moderator email": "moderator_email",
    "phone number": "phone", "phone": "phone", "whatsapp": "whatsapp",
    "moderator phone": "moderator_phone", "state code": "state", "state": "state",
    "city": "city", "club type": "club_type",
}


def _import_header(value: str) -> str:
    return re.sub(r"\s+", " ", str(value or "").strip().lower().replace("_", " "))


async def welcome_moderator(club: dict, email: str, name: str):
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "site_url": 1}) or {}
    url = (s.get("site_url") or "https://nerm.app").rstrip("/")
    body = (f"<p>Hi {escape(name)},</p><p>You are now a club admin for <b>{escape(club['name'])}</b> on NERM Online.</p>"
            f"<ol><li>Open <a href=\"{escape(url)}/login\">{escape(url)}/login</a></li><li>Choose the <b>Club admin (OTP)</b> tab</li>"
            f"<li>Enter <b>{escape(email)}</b> and type the 6-digit code we email you</li></ol>"
            "<p>From your club dashboard you can approve join requests, register members in bulk for NERM and post club rides.</p>")
    try:
        await send_email(to=[email], subject=f"Your NERM club admin login – {club['name']}", html=_mail("Welcome, club admin", body),
                         idempotency_key=f"club-welcome-{club['id']}-{email}")
    except Exception as exc:
        logging.getLogger(__name__).error("welcome email failed for club %s: %s", club["id"], type(exc).__name__)


async def near_login(club: dict, email: str, name: str, phone: str = "") -> str:
    email = (email or "").strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        return "skipped: no valid moderator email"
    if await db.users.find_one({"email": email, "otp_login": True, "club_scope": club["id"]}, {"_id": 1}):
        return "login already exists"
    await ensure_club_login(club, email, name or club.get("president_name") or club["name"], phone)
    await welcome_moderator(club, email, name or "club admin")
    return "login created, welcome email sent"


@router.get("/admin/clubs/import-template")
async def import_template(user=Depends(require("registration_admin"))):
    import io
    from openpyxl import Workbook
    from fastapi.responses import StreamingResponse
    wb = Workbook()
    ws = wb.active
    ws.title = "Clubs"
    ws.append(IMPORT_COLS)
    ws.append(["Example Riders Club", "President / Moderator Name", "moderator@example.com", "9876543210"])
    st = wb.create_sheet("State codes")
    st.append(["Code", "State"])
    for s in await db.states.find({}, {"_id": 0, "code": 1, "name": 1}).sort("name", 1).to_list(100):
        st.append([s.get("code"), s.get("name")])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": "attachment; filename=nerm-near-clubs-template.xlsx"})


@router.post("/admin/clubs/import")
async def import_clubs(file: UploadFile = File(...), create_logins: bool = Form(True), user=Depends(require("registration_admin"))):
    import io
    from openpyxl import load_workbook
    data = await file.read()
    if not (file.filename or "").lower().endswith(".xlsx") or len(data) > 5 * 1024 * 1024:
        raise HTTPException(400, "Upload the Excel template (.xlsx, under 5 MB)")
    try:
        ws = load_workbook(io.BytesIO(data), read_only=True, data_only=True).worksheets[0]
        rows = list(ws.iter_rows(values_only=True))
    except Exception:
        raise HTTPException(400, "This file could not be read as an Excel sheet")
    head = [_import_header(h) for h in rows[0]] if rows else []
    col = {}
    for j, h in enumerate(head):
        key = IMPORT_HEADERS.get(h)
        if key and key not in col:
            col[key] = j
    if "name" not in col:
        raise HTTPException(400, "The first row must contain these headings: Club Name, President/Moderator Name, Email ID, Phone Number")
    states = {(s.get("code") or "").upper(): s["id"] for s in await db.states.find({}, {"_id": 0, "id": 1, "code": 1}).to_list(100)}
    out, club_ids = [], []
    for i, r in enumerate(rows[1:501], start=2):
        def cell(key):
            j = col.get(key)
            return str(r[j]).strip() if j is not None and j < len(r) and r[j] is not None else ""
        name = cell("name")
        if not name:
            continue
        if name.lower() == "example riders club":
            continue
        contact = cell("contact_name")
        pres = cell("president_name") or contact
        mod_name = cell("moderator_name") or contact or pres
        club_email = (cell("club_email") or cell("email_id")).lower()
        mod_email = (cell("moderator_email") or cell("email_id") or club_email).lower()
        phone = cell("phone") or cell("moderator_phone") or cell("whatsapp")
        fields = {"name": name, "club_type": (cell("club_type") or "NEAR").upper(), "city": cell("city"),
                  "email": club_email or mod_email, "whatsapp": cell("whatsapp") or phone,
                  "president_name": pres, "moderator_name": mod_name, "contact_name": contact or pres or mod_name,
                  "moderator_email": mod_email, "moderator_phone": cell("moderator_phone") or phone}
        sc = cell("state").upper()
        if sc and sc not in states:
            out.append({"row": i, "club": name, "result": f"skipped: unknown state code {sc}"})
            continue
        if sc:
            fields["state_id"] = states[sc]
        fields = {k: x for k, x in fields.items() if x}
        c = await db.clubs.find_one({"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}}, P)
        if c:
            await db.clubs.update_one({"id": c["id"]}, {"$set": fields | ({"status": "active"} if c.get("status") == "pending" else {})})
            c |= fields
            res = "updated"
        else:
            c = {"id": new_id(), "status": "active", "created_at": now_iso(), "source": "excel_import"} | fields
            await db.clubs.insert_one(c.copy())
            res = "added"
        club_ids.append(c["id"])
        if create_logins and (c.get("moderator_email") or c.get("email")):
            res += "; " + await near_login(c, c.get("moderator_email") or c.get("email"), c.get("moderator_name") or c.get("president_name") or "", c.get("moderator_phone") or "")
        out.append({"row": i, "club": name, "result": res})
    await audit(user, "club.import", "club", "bulk", after={"rows": len(out)})
    return {"rows": out, "club_ids": club_ids, "added": sum(1 for o in out if o["result"].startswith("added")),
            "updated": sum(1 for o in out if o["result"].startswith("updated"))}


class BulkLoginsIn(BaseModel):
    club_ids: list[str] = Field(default_factory=list, max_length=500)


@router.post("/admin/club-logins/bulk")
async def bulk_logins(body: BulkLoginsIn, user=Depends(require())):
    q = {"status": "active"} | ({"id": {"$in": body.club_ids}} if body.club_ids else {})
    out = []
    for c in await db.clubs.find(q, P).sort("name", 1).to_list(500):
        email = c.get("moderator_email") or c.get("email") or ""
        name = c.get("moderator_name") or c.get("president_name") or c.get("contact_name") or c["name"]
        phone = c.get("moderator_phone") or c.get("whatsapp") or ""
        out.append({"club": c["name"], "club_id": c["id"], "email": email, "result": await near_login(c, email, name, phone)})
    await audit(user, "club_login.bulk", "club", "bulk", after={"count": len(out)})
    return {"rows": out, "created": sum(1 for o in out if o["result"].startswith("login created"))}
