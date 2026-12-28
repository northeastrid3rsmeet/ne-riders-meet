import asyncio
import io
import json
import logging
import re
import secrets
from datetime import timedelta
from html import escape

import httpx
from bson import Binary
from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Request, Response, UploadFile
from PIL import Image
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from core import audit, current_user, db, has_role, hash_pw, new_id, now, now_iso, require, rider_query, user_from_auth, verify_pw
from emailer import EMAIL_FROM_NAME, _is_test, send_email
from gmail_sender import bounced_recipients
from notify_mail import deliver
from routes_public import check_captcha
from storage import APP_NAME, get_object, put_object

router = APIRouter(prefix="/api")
logger = logging.getLogger(__name__)
P = {"_id": 0}
_bg: set = set()

# ---------- zone detection ----------
CENTROIDS = {"Assam": (26.2, 92.9), "Arunachal Pradesh": (28.2, 94.7), "Manipur": (24.7, 93.9), "Meghalaya": (25.5, 91.4),
             "Mizoram": (23.2, 92.9), "Nagaland": (26.1, 94.5), "Sikkim": (27.5, 88.5), "Tripura": (23.8, 91.6)}


class GeoIn(BaseModel):
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    state_id: str | None = None


async def reverse_state(lat: float, lon: float) -> str | None:
    try:
        async with httpx.AsyncClient(timeout=8, headers={"User-Agent": "NERM-Online/1.0 (zone detection)"}) as c:
            r = await c.get("https://nominatim.openstreetmap.org/reverse",
                            params={"lat": lat, "lon": lon, "format": "json", "zoom": 5, "accept-language": "en"})
        return (r.json().get("address") or {}).get("state")
    except Exception as exc:
        logger.warning("reverse geocode failed: %s", exc)
        return None


@router.post("/zone/detect")
async def detect_zone(body: GeoIn, authorization: str | None = Header(None)):
    try:
        viewer = await user_from_auth(authorization)
    except HTTPException:
        viewer = None
    if body.state_id:
        st = await db.states.find_one({"id": body.state_id, "code": {"$ne": "OT"}}, P)
        if not st:
            raise HTTPException(404, "State not found")
        name, body.lat, body.lon = st["name"], *CENTROIDS.get(st["name"], (None, None))
    elif body.lat is None or body.lon is None:
        raise HTTPException(400, "Location or state is required")
    else:
        name = await reverse_state(body.lat, body.lon)
    if name is None and 21.5 <= body.lat <= 29.6 and 88.0 <= body.lon <= 97.5:
        name = min(CENTROIDS, key=lambda s: (CENTROIDS[s][0] - body.lat) ** 2 + (CENTROIDS[s][1] - body.lon) ** 2)
    st = await db.states.find_one({"name": name}, P) if name in CENTROIDS else None
    out = {"lat": round(body.lat, 2) if body.lat is not None else None, "lon": round(body.lon, 2) if body.lon is not None else None,
           "manual": bool(body.state_id), "place_state": name, "in_north_east": bool(st)}
    if st:
        out |= {"state_id": st["id"], "zone": st["name"]}
    if st and viewer:
        club_ids = [c["id"] for c in await db.clubs.find({"state_id": st["id"], "status": "active"}, {"_id": 0, "id": 1}).to_list(500)]
        since = (now() - timedelta(minutes=3)).isoformat()
        member = {"club_id": {"$in": club_ids}, "club_status": "verified"}
        out |= {"clubs": len(club_ids), "members": await db.users.count_documents(member),
                "online": await db.users.count_documents(member | {"last_seen_at": {"$gte": since}})}
    elif st:
        out["clubs"] = await db.clubs.count_documents({"state_id": st["id"], "status": "active"})
    return out


# ---------- club rides ----------
class RideIn(BaseModel):
    club_id: str
    title: str = Field(min_length=3, max_length=120)
    ride_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    meet_time: str = ""
    start_point: str = Field(min_length=2, max_length=200)
    destination: str = Field(min_length=2, max_length=200)
    distance_km: float | None = None
    max_riders: int | None = Field(default=None, ge=1, le=2000)
    description: str = Field(default="", max_length=3000)
    route: str = Field(default="", max_length=3000)
    rules: str = Field(default="", max_length=3000)
    map_url: str = Field(default="", max_length=500, pattern=r"^($|https?://)")
    public: bool = True


def can_manage_club(user: dict | None, club_id: str) -> bool:
    if not user:
        return False
    return has_role(user, "registration_admin") or ("club_moderator" in (user.get("roles") or []) and club_id in (user.get("club_scope") or []))


def ride_view(r: dict, user: dict | None) -> dict:
    ids = [p["id"] for p in r.get("participants", [])]
    member = bool(user) and user.get("club_id") == r["club_id"] and user.get("club_status") == "verified"
    manage = can_manage_club(user, r["club_id"])
    full = bool(r.get("max_riders")) and len(ids) >= r["max_riders"]
    return {**{k: v for k, v in r.items() if k != "participants"}, "joined_count": len(ids), "joined": bool(user) and user["id"] in ids,
            "public": r.get("public", True), "is_member": member,
            "can_join": member and r["status"] == "scheduled" and not full, "can_manage": manage, "is_full": full,
            "participants": r.get("participants", []) if (member or manage) else []}


