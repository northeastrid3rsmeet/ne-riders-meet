import base64
import hashlib
import io
import os
import random
import re
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, Response, UploadFile
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from pydantic import BaseModel, EmailStr, Field
from starlette.concurrency import run_in_threadpool

from core import (NO_ID, SUPER_ADMIN_EMAILS, audit, current_user, db, has_role, hash_pw, is_staff, make_token, mod_clubs,
                  new_id, new_rider_code, next_seq, notify_approvers, now, now_iso, public_user, refresh_rider_code, rider_query,
                  user_from_auth, verify_pw)
from logic import (ACTIVE_REG, ATTENDED, eligible_phase, event_or_404, expire_overdue, has_cap, profile_missing, push_history,
                   rand_code, recalc_amount, refresh_booking, registration_eligibility, usage)
from pymongo.errors import DuplicateKeyError
from storage import APP_NAME, MIME_TYPES, get_object, put_object
from notify_mail import registration_verified
from email_codes import check_code, send_code

router = APIRouter(prefix="/api")
CAPTCHA_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
PUBLIC_PURPOSES = {"upi_qr", "event_banner", "club_logo", "site_asset", "club_submission_logo"}
MAX_BYTES = 8 * 1024 * 1024


# ---------- captcha ----------
def _captcha_image(text: str) -> str:
    img = Image.new("RGB", (180, 60), (250, 244, 235))
    d = ImageDraw.Draw(img)
    for _ in range(8):
        d.line([(random.randint(0, 180), random.randint(0, 60)), (random.randint(0, 180), random.randint(0, 60))],
               fill=(random.randint(150, 210), random.randint(90, 140), random.randint(40, 90)), width=2)
    font = ImageFont.load_default(size=34)
    for i, ch in enumerate(text):
        layer = Image.new("RGBA", (40, 50), (0, 0, 0, 0))
        ImageDraw.Draw(layer).text((6, 4), ch, font=font, fill=(random.randint(40, 120), random.randint(20, 60), 10))
        layer = layer.rotate(random.randint(-25, 25), expand=False)
        img.paste(layer, (10 + i * 32, random.randint(2, 10)), layer)
    for _ in range(250):
        d.point((random.randint(0, 179), random.randint(0, 59)), fill=(120, 80, 40))
    img = img.filter(ImageFilter.SMOOTH)
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def _h(s: str) -> str:
    return hashlib.sha256(s.strip().upper().encode()).hexdigest()


@router.get("/auth/captcha")
async def captcha(mode: str = "image"):
    cid = new_id()
    if mode == "text":
        words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
        a, b = secrets.randbelow(9) + 1, secrets.randbelow(9) + 1
        await db.captchas.insert_one({"id": cid, "answer": str(a + b), "expires_at": (now() + timedelta(minutes=10)).isoformat()})
        return {"captcha_id": cid, "question": f"What is {words[a]} plus {words[b]}? Type the answer as a number."}
    text = "".join(secrets.choice(CAPTCHA_CHARS) for _ in range(5))
    await db.captchas.insert_one({"id": cid, "answer": text, "expires_at": (now() + timedelta(minutes=10)).isoformat()})
    return {"captcha_id": cid, "image": _captcha_image(text)}


async def check_captcha(cid: str, answer: str):
    doc = await db.captchas.find_one_and_delete({"id": cid})
    if not doc or doc["expires_at"] < now_iso() or doc["answer"] != (answer or "").strip().upper():
        raise HTTPException(400, "Captcha is incorrect or expired. Please try the new one.")


# ---------- auth ----------
class SignupCodeIn(BaseModel):
    email: EmailStr
    captcha_id: str
    captcha_answer: str


class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    phone: str = Field(min_length=7, max_length=20)
    password: str = Field(min_length=8, max_length=100)
    email_code: str = Field(pattern=r"^\d{6}$")
    admin_setup_code: str | None = None
    club_id: str | None = None
    dl_number: str = Field(default="", max_length=30)
    blood_group: str = Field(default="", max_length=4)
    state_id: str | None = None
    emergency: str = Field(default="", max_length=20)
    country: str = Field(default="India", max_length=60)
    country_code: str = Field(default="IN", pattern=r"^[A-Za-z]{2}$")
    district_code: str = Field(default="00", pattern=r"^\d{2}$")
    district: str = Field(default="", max_length=60)


class LoginIn(BaseModel):
    identifier: str
    password: str
    captcha_id: str
    captcha_answer: str


@router.post("/auth/signup/code")
async def signup_code(body: SignupCodeIn):
    await check_captcha(body.captcha_id, body.captcha_answer)
    email = body.email.lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(400, "An account with this email already exists. Please log in.")
    await send_code("signup", email, "Confirm your NERM account", "Enter this code on the NERM sign-up page to confirm your email and create your rider profile.")
    return {"ok": True, "message": f"We emailed a 6-digit code to {email}"}