@router.get("/rides")
async def list_rides(when: str = "upcoming", authorization: str | None = Header(None)):
    try:
        user = await user_from_auth(authorization) if authorization else None
    except HTTPException:
        user = None
    today = now().date().isoformat()
    m = {"ride_date": {"$lt": today, "$gte": (now() - timedelta(days=30)).date().isoformat()}} if when == "past" else {"ride_date": {"$gte": today}}
    vis = [{"public": {"$ne": False}}]
    if user:
        vis += [{"club_id": user.get("club_id")}] if user.get("club_status") == "verified" else []
        vis += [{"club_id": {"$in": user.get("club_scope") or []}}] if "club_moderator" in (user.get("roles") or []) else []
        if has_role(user, "registration_admin"):
            vis = [{}]
    rides = await db.rides.find(m | {"$or": vis}, P).sort("ride_date", -1 if when == "past" else 1).to_list(300)
    clubs = {c["id"]: c for c in await db.clubs.find({"id": {"$in": list({r["club_id"] for r in rides})}}, {"_id": 0, "id": 1, "state_id": 1, "logo_path": 1}).to_list(500)}
    states = {s["id"]: s["name"] for s in await db.states.find({}, {"_id": 0, "id": 1, "name": 1}).to_list(100)}
    out = []
    for r in rides:
        c = clubs.get(r["club_id"], {})
        out.append(ride_view(r, user) | {"zone": states.get(c.get("state_id")) or "Other zones", "state_id": c.get("state_id"),
                                         "club_logo": c.get("logo_path") or r.get("club_logo")})
    return out


@router.get("/rides/{rid}")
async def ride_detail(rid: str, authorization: str | None = Header(None)):
    try:
        user = await user_from_auth(authorization) if authorization else None
    except HTTPException:
        user = None
    r = await db.rides.find_one({"id": rid}, P)
    member = bool(user) and user.get("club_id") == (r or {}).get("club_id") and user.get("club_status") == "verified"
    if not r or (r.get("public") is False and not (member or can_manage_club(user, r["club_id"]))):
        raise HTTPException(404, "Ride not found")
    c = await db.clubs.find_one({"id": r["club_id"]}, {"_id": 0, "state_id": 1, "logo_path": 1}) or {}
    st = await db.states.find_one({"id": c.get("state_id")}, {"_id": 0, "name": 1}) if c.get("state_id") else None
    v = ride_view(r, user) | {"zone": st["name"] if st else "Other zones", "club_logo": c.get("logo_path") or r.get("club_logo")}
    if v["participants"]:
        photos = {u["id"]: u.get("photo_path") for u in await db.users.find({"id": {"$in": [p["id"] for p in v["participants"]]}}, {"_id": 0, "id": 1, "photo_path": 1}).to_list(2000)}
        v["participants"] = [p | {"photo_path": photos.get(p["id"])} for p in v["participants"]]
    return v


@router.post("/rides")
async def create_ride(body: RideIn, user=Depends(current_user)):
    if not can_manage_club(user, body.club_id):
        raise HTTPException(403, "Only this club's moderators can create club rides")
    club = await db.clubs.find_one({"id": body.club_id}, P)
    if not club:
        raise HTTPException(404, "Club not found")
    r = body.model_dump() | {"id": new_id(), "club_name": club["name"], "club_logo": club.get("logo_path"), "status": "scheduled",
                             "created_by": user["id"], "created_by_name": user["name"], "participants": [], "created_at": now_iso()}
    await db.rides.insert_one(r.copy())
    await audit(user, "ride.created", "ride", r["id"])
    members = await db.users.find({"club_id": body.club_id, "club_status": "verified", "id": {"$ne": user["id"]}}, {"_id": 0, "id": 1}).to_list(2000)
    if members:
        await db.notifications.insert_many([{"id": new_id(), "user_id": u["id"], "read": False, "created_at": now_iso(),
                                             "text": f"New club ride: {body.title} on {body.ride_date}"} for u in members])
    return ride_view(r, user)


@router.put("/rides/{rid}")
async def update_ride(rid: str, body: RideIn, user=Depends(current_user)):
    r = await db.rides.find_one({"id": rid}, P)
    if not r or not can_manage_club(user, r["club_id"]):
        raise HTTPException(404, "Ride not found")
    if r["status"] != "scheduled":
        raise HTTPException(400, "Only scheduled rides can be edited")
    if body.max_riders and body.max_riders < len(r.get("participants", [])):
        raise HTTPException(400, f"{len(r['participants'])} riders have already joined; the limit can't be lower than that")
    upd = body.model_dump(exclude={"club_id"}) | {"updated_at": now_iso()}
    await db.rides.update_one({"id": rid}, {"$set": upd})
    if r.get("participants"):
        await db.notifications.insert_many([{"id": new_id(), "user_id": p["id"], "read": False, "created_at": now_iso(),
                                             "text": f"Club ride updated: {body.title} on {body.ride_date} – check the new details"} for p in r["participants"]])
    return ride_view({**r, **upd}, user)


@router.post("/rides/{rid}/cancel")
async def cancel_ride(rid: str, user=Depends(current_user)):
    r = await db.rides.find_one({"id": rid}, P)
    if not r or not can_manage_club(user, r["club_id"]):
        raise HTTPException(404, "Ride not found")
    res = await db.rides.update_one({"id": rid, "status": "scheduled"}, {"$set": {"status": "cancelled"}})
    if res.modified_count and r.get("participants"):
        await db.notifications.insert_many([{"id": new_id(), "user_id": p["id"], "read": False, "created_at": now_iso(),
                                             "text": f"Club ride cancelled: {r['title']} ({r['ride_date']})"} for p in r["participants"]])
    return {"ok": True}


@router.post("/rides/{rid}/join")
async def join_ride(rid: str, user=Depends(current_user)):
    r = await db.rides.find_one({"id": rid, "status": "scheduled"}, P)
    if not r:
        raise HTTPException(404, "Ride not found")
    if user.get("club_id") != r["club_id"] or user.get("club_status") != "verified":
        raise HTTPException(403, f"Only approved members of {r['club_name']} can join this ride")
    cond = {"id": rid, "status": "scheduled", "participants.id": {"$ne": user["id"]}}
    if r.get("max_riders"):
        cond[f"participants.{r['max_riders'] - 1}"] = {"$exists": False}
    res = await db.rides.update_one(cond, {"$push": {"participants": {"id": user["id"], "name": user["name"], "rider_code": user["rider_code"], "at": now_iso()}}})
    if not res.modified_count:
        raise HTTPException(400, "You have already joined, or this ride is full")
    return {"ok": True}


@router.post("/rides/{rid}/leave")
async def leave_ride(rid: str, user=Depends(current_user)):
    await db.rides.update_one({"id": rid}, {"$pull": {"participants": {"id": user["id"]}}})
    return {"ok": True}


# ---------- SOS ----------
class SosIn(BaseModel):
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    message: str = Field(default="", max_length=500)


async def sos_recipients(club_id: str | None) -> tuple[list[dict], list[str]]:
    q = [{"roles": {"$in": ["super_admin", "registration_admin"]}}]
    if club_id:
        q.append({"roles": "club_moderator", "club_scope": club_id})
    staff = await db.users.find({"$or": q, "status": {"$ne": "disabled"}}, {"_id": 0, "id": 1, "email": 1}).to_list(200)
    emails = {u["email"] for u in staff if u.get("email")}
    for c in await db.support_contacts.find({"kind": "webmaster", "active": {"$ne": False}}, {"_id": 0, "email": 1}).to_list(20):
        if c.get("email"):
            emails.add(c["email"].strip().lower())
    return staff, sorted(emails)[:50]


async def email_sos(s: dict, emails: list[str]):
    loc = f"{s['lat']:.5f}, {s['lon']:.5f}" if s.get("lat") is not None else "Location not shared"
    rows = "".join(f'<tr><td style="padding:4px 12px 4px 0;color:#6b4f3a">{escape(k)}</td><td style="padding:4px 0"><b>{escape(str(v))}</b></td></tr>'
                   for k, v in [("Rider", f"{s['rider_name']} ({s['rider_code']})"), ("Phone", s.get("phone") or "—"), ("Club", s.get("club_name") or "Independent"),
                                ("Location (lat, lon)", loc), ("Message", s.get("message") or "—"), ("Time", s["created_at"][:16].replace("T", " ") + " UTC")])
    html = (f'<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;color:#2b1a0e">'
            f'<h2 style="color:#b91c1c;margin:0 0 12px">SOS emergency alert</h2><p>A rider has pressed SOS in the {escape(EMAIL_FROM_NAME)} app.</p>'
            f'<table role="presentation">{rows}</table>'
            f'<p style="margin-top:16px"><b>Open the NERM app → SOS Monitor</b> to acknowledge and resolve this alert.</p>'
            f'<p style="font-size:12px;color:#888;margin-top:24px">Sent by {escape(EMAIL_FROM_NAME)}. We never ask for your password by email.</p></td></tr></table>')
    ref = None
    try:
        sent = await send_email(to=emails, subject=f"SOS: {s['rider_name']} needs help", html=html, idempotency_key=f"sos-{s['id']}-{s.get('updates', 0)}")
        status = "sent" if sent is not None else "none"
        ref = sent
    except Exception as exc:
        logger.warning("SOS email failed: %s", exc)
        status = "failed"
    upd = {"email_status": status, "email_to": [e for e in emails if not _is_test(e)]}
    cond = {"id": s["id"], "updates": s.get("updates", 0)}
    if ref and ref.startswith("gmail:"):
        upd["email_via"] = "gmail"
        await db.sos.update_one({"id": s["id"]}, {"$addToSet": {"email_threads": ref.split(":")[2]}})
    elif ref:
        upd["email_via"] = "app_password"
    await db.sos.update_one(cond, {"$set": upd})
    return status