@router.post("/auth/register")
async def register(body: RegisterIn):
    email = body.email.lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(400, "An account with this email already exists. Please log in.")
    if email in SUPER_ADMIN_EMAILS and (body.admin_setup_code or "").strip() != os.environ.get("SUPER_ADMIN_SETUP_CODE", "\0"):
        raise HTTPException(403, "This email is reserved for the NERM super admin. Enter the admin setup code to create it.")
    club = await db.clubs.find_one({"id": body.club_id, "status": "active"}, {"_id": 0, "id": 1}) if body.club_id else None
    if body.club_id and not club:
        raise HTTPException(400, "Selected club is not available")
    state = await db.states.find_one({"id": body.state_id}, {"_id": 0, "id": 1}) if body.state_id else None
    await check_code("signup", email, body.email_code)
    cc = body.country_code.upper()
    region = {"country_code": cc, "state_id": state["id"] if state else None, "district_code": body.district_code if cc == "IN" else "00",
              "dl_number": body.dl_number}
    code = await new_rider_code(region)
    user = {"id": new_id(), "rider_code": code, "email": email, "name": body.name.strip(), "phone": body.phone.strip(), **region,
            "district": body.district.strip() if cc == "IN" else "",
            "password_hash": hash_pw(body.password), "roles": ["super_admin"] if email in SUPER_ADMIN_EMAILS else [],
            "state_scope": [], "club_scope": [], "status": "active", "email_verified": True,
            "club_status": "pending" if club else "none", "club_id": club["id"] if club else None,
            "join_requested_at": now_iso() if club else None, "dl_number": body.dl_number.strip().upper(),
            "blood_group": body.blood_group, "state_id": state["id"] if state else None, "country": body.country.strip() or "India",
            "emergency_contacts": [{"id": new_id(), "name": "Emergency contact", "phone": body.emergency.strip(), "relation": ""}] if body.emergency.strip() else [],
            "motorcycles": [], "attended_years": [], "created_at": now_iso()}
    await db.users.insert_one(user.copy())
    await audit(user, "user.registered", "user", user["id"])
    return {"token": make_token(user), "user": public_user(user)}


@router.post("/auth/login")
async def login(body: LoginIn):
    await check_captcha(body.captcha_id, body.captcha_answer)
    ident = body.identifier.strip()
    q = rider_query(ident) if ident.upper().startswith("NERM-") else {"email": ident.lower()}
    user = await db.users.find_one(q, {"_id": 0})
    if not user or not verify_pw(body.password, user["password_hash"]):
        raise HTTPException(401, "Incorrect Rider ID / email or password")
    if user.get("status") in ("disabled", "deleted"):
        raise HTTPException(403, "This account is disabled. Contact the NERM team.")
    if user["email"] in SUPER_ADMIN_EMAILS and "super_admin" not in user.get("roles", []):
        await db.users.update_one({"id": user["id"]}, {"$addToSet": {"roles": "super_admin"}})
        user["roles"] = user.get("roles", []) + ["super_admin"]
    return {"token": make_token(user), "user": public_user(user)}


@router.get("/auth/me")
async def me(user=Depends(current_user)):
    return {**public_user(user), "profile_missing": profile_missing(user)}


class PwIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=100)


@router.post("/auth/change-password")
async def change_password(body: PwIn, user=Depends(current_user)):
    if not verify_pw(body.current_password, user["password_hash"]):
        raise HTTPException(400, "Current password is incorrect")
    await db.users.update_one({"id": user["id"]}, {"$set": {"password_hash": hash_pw(body.new_password)}, "$inc": {"token_version": 1}})
    u = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    return {"ok": True, "token": make_token(u)}


@router.post("/auth/logout")
async def logout(user=Depends(current_user)):
    await db.users.update_one({"id": user["id"]}, {"$inc": {"token_version": 1}, "$unset": {"last_seen_at": ""}})
    return {"ok": True}


@router.get("/health")
async def health():
    return {"ok": True}


# ---------- profile ----------
PROFILE_FIELDS = ["name", "phone", "dob", "gender", "blood_group", "address", "city", "pincode", "state_id",
                  "club_id", "membership_ref", "emergency_contacts", "motorcycles", "tshirt_size", "attended_years",
                  "photo_path", "bio", "consent_accepted", "dl_number", "country", "country_code", "district_code", "district"]


class ProfileIn(BaseModel):
    model_config = {"extra": "ignore"}
    name: str | None = None
    phone: str | None = None
    dob: str | None = None
    gender: str | None = None
    blood_group: str | None = None
    address: str | None = None
    city: str | None = None
    pincode: str | None = None
    state_id: str | None = None
    club_id: str | None = None
    membership_ref: str | None = None
    emergency_contacts: list[dict] | None = None
    motorcycles: list[dict] | None = None
    tshirt_size: str | None = None
    attended_years: list[int] | None = None
    photo_path: str | None = None
    bio: str | None = None
    consent_accepted: bool | None = None
    dl_number: str | None = Field(default=None, max_length=30)
    country: str | None = Field(default=None, max_length=60)
    country_code: str | None = Field(default=None, pattern=r"^[A-Za-z]{2}$")
    district_code: str | None = Field(default=None, pattern=r"^\d{2}$")
    district: str | None = Field(default=None, max_length=60)


def clean_list(items, keys):
    return [{k: str(i.get(k) or "")[:120] for k in keys} | {"id": i.get("id") or new_id()} for i in items][:10]


async def apply_profile(target: dict, body: ProfileIn, actor: dict):
    data = {k: v for k, v in body.model_dump().items() if v is not None and k in PROFILE_FIELDS}
    if "emergency_contacts" in data:
        data["emergency_contacts"] = clean_list(data["emergency_contacts"], ["name", "relation", "phone"])
    if "motorcycles" in data:
        data["motorcycles"] = clean_list(data["motorcycles"], ["make", "model", "reg_no", "year"])
    if "photo_path" in data and data["photo_path"] and not await db.files.find_one(
            {"storage_path": data["photo_path"], "owner_id": {"$in": [target["id"], actor["id"]]}}):
        raise HTTPException(400, "Invalid photo")
    if "state_id" in data and data["state_id"] and not await db.states.find_one({"id": data["state_id"]}):
        raise HTTPException(400, "Unknown state")
    if "club_id" in data and data["club_id"] != (target.get("club_id") or "") and not actor.get("roles"):
        data.pop("club_id")
    if "club_id" in data and data["club_id"] != (target.get("club_id") or ""):
        if data["club_id"] and not await db.clubs.find_one({"id": data["club_id"]}):
            raise HTTPException(400, "Unknown club")
        data["club_status"] = "pending" if data["club_id"] else "none"
    if data.get("consent_accepted") and not target.get("consent_at"):
        data["consent_at"] = now_iso()
    if data.get("country_code"):
        data["country_code"] = data["country_code"].upper()
    data["updated_at"] = now_iso()
    await db.users.update_one({"id": target["id"]}, {"$set": data})
    if {"country_code", "state_id", "district_code", "dl_number"} & data.keys():
        await refresh_rider_code(await db.users.find_one({"id": target["id"]}, {"_id": 0}))
    await audit(actor, "profile.updated", "user", target["id"], after={k: v for k, v in data.items()
                                                                       if k not in ("emergency_contacts",)})
    return await db.users.find_one({"id": target["id"]}, {"_id": 0})


@router.put("/me/profile")
async def update_profile(body: ProfileIn, user=Depends(current_user)):
    u = await apply_profile(user, body, user)
    return {**public_user(u), "profile_missing": profile_missing(u)}


@router.get("/riders/lookup")
async def rider_lookup(code: str, user=Depends(current_user)):
    r = await db.users.find_one(rider_query(code), {"_id": 0})
    if not r:
        raise HTTPException(404, "No rider found with this Rider ID")
    club = await db.clubs.find_one({"id": r.get("club_id")}, {"_id": 0}) if r.get("club_id") else None
    return {"id": r["id"], "rider_code": r["rider_code"], "name": r["name"], "club": club["name"] if club else None,
            "profile_missing": profile_missing(r)}


@router.get("/me/attendance")
async def my_attendance(user=Depends(current_user)):
    editions = await db.editions.find({}, {"_id": 0}).sort("year", -1).to_list(200)
    regs = await db.registrations.find({"rider_id": user["id"], "status": {"$in": ATTENDED}}, {"_id": 0}).to_list(100)
    events = {e["id"]: e for e in await db.events.find({"id": {"$in": [r["event_id"] for r in regs]}}, {"_id": 0}).to_list(100)}
    auto_years = {events[r["event_id"]].get("edition_year") for r in regs if r["event_id"] in events}
    manual = set(user.get("attended_years") or [])
    return [{**e, "attended": e["year"] in auto_years or e["year"] in manual, "auto": e["year"] in auto_years}
            for e in editions]