async def check_bounces(s: dict) -> dict:
    last = s.get("bounce_checked_at") or ""
    if not s.get("email_threads") or last > (now() - timedelta(seconds=60)).isoformat() or s["created_at"] < (now() - timedelta(days=3)).isoformat():
        return s
    try:
        failed = set()
        for th in s["email_threads"]:
            failed |= set(await bounced_recipients(th, s.get("email_to") or []))
    except Exception as exc:
        logger.warning("bounce check failed: %s", exc)
        await db.sos.update_one({"id": s["id"]}, {"$set": {"bounce_check_error": True}})
        return {**s, "bounce_check_error": True}
    contacts = []
    for e in sorted(failed):
        rx = {"$regex": f"^{re.escape(e)}$", "$options": "i"}
        u = await db.users.find_one({"email": rx}, {"_id": 0, "name": 1, "phone": 1}) or \
            await db.support_contacts.find_one({"email": rx}, {"_id": 0, "name": 1, "phone": 1}) or {}
        contacts.append({"email": e, "name": u.get("name"), "phone": u.get("phone")})
    upd = {"bounced": contacts, "bounce_checked_at": now_iso(), "bounce_check_error": False}
    await db.sos.update_one({"id": s["id"]}, {"$set": upd})
    return {**s, **upd}


async def alert_staff(s: dict, user: dict, text: str) -> dict:
    staff, emails = await sos_recipients(s["club_id"])
    notes = [{"id": new_id(), "user_id": u["id"], "read": False, "created_at": now_iso(), "text": text, "kind": "sos", "link": "/sos-monitor"}
             for u in staff if u["id"] != user["id"]]
    if notes:
        await db.notifications.insert_many(notes)
    status = "none"
    if emails:
        await db.sos.update_one({"id": s["id"]}, {"$set": {"email_status": "pending"}})
        task = asyncio.create_task(email_sos(s, emails))
        _bg.add(task)
        task.add_done_callback(_bg.discard)
        status = "pending"
    else:
        await db.sos.update_one({"id": s["id"]}, {"$set": {"email_status": "none"}})
    return {"notified": len(notes), "emailed": len(emails), "email_status": status}


@router.post("/sos")
async def raise_sos(body: SosIn, user=Depends(current_user)):
    active = await db.sos.find_one({"user_id": user["id"], "status": {"$in": ["open", "acknowledged"]},
                                    "created_at": {"$gte": (now() - timedelta(hours=6)).isoformat()}}, P, sort=[("created_at", -1)])
    if active:
        upd = {"updates": active.get("updates", 0) + 1, "updated_at": now_iso()}
        if body.lat is not None:
            upd |= {"lat": body.lat, "lon": body.lon}
        if body.message:
            upd["message"] = body.message
        await db.sos.update_one({"id": active["id"]}, {"$set": upd})
        s = {**active, **upd}
        what = "shared a new location" if body.lat is not None else "pressed SOS again"
        out = await alert_staff(s, user, f"SOS update: {user['name']} ({user['rider_code']}) {what}. Open SOS Monitor.")
        return {**s, **out, "duplicate": True}
    club = await db.clubs.find_one({"id": user.get("club_id")}, P) if user.get("club_status") == "verified" else None
    s = {"id": new_id(), "user_id": user["id"], "rider_name": user["name"], "rider_code": user["rider_code"], "phone": user.get("phone"),
         "blood_group": user.get("blood_group"), "emergency_contacts": user.get("emergency_contacts") or [],
         "club_id": club["id"] if club else None, "club_name": club["name"] if club else None, "updates": 0,
         "lat": body.lat, "lon": body.lon, "message": body.message, "status": "open", "email_status": "pending", "created_at": now_iso()}
    await db.sos.insert_one(s.copy())
    out = await alert_staff(s, user, f"SOS from {user['name']} ({user['rider_code']}){' – ' + club['name'] if club else ''}. Open SOS Monitor.")
    await audit(user, "sos.raised", "sos", s["id"])
    return {**s, **out, "email_status": out["email_status"]}


def sos_scope(user: dict) -> dict:
    if has_role(user, "registration_admin"):
        return {}
    if "club_moderator" in (user.get("roles") or []) and user.get("club_scope"):
        return {"club_id": {"$in": user["club_scope"]}}
    raise HTTPException(403, "Only the Web Master team and club moderators can view SOS alerts")