# ---------- files ----------
@router.post("/upload")
async def upload(file: UploadFile = File(...), purpose: str = Form("general"), user=Depends(current_user)):
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File is too large (max 8 MB)")
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in MIME_TYPES:
        raise HTTPException(400, "Only JPG, PNG, WEBP, GIF or PDF files are allowed")
    if purpose in PUBLIC_PURPOSES and purpose != "club_submission_logo" and not has_role(user, "registration_admin", "finance_admin"):
        raise HTTPException(403, "Not allowed")
    path = f"{APP_NAME}/{'public' if purpose in PUBLIC_PURPOSES else 'uploads'}/{user['id']}/{new_id()}.{ext}"
    try:
        result = await run_in_threadpool(put_object, path, data, MIME_TYPES[ext])
    except Exception:
        raise HTTPException(502, "Upload failed, please try again shortly")
    rec = {"id": new_id(), "owner_id": user["id"], "storage_path": result["path"], "purpose": purpose,
           "public": purpose in PUBLIC_PURPOSES, "original_filename": file.filename, "content_type": MIME_TYPES[ext],
           "size": result.get("size", len(data)), "is_deleted": False, "created_at": now_iso()}
    await db.files.insert_one(rec.copy())
    return rec


async def _serve(rec):
    try:
        data, ct = await run_in_threadpool(get_object, rec["storage_path"])
    except Exception:
        raise HTTPException(404, "File not available")
    return Response(content=data, media_type=rec.get("content_type", ct), headers={"Cache-Control": "private, max-age=3600"})


@router.get("/public-files/{path:path}")
async def public_file(path: str):
    rec = await db.files.find_one({"storage_path": path, "public": True, "is_deleted": False}, {"_id": 0})
    if not rec:
        raise HTTPException(404, "File not found")
    return await _serve(rec)


@router.get("/files/{path:path}")
async def private_file(path: str, authorization: str = Header(None), auth: str = Query(None)):
    user = await user_from_auth(authorization or (f"Bearer {auth}" if auth else None))
    rec = await db.files.find_one({"storage_path": path, "is_deleted": False}, {"_id": 0})
    allowed = rec and (rec["owner_id"] == user["id"] or rec.get("public") or (
        has_role(user, "registration_admin", "finance_admin", "auditor") if rec.get("purpose") == "payment_proof"
        else rec.get("purpose") == "profile_photo" and is_staff(user)))
    if not allowed:
        raise HTTPException(404, "File not found")
    return await _serve(rec)


# ---------- public content ----------
@router.get("/public/site")
async def site():
    s = await db.settings.find_one({"id": "site"}, {"_id": 0}) or {}
    for k in ("smtp_user", "smtp_app_password_enc"):
        s.pop(k, None)
    ev = None
    if s.get("featured_event_id"):
        ev = await db.events.find_one({"id": s["featured_event_id"], "status": {"$ne": "draft"}}, {"_id": 0})
    if not ev:
        ev = await db.events.find_one({"status": {"$in": ["open", "closed"]}}, {"_id": 0}, sort=[("edition_year", -1)])
    return {"settings": s, "event": await event_public(ev) if ev else None}


async def event_public(ev: dict) -> dict:
    pk = await db.packages.find({"event_id": ev["id"], "active": True}, {"_id": 0}).sort("sort", 1).to_list(50)
    used = await usage(ev["id"], "package_id")
    for p in pk:
        p["left"] = max(0, int(p["capacity"]) - used.get(p["id"], 0)) if has_cap(p.get("capacity")) else None
    phases = await db.phases.find({"event_id": ev["id"]}, {"_id": 0}).sort("priority", 1).to_list(20)
    total_used = sum(used.values())
    hidden = ["account_number"] if not ev.get("show_bank_public") else []
    return {**{k: v for k, v in ev.items() if k not in hidden}, "packages": pk, "phases": phases,
            "seats_left": max(0, int(ev["capacity"]) - total_used) if has_cap(ev.get("capacity")) else None}


@router.get("/events")
async def list_events():
    evs = await db.events.find({"status": {"$ne": "draft"}}, {"_id": 0, "account_number": 0, "ifsc": 0, "account_name": 0}).sort("edition_year", -1).to_list(50)
    return evs


@router.get("/events/{event_id}")
async def get_event(event_id: str):
    ev = await event_or_404(event_id)
    if ev["status"] == "draft":
        raise HTTPException(404, "Event not found")
    return await event_public(ev)


@router.get("/states")
async def states():
    return await db.states.find({}, {"_id": 0}).sort([("north_east", -1), ("name", 1)]).to_list(100)


@router.get("/clubs")
async def clubs(state_id: str | None = None):
    q = {"status": "active"} | ({"state_id": state_id} if state_id else {})
    cl = await db.clubs.find(q, {"_id": 0}).sort("name", 1).to_list(500)
    counts = {r["_id"]: r["n"] for r in await db.users.aggregate([
        {"$match": {"club_status": "verified"}}, {"$group": {"_id": "$club_id", "n": {"$sum": 1}}}]).to_list(500)}
    for c in cl:
        c["member_count"] = counts.get(c["id"], 0)
    return cl


@router.get("/editions")
async def editions():
    return await db.editions.find({}, {"_id": 0}).sort("year", -1).to_list(200)


@router.get("/help")
async def help_list():
    return await db.help_articles.find({"published": True}, {"_id": 0, "body": 0}).sort("sort", 1).to_list(200)


@router.get("/help/{slug}")
async def help_article(slug: str):
    a = await db.help_articles.find_one({"slug": slug, "published": True}, {"_id": 0})
    if not a:
        raise HTTPException(404, "Article not found")
    return a


# ---------- bookings (rider) ----------
class BookingItem(BaseModel):
    rider_code: str
    package_id: str


class BookingIn(BaseModel):
    booking_type: str = Field(pattern="^(self|friends|club)$")
    club_id: str | None = None
    items: list[BookingItem] = Field(min_length=1, max_length=60)
    rules_accepted: bool
    privacy_accepted: bool


@router.post("/events/{event_id}/bookings")
async def create_booking(event_id: str, body: BookingIn, user=Depends(current_user)):
    await expire_overdue()
    ev = await event_or_404(event_id)
    if ev["status"] != "open":
        raise HTTPException(400, "Registration for this event is not open")
    if not (body.rules_accepted and body.privacy_accepted):
        raise HTTPException(400, "Please accept the event rules and privacy notice")
    if not has_role(user, "registration_admin") and body.booking_type == "club" and user.get("club_status") != "verified":
        raise HTTPException(400, "Only approved club members can make club bookings. Send a join request to your club first.")
    limit = int(ev.get("club_booking_max") or 60) if body.booking_type == "club" else int(ev.get("max_riders_per_booking") or 5)
    if len(body.items) > limit:
        raise HTTPException(400, f"A booking can hold at most {limit} riders")
    codes = [i.rider_code.strip().upper() for i in body.items]
    if len(set(codes)) != len(codes):
        raise HTTPException(400, "The same rider is listed twice")
    if body.booking_type == "self" and len(codes) != 1:
        raise HTTPException(400, "A 'For myself' booking must contain only you")
    club = None
    if body.booking_type == "club":
        club = await db.clubs.find_one({"id": body.club_id}, {"_id": 0})
        if not club or not (has_role(user, "registration_admin") or body.club_id in mod_clubs(user)):
            raise HTTPException(403, "Only the club's moderator can make a club booking")
    packages = {p["id"]: p for p in await db.packages.find({"event_id": event_id, "active": True}, {"_id": 0}).to_list(50)}
    phases = await db.phases.find({"event_id": event_id}, {"_id": 0}).to_list(20)
    pk_used = await usage(event_id, "package_id")
    club_used = await usage(event_id, "club_id")
    phase_used = await usage(event_id, "phase_id")
    phase_cap = {p["id"]: int(p["capacity"]) for p in phases if has_cap(p.get("capacity"))}
    quotas = {q["club_id"]: q["quota"] for q in await db.quotas.find({"event_id": event_id}, {"_id": 0}).to_list(500)}
    total_used = sum(pk_used.values())
    if has_cap(ev.get("capacity")) and total_used + len(codes) > int(ev["capacity"]):
        raise HTTPException(400, "Not enough seats left for this event")
    prepared = []
    for item, code in zip(body.items, codes):
        rider = await db.users.find_one(rider_query(code), {"_id": 0})
        if not rider:
            raise HTTPException(400, f"Rider ID {code} not found")
        if body.booking_type == "self" and rider["id"] != user["id"]:
            raise HTTPException(400, "A 'For myself' booking must contain only you")
        if any(p[0]["id"] == rider["id"] for p in prepared):
            raise HTTPException(400, "The same rider is listed twice")
        block_kind, block_why = registration_eligibility(rider, ev)
        if block_kind:
            if rider["id"] == user["id"]:
                if block_kind == "banned":
                    msg = "You are " + block_why[3:]
                elif (block_why or "").startswith("is waiting for their club moderator"):
                    msg = "You are waiting for your club moderator to approve your membership"
                elif (block_why or "").startswith("is "):
                    msg = "You are " + block_why[3:]
                elif block_kind == "profile":
                    msg = "You must complete your profile first: " + block_why.split(": ", 1)[-1]
                else:
                    msg = "You " + block_why
            else:
                msg = f"{rider['name']} ({code}) {block_why}"
            raise HTTPException(400, msg)
        if await db.registrations.find_one({"event_id": event_id, "rider_id": rider["id"], "status": {"$in": ACTIVE_REG}}):
            raise HTTPException(400, f"{rider['name']} ({code}) is already registered for this event")
        if await db.bookings.find_one({"event_id": event_id, "status": "payment_review", "rider_ids": rider["id"]}):
            raise HTTPException(400, f"{rider['name']} ({code}) has a payment under review")
        pkg = packages.get(item.package_id)
        if not pkg:
            raise HTTPException(400, "Selected accommodation is not available")
        if has_cap(pkg.get("capacity")) and pk_used.get(pkg["id"], 0) + 1 > int(pkg["capacity"]):
            raise HTTPException(400, f"{pkg['name']} is full")
        pk_used[pkg["id"]] = pk_used.get(pkg["id"], 0) + 1
        rclub = await db.clubs.find_one({"id": rider.get("club_id")}, {"_id": 0}) if rider.get("club_id") and rider.get("club_status") == "verified" else None
        if club and (rider.get("club_id") != club["id"] or rider.get("club_status") != "verified"):
            raise HTTPException(400, f"{rider['name']} is not a verified member of {club['name']}")
        if rclub and rclub["id"] in quotas:
            if club_used.get(rclub["id"], 0) + 1 > int(quotas[rclub["id"]]):
                raise HTTPException(400, f"{rclub['name']} has used its full quota of {quotas[rclub['id']]} slots")
            club_used[rclub["id"]] = club_used.get(rclub["id"], 0) + 1
        full = {pid for pid, cap in phase_cap.items() if phase_used.get(pid, 0) >= cap}
        phase = eligible_phase(phases, rclub, full)
        if phase is None:
            open_phase = eligible_phase(phases, rclub)
            if open_phase:
                raise HTTPException(400, f"{open_phase['name']} is sold out – no slots left for {rider['name']}'s affiliation")
            raise HTTPException(400, f"No registration phase is currently open for {rider['name']}'s affiliation")
        if phase.get("id"):
            phase_used[phase["id"]] = phase_used.get(phase["id"], 0) + 1
        prepared.append((rider, pkg, rclub, phase))

    booking_id = new_id()
    prefix = ev.get("reg_prefix") or "NERM"
    need_verify = ev.get("require_verification", True)
    reg_ids = [new_id() for _ in prepared]
    booking = {"id": booking_id, "ref": f"{prefix}-B{rand_code()}", "event_id": event_id, "created_by": user["id"],
               "created_by_name": user["name"], "booking_type": body.booking_type,
               "club_id": club["id"] if club else None, "registration_ids": reg_ids,
               "rider_ids": [p[0]["id"] for p in prepared], "amount": sum(float(p[1].get("price") or 0) for p in prepared),
               "status": "creating", "history": [], "created_at": now_iso(),
               "declarations": {"rules": True, "privacy": True, "notice_version": ev.get("privacy_version", "v1")}}
    await db.bookings.insert_one(booking.copy())
    try:
        for rid, (rider, pkg, rclub, phase) in zip(reg_ids, prepared):
            country = (rider.get("country") or "India").strip()
            category = "international" if country.lower() != "india" else ("club" if rclub else "solo")
            auto_ok = (not need_verify) or (club is not None and category != "international")
            await db.registrations.insert_one({
                "category": category, "country": country,
                "approver_club_id": ev.get("host_club_id") if category == "solo" else None,
                "id": rid, "code": f"{prefix}-{await next_seq('regcode_' + prefix):06d}", "event_id": event_id,
                "active_key": f"{event_id}:{rider['id']}",
                "booking_id": booking_id, "rider_id": rider["id"], "rider_code": rider["rider_code"],
                "rider_name": rider["name"], "package_id": pkg["id"], "package_name": pkg["name"],
                "price": float(pkg.get("price") or 0), "phase_id": phase.get("id"), "phase_name": phase.get("name"),
                "club_id": rclub["id"] if rclub else None, "club_name": rclub["name"] if rclub else None,
                "club_type": rclub.get("club_type") if rclub else None, "state_id": rider.get("state_id"),
                "status": "VERIFIED" if auto_ok else "PENDING_VERIFICATION",
                "verification": {"by": user["name"], "at": now_iso(), "decision": "vouched", "remarks": "Club booking"} if club and category != "international" else None,
                "created_at": now_iso(), "updated_at": now_iso()})
        used_now = await usage(event_id, "package_id")
        over = [p for p in packages.values() if has_cap(p.get("capacity")) and used_now.get(p["id"], 0) > int(p["capacity"])]
        for cid_ in {p[2]["id"] for p in prepared if p[2] and p[2]["id"] in quotas}:
            if await db.registrations.count_documents({"event_id": event_id, "club_id": cid_, "status": {"$in": ACTIVE_REG}}) > int(quotas[cid_]):
                raise HTTPException(400, "Your club's quota was just used up by another booking. Please check again.")
        phase_now = await usage(event_id, "phase_id")
        mine = {p[3].get("id") for p in prepared}
        if any(phase_now.get(pid, 0) > cap for pid, cap in phase_cap.items() if pid in mine):
            raise HTTPException(400, "That phase just sold out. Please check the live board.")
        if over or (has_cap(ev.get("capacity")) and sum(used_now.values()) > int(ev["capacity"])):
            raise HTTPException(400, "Those slots were just taken by someone else. Please choose again.")
    except Exception as exc:
        await db.registrations.delete_many({"booking_id": booking_id})
        await db.bookings.delete_one({"id": booking_id})
        if isinstance(exc, DuplicateKeyError):
            raise HTTPException(400, "One of these riders is already registered for this event")
        raise
    await db.bookings.update_one({"id": booking_id}, {"$set": {"status": "awaiting_verification"}})
    await push_history(booking_id, "submitted", f"Booking submitted for {len(prepared)} rider(s)", user)
    await audit(user, "booking.created", "booking", booking_id, after={"ref": booking["ref"], "riders": codes})
    pending_regs = await db.registrations.count_documents({"booking_id": booking_id, "status": "PENDING_VERIFICATION"})
    if pending_regs:
        note = f"New registration {booking['ref']} by {user['name']} — {pending_regs} rider(s) awaiting your confirmation"
    else:
        note = f"New registration {booking['ref']} by {user['name']} — {len(prepared)} rider(s), awaiting payment"
    await notify_approvers(note, kind="registration", link="/admin/registrations", exclude_uid=user["id"])
    await refresh_booking(booking_id, user)
    for reg in await db.registrations.find({"booking_id": booking_id, "status": {"$in": ["VERIFIED", "CONFIRMED"]}}, {"_id": 0}).to_list(100):
        await registration_verified(reg)
    return await booking_detail(booking_id, user)