@router.get("/sos")
async def list_sos(status: str | None = None, user=Depends(current_user)):
    m = sos_scope(user) | ({"status": status} if status else {})
    items = await db.sos.find(m, P).sort("created_at", -1).limit(200).to_list(200)
    active = [i for i, s in enumerate(items) if s["status"] != "resolved"][:20]
    checked = await asyncio.gather(*(check_bounces(items[i]) for i in active))
    for i, s in zip(active, checked):
        items[i] = s
    return items


@router.post("/sos/{sid}/location")
async def sos_location(sid: str, body: GeoIn, user=Depends(current_user)):
    if body.lat is None or body.lon is None:
        raise HTTPException(400, "Location is required")
    s = await db.sos.find_one({"id": sid, "user_id": user["id"], "status": {"$in": ["open", "acknowledged"]}}, P)
    if not s:
        raise HTTPException(404, "This SOS is no longer active")
    upd = {"lat": body.lat, "lon": body.lon, "updates": s.get("updates", 0) + 1, "updated_at": now_iso()}
    await db.sos.update_one({"id": sid}, {"$set": upd})
    out = await alert_staff({**s, **upd}, user, f"SOS update: {user['name']} ({user['rider_code']}) shared a new location. Open SOS Monitor.")
    return {**s, **upd, **out}


@router.get("/sos/mine")
async def my_sos(user=Depends(current_user)):
    return await db.sos.find({"user_id": user["id"]}, P).sort("created_at", -1).limit(10).to_list(10)


@router.post("/sos/{sid}/status")
async def sos_status(sid: str, body: dict, user=Depends(current_user)):
    st = body.get("status")
    if st not in ("acknowledged", "resolved"):
        raise HTTPException(400, "Invalid status")
    if st == "resolved" and await db.sos.find_one({"id": sid, "user_id": user["id"]}):
        m = {"id": sid, "user_id": user["id"]}
    else:
        m = {"id": sid} | sos_scope(user)
        if st == "acknowledged":
            m["status"] = "open"
    res = await db.sos.update_one(m, {"$set": {"status": st, f"{st}_by": user["name"], f"{st}_at": now_iso()}})
    if not res.matched_count:
        raise HTTPException(404 if not await db.sos.find_one({"id": sid}) else 409, "SOS not found" if st != "acknowledged" else "This SOS was already acknowledged or resolved")
    s = await db.sos.find_one({"id": sid}, P)
    if s["user_id"] != user["id"]:
        await db.notifications.insert_one({"id": new_id(), "user_id": s["user_id"], "read": False, "created_at": now_iso(),
                                           "text": f"Your SOS was {st} by {user['name']}"})
    return {"ok": True}


# ---------- install app (manifest & icons) ----------
_icon_cache: dict = {}


@router.get("/manifest.json")
async def manifest():
    s = await db.settings.find_one({"id": "site"}, P) or {}
    name = s.get("site_name") or "North East Riders Meet"
    return Response(media_type="application/manifest+json", content=json.dumps({
        "name": name, "short_name": s.get("app_short_name") or "NERM", "description": s.get("seo_description") or s.get("tagline") or name,
        "start_url": "/", "scope": "/", "display": "standalone", "background_color": "#f6efe4", "theme_color": "#c8521a",
        "icons": [{"src": f"/api/app-icon/{n}.png", "sizes": f"{n}x{n}", "type": "image/png", "purpose": "any"} for n in (192, 512)]}))