async def booking_detail(booking_id: str, user: dict) -> dict:
    b = await db.bookings.find_one({"id": booking_id}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Booking not found")
    if b["created_by"] != user["id"] and user["id"] not in b.get("rider_ids", []) and not has_role(
            user, "registration_admin", "finance_admin", "auditor"):
        raise HTTPException(404, "Booking not found")
    b["registrations"] = await db.registrations.find({"booking_id": booking_id}, {"_id": 0, "pass_token": 0}).to_list(200)
    if user["id"] in b.get("revoked_ids", []) and not has_role(user, "registration_admin", "finance_admin", "auditor"):
        b["registrations"] = [r for r in b["registrations"] if not r.get("transferred_from") or r["rider_id"] == user["id"]]
        b["transferred_note"] = "Slots you transferred to other riders are no longer shown here."
    ev = await db.events.find_one({"id": b["event_id"]}, {"_id": 0})
    b["event"] = {k: ev.get(k) for k in ["id", "title", "code", "edition_year", "venue", "start_date", "end_date",
                                          "upi_id", "payee_name", "bank_name", "account_name", "account_number",
                                          "ifsc", "branch", "upi_qr_path", "payment_instructions", "hold_hours",
                                          "refund_policy"]}
    return b


@router.get("/me/bookings")
async def my_bookings(user=Depends(current_user)):
    await expire_overdue()
    bs = await db.bookings.find({"$or": [{"created_by": user["id"]}, {"rider_ids": user["id"]}]}, {"_id": 0}) \
        .sort("created_at", -1).to_list(100)
    evs = {e["id"]: e for e in await db.events.find({}, {"_id": 0, "id": 1, "title": 1}).to_list(100)}
    for b in bs:
        b["event_title"] = evs.get(b["event_id"], {}).get("title")
        b["registrations"] = await db.registrations.find({"booking_id": b["id"]}, {"_id": 0, "pass_token": 0}).to_list(100)
    return bs


@router.get("/bookings/{booking_id}")
async def get_booking(booking_id: str, user=Depends(current_user)):
    await expire_overdue()
    return await booking_detail(booking_id, user)


class PaymentIn(BaseModel):
    method: str = Field(pattern="^(upi|bank)$")
    utr: str = Field(min_length=6, max_length=40)
    proof_path: str
    paid_on: str | None = None
    payer_name: str | None = None


@router.post("/bookings/{booking_id}/payment")
async def submit_payment(booking_id: str, body: PaymentIn, user=Depends(current_user)):
    await expire_overdue()
    b = await db.bookings.find_one({"id": booking_id}, {"_id": 0})
    if not b or b["created_by"] != user["id"]:
        raise HTTPException(404, "Booking not found")
    if b["status"] != "payment_pending":
        raise HTTPException(400, "This booking is not waiting for payment")
    if (await db.settings.find_one({"id": "site"}, {"_id": 0, "manual_payment_enabled": 1}) or {}).get("manual_payment_enabled") is False:
        raise HTTPException(400, "UPI / bank transfer is switched off. Please pay online.")
    if not re.fullmatch(r"[A-Za-z0-9]+", body.utr.strip()):
        raise HTTPException(400, "UTR / reference should contain only letters and numbers")
    if await db.bookings.find_one({"payment.utr": body.utr.strip().upper(), "id": {"$ne": booking_id}}):
        raise HTTPException(400, "This UTR has already been used for another booking")
    if not await db.files.find_one({"storage_path": body.proof_path, "owner_id": user["id"]}):
        raise HTTPException(400, "Please upload the payment screenshot")
    pay = {"method": body.method, "utr": body.utr.strip().upper(), "proof_path": body.proof_path,
           "paid_on": body.paid_on, "payer_name": body.payer_name, "amount": b["amount"], "submitted_at": now_iso()}
    try:
        res = await db.bookings.update_one({"id": booking_id, "status": "payment_pending"}, {"$set": {"status": "payment_review", "payment": pay},
                                                                                         "$push": {"payment_attempts": pay}})
    except DuplicateKeyError:
        raise HTTPException(400, "This UTR has already been used for another booking")
    if not res.modified_count:
        raise HTTPException(400, "This booking is not waiting for payment")
    await push_history(booking_id, "payment_review", f"Payment proof submitted (UTR {pay['utr']})", user)
    await audit(user, "payment.submitted", "booking", booking_id, after={"utr": pay["utr"]})
    await notify_approvers(f"Payment proof submitted for {b['ref']} by {user['name']} (UTR {pay['utr']}) — awaiting your confirmation",
                           kind="payment", link="/admin/payments", exclude_uid=user["id"])
    return await booking_detail(booking_id, user)


@router.post("/bookings/{booking_id}/cancel")
async def cancel_booking(booking_id: str, user=Depends(current_user)):
    b = await db.bookings.find_one({"id": booking_id}, {"_id": 0})
    if not b or b["created_by"] != user["id"]:
        raise HTTPException(404, "Booking not found")
    if b["status"] not in ("awaiting_verification", "payment_pending"):
        raise HTTPException(400, "This booking can no longer be cancelled by you. Contact the NERM team.")
    await db.bookings.update_one({"id": booking_id}, {"$set": {"status": "cancelled"}})
    await db.registrations.update_many({"booking_id": booking_id, "status": {"$in": ACTIVE_REG}},
                                       {"$set": {"status": "CANCELLED", "updated_at": now_iso()}, "$unset": {"active_key": ""}})
    await push_history(booking_id, "cancelled", "Cancelled by rider", user)
    await audit(user, "booking.cancelled", "booking", booking_id)
    return await booking_detail(booking_id, user)


@router.post("/registrations/{reg_id}/resubmit")
async def resubmit(reg_id: str, user=Depends(current_user)):
    r = await db.registrations.find_one({"id": reg_id}, {"_id": 0})
    if not r or r["rider_id"] != user["id"] or r["status"] != "NEEDS_INFORMATION":
        raise HTTPException(400, "Nothing to resubmit")
    await db.registrations.update_one({"id": reg_id}, {"$set": {"status": "PENDING_VERIFICATION", "updated_at": now_iso()}})
    await push_history(r["booking_id"], "resubmitted", f"{r['rider_name']} updated details and resubmitted", user)
    await notify_approvers(f"{r['rider_name']} resubmitted {r.get('code') or reg_id} — awaiting your confirmation",
                           kind="registration", link="/admin/registrations", exclude_uid=user["id"])
    return {"ok": True}


@router.post("/registrations/{reg_id}/withdraw")
async def withdraw(reg_id: str, user=Depends(current_user)):
    r = await db.registrations.find_one({"id": reg_id}, {"_id": 0})
    b = await db.bookings.find_one({"id": r["booking_id"]}, {"_id": 0}) if r else None
    if not r or r["rider_id"] != user["id"] or b["status"] not in ("awaiting_verification", "payment_pending"):
        raise HTTPException(400, "This registration can no longer be withdrawn by you")
    await db.registrations.update_one({"id": reg_id}, {"$set": {"status": "CANCELLED", "updated_at": now_iso()}, "$unset": {"active_key": ""}})
    await recalc_amount(b["id"])
    if not await db.registrations.count_documents({"booking_id": b["id"], "status": {"$in": ACTIVE_REG}}):
        await db.bookings.update_one({"id": b["id"]}, {"$set": {"status": "cancelled"}})
    await push_history(b["id"], "withdrawn", f"{r['rider_name']} withdrew from this booking", user)
    await refresh_booking(b["id"], user)
    return {"ok": True}


@router.get("/me/registrations")
async def my_registrations(user=Depends(current_user)):
    regs = await db.registrations.find({"rider_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(50)
    evs = {e["id"]: e for e in await db.events.find({}, {"_id": 0}).to_list(100)}
    out = []
    for r in regs:
        e = evs.get(r["event_id"], {})
        if r["status"] not in ATTENDED or r.get("pass_status") != "active":
            r.pop("pass_token", None)
        out.append({**r, "event": {k: e.get(k) for k in ["title", "code", "edition_year", "venue", "start_date",
                                                          "end_date", "tagline", "pass_instructions"]}})
    return out