@router.get("/app-icon/{size}.png")
async def app_icon(size: int):
    if size not in (180, 192, 512):
        raise HTTPException(404, "Not found")
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "logo_url": 1}) or {}
    url = s.get("logo_url") or ""
    if (url, size) not in _icon_cache:
        try:
            if url.startswith("/api/public-files/"):
                data, _ = await run_in_threadpool(get_object, url[len("/api/public-files/"):])
            else:
                async with httpx.AsyncClient(timeout=15) as c:
                    data = (await c.get(url)).content
            img = Image.open(io.BytesIO(data)).convert("RGBA")
            img.thumbnail((int(size * 0.86), int(size * 0.86)))
            canvas = Image.new("RGBA", (size, size), (255, 255, 255, 255))
            canvas.paste(img, ((size - img.width) // 2, (size - img.height) // 2), img)
            buf = io.BytesIO()
            canvas.convert("RGB").save(buf, "PNG")
            _icon_cache[(url, size)] = buf.getvalue()
        except Exception as exc:
            logger.warning("app icon failed: %s", exc)
            raise HTTPException(404, "Icon not available")
    return Response(content=_icon_cache[(url, size)], media_type="image/png", headers={"Cache-Control": "public, max-age=3600"})


@router.get("/rider-lookup/{code}")
async def rider_lookup(code: str, user=Depends(current_user)):
    t = await db.users.find_one(rider_query(code), {"_id": 0, "id": 1, "name": 1, "rider_code": 1, "club_id": 1, "club_status": 1})
    if not t:
        raise HTTPException(404, "No rider with this Rider ID")
    club = await db.clubs.find_one({"id": t.get("club_id")}, {"_id": 0, "name": 1}) if t.get("club_status") == "verified" else None
    return {"name": t["name"], "rider_code": t["rider_code"], "club": club["name"] if club else None, "approved_member": bool(club)}


# ---------- password reset (6-digit code by email) ----------
class ForgotIn(BaseModel):
    email: str = Field(max_length=200)
    captcha_id: str
    captcha_answer: str


class ResetIn(BaseModel):
    email: str = Field(max_length=200)
    code: str = Field(pattern=r"^\d{6}$")
    new_password: str = Field(min_length=8, max_length=100)


@router.post("/auth/forgot-password")
async def forgot_password(body: ForgotIn):
    await check_captcha(body.captcha_id, body.captcha_answer)
    email = body.email.strip().lower()
    u = await db.users.find_one({"email": email, "status": {"$ne": "disabled"}}, {"_id": 0, "id": 1, "name": 1})
    prev = await db.password_resets.find_one({"email": email}, P)
    if u and not (prev and prev["created_at"] > (now() - timedelta(seconds=60)).isoformat()):
        code = f"{secrets.randbelow(10 ** 6):06d}"
        await db.password_resets.update_one({"email": email}, {"$set": {
            "email": email, "code_hash": hash_pw(code), "attempts": 0, "created_at": now_iso(),
            "expires_at": (now() + timedelta(minutes=15)).isoformat()}}, upsert=True)
        html = (f'<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;color:#2b1a0e">'
                f'<h2 style="color:#c8521a;margin:0 0 12px">Reset your NERM password</h2><p>Hi {escape(u["name"])},</p>'
                f'<p>Use this code to set a new password. It works for 15 minutes.</p>'
                f'<p style="font-size:32px;letter-spacing:8px;font-weight:bold;margin:16px 0">{code}</p>'
                f'<p>If you did not ask for this, you can ignore this email; your password stays the same.</p>'
                f'<p style="font-size:12px;color:#888;margin-top:24px">Sent by {escape(EMAIL_FROM_NAME)}. Never share this code with anyone.</p></td></tr></table>')
        try:
            await send_email(to=[email], subject="Your NERM password reset code", html=html)
        except Exception as exc:
            logger.warning("reset email failed: %s", exc)
            await db.password_resets.delete_one({"email": email})
            raise HTTPException(503, "We couldn't send the email right now. Please try again in a few minutes.")
    return {"ok": True, "message": "If an account exists for this email, a 6-digit code is on its way."}


@router.post("/auth/reset-password")
async def reset_password(body: ResetIn):
    email = body.email.strip().lower()
    doc = await db.password_resets.find_one_and_update({"email": email, "attempts": {"$lt": 5}, "expires_at": {"$gte": now_iso()}},
                                                       {"$inc": {"attempts": 1}}, projection=P)
    if not doc:
        await db.password_resets.delete_one({"email": email, "attempts": {"$gte": 5}})
        raise HTTPException(400, "This code has expired or had too many wrong tries. Request a new one.")
    if not verify_pw(body.code, doc["code_hash"]):
        raise HTTPException(400, "That code is not correct")
    if not (await db.password_resets.delete_one({"email": email, "code_hash": doc["code_hash"]})).deleted_count:
        raise HTTPException(400, "This code was already used. Request a new one.")
    u = await db.users.find_one({"email": email}, {"_id": 0, "id": 1, "name": 1, "roles": 1})
    if not u:
        raise HTTPException(400, "This code has expired. Request a new one.")
    await db.users.update_one({"id": u["id"]}, {"$set": {"password_hash": hash_pw(body.new_password)}, "$inc": {"token_version": 1}})
    await audit(u, "auth.password_reset", "user", u["id"])
    return {"ok": True}


# ---------- home video (chunked upload + range serving) ----------
VIDEO_TYPES = {"mp4": "video/mp4", "webm": "video/webm", "mov": "video/quicktime"}
CHUNK_MAX = 6 * 1024 * 1024
VIDEO_MAX = 60 * 1024 * 1024
_video_cache: dict = {}


VIDEO_PURPOSES = ("home_video", "help_video")


@router.post("/admin/home-video/chunk")
async def video_chunk(upload_id: str = Form(..., max_length=64), index: int = Form(..., ge=0), total: int = Form(..., ge=1, le=12),
                      filename: str = Form(...), purpose: str = Form("home_video"), file: UploadFile = File(...), user=Depends(require("registration_admin"))):
    if purpose not in VIDEO_PURPOSES:
        raise HTTPException(400, "Unknown video type")
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in VIDEO_TYPES:
        raise HTTPException(400, "Only MP4, WEBM or MOV videos are allowed")
    data = await file.read()
    if len(data) > CHUNK_MAX or index >= total:
        raise HTTPException(413, "Video part is too large")
    await db.video_chunks.update_one({"upload_id": upload_id, "index": index},
                                     {"$set": {"data": Binary(data), "user_id": user["id"], "created_at": now_iso()}}, upsert=True)
    if index < total - 1:
        return {"received": index + 1, "total": total}
    parts = await db.video_chunks.find({"upload_id": upload_id, "user_id": user["id"]}, {"_id": 0, "index": 1, "data": 1}).sort("index", 1).to_list(total)
    if [p["index"] for p in parts] != list(range(total)):
        raise HTTPException(400, "Some video parts are missing, please upload again")
    blob = b"".join(bytes(p["data"]) for p in parts)
    await db.video_chunks.delete_many({"upload_id": upload_id})
    if len(blob) > VIDEO_MAX:
        raise HTTPException(413, "Video is too large (max 60 MB)")
    path = f"{APP_NAME}/public/{user['id']}/{new_id()}.{ext}"
    try:
        res = await run_in_threadpool(put_object, path, blob, VIDEO_TYPES[ext])
    except Exception:
        raise HTTPException(502, "Upload failed, please try again shortly")
    rec = {"id": new_id(), "owner_id": user["id"], "storage_path": res["path"], "purpose": purpose, "public": True,
           "original_filename": filename, "content_type": VIDEO_TYPES[ext], "size": len(blob), "is_deleted": False, "created_at": now_iso()}
    await db.files.insert_one(rec.copy())
    await audit(user, "home_video.uploaded", "file", rec["id"])
    return rec


@router.get("/home-video")
async def home_video(v: str | None = None, range_header: str | None = Header(None, alias="Range")):
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "home_video_path": 1}) or {}
    rec = await db.files.find_one({"storage_path": v or s.get("home_video_path"), "purpose": {"$in": list(VIDEO_PURPOSES)}, "is_deleted": False}, P)
    if not rec:
        raise HTTPException(404, "No video")
    if rec["storage_path"] not in _video_cache:
        try:
            data, _ = await run_in_threadpool(get_object, rec["storage_path"])
        except Exception:
            raise HTTPException(404, "Video not available")
        if len(_video_cache) >= 2:
            _video_cache.clear()
        _video_cache[rec["storage_path"]] = data
    data = _video_cache[rec["storage_path"]]
    size, ct = len(data), rec["content_type"]
    headers = {"Accept-Ranges": "bytes", "Cache-Control": "public, max-age=3600"}
    if range_header and range_header.startswith("bytes="):
        a, _, b = range_header[6:].split(",")[0].partition("-")
        start = int(a) if a else max(size - int(b or 0), 0)
        end = min(int(b), size - 1) if a and b else size - 1
        if start >= size:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
        return Response(content=data[start:end + 1], status_code=206, media_type=ct,
                        headers=headers | {"Content-Range": f"bytes {start}-{end}/{size}"})
    return Response(content=data, media_type=ct, headers=headers)


# ---------- email outbox ----------
@router.get("/admin/emails")
async def email_outbox(status: str | None = None, user=Depends(require("registration_admin", "finance_admin"))):
    logs = await db.email_log.find({"status": status} if status else {}, P).sort("created_at", -1).limit(300).to_list(300)
    names = {u["id"]: u for u in await db.users.find({"id": {"$in": list({x["user_id"] for x in logs})}}, {"_id": 0, "id": 1, "name": 1, "rider_code": 1}).to_list(300)}
    counts = {r["_id"]: r["n"] for r in await db.email_log.aggregate([{"$group": {"_id": "$status", "n": {"$sum": 1}}}]).to_list(10)}
    return {"counts": counts, "items": [{**x, "rider_name": names.get(x["user_id"], {}).get("name"), "rider_code": names.get(x["user_id"], {}).get("rider_code")} for x in logs]}


@router.post("/admin/emails/{lid}/resend")
async def email_resend(lid: str, user=Depends(require("registration_admin", "finance_admin"))):
    claim = await db.email_log.update_one({"id": lid, "status": "failed"}, {"$set": {"status": "queued"}})
    if not claim.modified_count:
        raise HTTPException(400, "Only failed emails can be resent")
    res = await deliver(lid)
    await audit(user, "email.resent", "email", lid)
    return res


# ---------- account deletion ----------
OPEN_REG = ["PENDING_VERIFICATION", "NEEDS_INFORMATION", "VERIFIED", "PAYMENT_PENDING", "CONFIRMED"]


async def anonymize(uid: str, actor: dict):
    u = await db.users.find_one({"id": uid}, P)
    if not u or u.get("status") == "deleted":
        raise HTTPException(404, "Account not found")
    if "super_admin" in (u.get("roles") or []):
        raise HTTPException(400, "A super admin account cannot be deleted")
    today = now().date().isoformat()
    past = [e["id"] for e in await db.events.find({"$or": [{"end_date": {"$gt": "", "$lt": today}}, {"status": {"$in": ["completed", "archived"]}}]},
                                                {"_id": 0, "id": 1}).to_list(500)]
    if await db.registrations.find_one({"rider_id": uid, "status": {"$in": OPEN_REG}, "event_id": {"$nin": past}}):
        raise HTTPException(400, "This rider has an active NERM registration. Cancel or transfer it before deleting the account.")
    await db.deleted_users.update_one({"id": uid}, {"$set": {
        "id": uid, "data": u, "deleted_at": now_iso(), "deleted_by": actor.get("id")}}, upsert=True)
    await db.users.replace_one({"id": uid}, {
        "id": uid, "rider_code": u["rider_code"], "name": "Deleted rider", "email": f"deleted-{uid}@deleted.invalid",
        "password_hash": hash_pw(secrets.token_urlsafe(24)), "token_version": u.get("token_version", 0) + 1, "roles": [],
        "club_scope": [], "state_scope": [], "club_status": "none", "status": "deleted", "created_at": u.get("created_at"), "deleted_at": now_iso()})
    await db.registrations.update_many({"rider_id": uid}, {"$set": {"rider_name": "Deleted rider"}})
    await db.sos.update_many({"user_id": uid}, {"$set": {"rider_name": "Deleted rider", "phone": None, "emergency_contacts": [], "blood_group": None}})
    await db.files.update_many({"owner_id": uid, "purpose": "profile_photo"}, {"$set": {"is_deleted": True}})
    await db.rides.update_many({}, {"$pull": {"participants": {"id": uid}}})
    await db.password_resets.delete_many({"email": u["email"]})
    await db.email_log.update_many({"user_id": uid}, {"$set": {"lines": [], "to": None, "anonymized": True}})
    await audit(actor, "user.deleted", "user", uid, reason="account deletion")


class DeleteIn(BaseModel):
    password: str


@router.post("/me/delete-account")
async def delete_my_account(body: DeleteIn, user=Depends(current_user)):
    full = await db.users.find_one({"id": user["id"]}, {"_id": 0, "password_hash": 1})
    if not verify_pw(body.password, full["password_hash"]):
        raise HTTPException(400, "Password is incorrect")
    await anonymize(user["id"], user)
    return {"ok": True}


@router.post("/admin/users/{uid}/delete")
async def admin_delete_user(uid: str, user=Depends(require("super_admin"))):
    await anonymize(uid, user)
    return {"ok": True}


@router.get("/admin/users-deleted")
async def deleted_users(user=Depends(require("super_admin"))):
    items = await db.deleted_users.find({}, {"_id": 0, "data.password_hash": 0}).sort("deleted_at", -1).limit(200).to_list(200)
    return {"items": [{**x["data"], "deleted_at": x["deleted_at"], "deleted_by": x.get("deleted_by")} for x in items]}


@router.post("/admin/users/{uid}/restore")
async def restore_user(uid: str, user=Depends(require("super_admin"))):
    arch = await db.deleted_users.find_one({"id": uid})
    if not arch:
        raise HTTPException(404, "Deleted account not found")
    d = arch["data"]
    if await db.users.find_one({"email": d["email"], "id": {"$ne": uid}}):
        raise HTTPException(400, "Another account already uses this email; restore is not possible")
    await db.users.replace_one({"id": uid}, {k: v for k, v in d.items() if k != "_id"})
    await db.deleted_users.delete_one({"id": uid})
    await db.registrations.update_many({"rider_id": uid}, {"$set": {"rider_name": d["name"]}})
    await db.sos.update_many({"user_id": uid}, {"$set": {"rider_name": d["name"]}})
    await audit(user, "user.restored", "user", uid)
    return {"ok": True}


@router.post("/admin/users/{uid}/purge")
async def purge_user(uid: str, user=Depends(require("super_admin"))):
    arch = await db.deleted_users.find_one({"id": uid})
    u = await db.users.find_one({"id": uid, "status": "deleted"})
    if not arch and not u:
        raise HTTPException(404, "Deleted account not found")
    await db.deleted_users.delete_one({"id": uid})
    if u:
        await db.users.delete_one({"id": uid})
    await audit(user, "user.purged", "user", uid, reason="permanent deletion")
    return {"ok": True}


# ---------- link-preview share page ----------
@router.get("/share")
async def share_page(request: Request):
    s = await db.settings.find_one({"id": "site"}, P) or {}
    host = request.headers.get("x-forwarded-host") or request.headers.get("host", "")
    title = escape(s.get("seo_title") or s.get("site_name") or "North East Riders Meet")
    desc = escape(s.get("seo_description") or s.get("tagline") or "")
    logo = s.get("logo_url") or ""
    img = escape(f"https://{host}{logo}" if logo.startswith("/") else logo)
    url = f"https://{escape(host)}/"
    html = (f'<!doctype html><html><head><meta charset="utf-8"><title>{title}</title>'
            f'<meta name="description" content="{desc}"><meta property="og:type" content="website">'
            f'<meta property="og:title" content="{title}"><meta property="og:description" content="{desc}">'
            f'<meta property="og:image" content="{img}"><meta property="og:url" content="{url}">'
            f'<meta name="twitter:card" content="summary_large_image"><meta http-equiv="refresh" content="0;url=/">'
            f'</head><body><a href="/">{title}</a></body></html>')
    return Response(content=html, media_type="text/html")
