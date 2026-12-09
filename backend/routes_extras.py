import asyncio
import io
import json
import logging
from datetime import timedelta
from html import escape

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from PIL import Image
from pydantic import BaseModel, Field

from core import audit, current_user, db, has_role, new_id, now, now_iso, require
from emailer import EMAIL_FROM_NAME, send_email

router = APIRouter(prefix="/api")
logger = logging.getLogger(__name__)
P = {"_id": 0}

# ---------- zone detection ----------
CENTROIDS = {"Assam": (26.2, 92.9), "Arunachal Pradesh": (28.2, 94.7), "Manipur": (24.7, 93.9), "Meghalaya": (25.5, 91.4),
             "Mizoram": (23.2, 92.9), "Nagaland": (26.1, 94.5), "Sikkim": (27.5, 88.5), "Tripura": (23.8, 91.6)}


class GeoIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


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
async def detect_zone(body: GeoIn):
    name = await reverse_state(body.lat, body.lon)
    if name is None and 21.5 <= body.lat <= 29.6 and 88.0 <= body.lon <= 97.5:
        name = min(CENTROIDS, key=lambda s: (CENTROIDS[s][0] - body.lat) ** 2 + (CENTROIDS[s][1] - body.lon) ** 2)
    st = await db.states.find_one({"name": name}, P) if name in CENTROIDS else None
    out = {"lat": round(body.lat, 2), "lon": round(body.lon, 2), "place_state": name, "in_north_east": bool(st)}
    if st:
        club_ids = [c["id"] for c in await db.clubs.find({"state_id": st["id"], "status": "active"}, {"_id": 0, "id": 1}).to_list(500)]
        since = (now() - timedelta(minutes=3)).isoformat()
        out |= {"state_id": st["id"], "zone": st["name"], "clubs": len(club_ids),
                "members": await db.users.count_documents({"club_id": {"$in": club_ids}, "club_status": "verified"}),
                "online": await db.users.count_documents({"club_id": {"$in": club_ids}, "last_seen_at": {"$gte": since}})}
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


def can_manage_club(user: dict, club_id: str) -> bool:
    return has_role(user, "registration_admin") or ("club_moderator" in (user.get("roles") or []) and club_id in (user.get("club_scope") or []))


def ride_view(r: dict, user: dict) -> dict:
    ids = [p["id"] for p in r.get("participants", [])]
    member = user.get("club_id") == r["club_id"] and user.get("club_status") == "verified"
    manage = can_manage_club(user, r["club_id"])
    full = bool(r.get("max_riders")) and len(ids) >= r["max_riders"]
    return {**{k: v for k, v in r.items() if k != "participants"}, "joined_count": len(ids), "joined": user["id"] in ids,
            "can_join": member and r["status"] == "scheduled" and not full, "can_manage": manage, "is_full": full,
            "participants": r.get("participants", []) if (member or manage) else []}


@router.get("/rides")
async def list_rides(user=Depends(current_user)):
    m = {"ride_date": {"$gte": (now() - timedelta(days=30)).date().isoformat()}}
    rides = await db.rides.find(m, P).sort("ride_date", 1).to_list(300)
    return [ride_view(r, user) for r in rides]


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


@router.post("/rides/{rid}/cancel")
async def cancel_ride(rid: str, user=Depends(current_user)):
    r = await db.rides.find_one({"id": rid}, P)
    if not r or not can_manage_club(user, r["club_id"]):
        raise HTTPException(404, "Ride not found")
    await db.rides.update_one({"id": rid}, {"$set": {"status": "cancelled"}})
    if r.get("participants"):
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


async def email_sos(s: dict, emails: list[str], app_url: str):
    loc = f"{s['lat']:.5f}, {s['lon']:.5f}" if s.get("lat") is not None else "Location not shared"
    rows = "".join(f'<tr><td style="padding:4px 12px 4px 0;color:#6b4f3a">{escape(k)}</td><td style="padding:4px 0"><b>{escape(str(v))}</b></td></tr>'
                   for k, v in [("Rider", f"{s['rider_name']} ({s['rider_code']})"), ("Phone", s.get("phone") or "—"), ("Club", s.get("club_name") or "Independent"),
                                ("Location (lat, lon)", loc), ("Message", s.get("message") or "—"), ("Time", s["created_at"][:16].replace("T", " ") + " UTC")])
    html = (f'<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;color:#2b1a0e">'
            f'<h2 style="color:#b91c1c;margin:0 0 12px">SOS emergency alert</h2><p>A rider has pressed SOS in the {escape(EMAIL_FROM_NAME)} app.</p>'
            f'<table role="presentation">{rows}</table>'
            f'<p style="margin-top:16px"><a href="{escape(app_url)}" style="background:#b91c1c;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Open SOS Monitor</a></p>'
            f'<p style="font-size:12px;color:#888;margin-top:24px">Sent by {escape(EMAIL_FROM_NAME)}. We never ask for your password by email.</p></td></tr></table>')
    try:
        await send_email(to=emails, subject=f"SOS: {s['rider_name']} needs help", html=html, idempotency_key=f"sos-{s['id']}")
        await db.sos.update_one({"id": s["id"]}, {"$set": {"email_status": "sent"}})
    except Exception as exc:
        logger.warning("SOS email failed: %s", exc)
        await db.sos.update_one({"id": s["id"]}, {"$set": {"email_status": "failed"}})


@router.post("/sos")
async def raise_sos(body: SosIn, request: Request, user=Depends(current_user)):
    recent = await db.sos.find_one({"user_id": user["id"], "status": "open", "created_at": {"$gte": (now() - timedelta(minutes=2)).isoformat()}}, P)
    if recent:
        return {**recent, "duplicate": True}
    club = await db.clubs.find_one({"id": user.get("club_id")}, P) if user.get("club_status") == "verified" else None
    s = {"id": new_id(), "user_id": user["id"], "rider_name": user["name"], "rider_code": user["rider_code"], "phone": user.get("phone"),
         "blood_group": user.get("blood_group"), "emergency_contacts": user.get("emergency_contacts") or [],
         "club_id": club["id"] if club else None, "club_name": club["name"] if club else None,
         "lat": body.lat, "lon": body.lon, "message": body.message, "status": "open", "email_status": "pending", "created_at": now_iso()}
    await db.sos.insert_one(s.copy())
    staff, emails = await sos_recipients(s["club_id"])
    text = f"SOS from {user['name']} ({user['rider_code']}){' – ' + club['name'] if club else ''}. Open SOS Monitor."
    notes = [{"id": new_id(), "user_id": u["id"], "read": False, "created_at": now_iso(), "text": text, "kind": "sos", "link": "/sos-monitor"}
             for u in staff if u["id"] != user["id"]]
    if notes:
        await db.notifications.insert_many(notes)
    if emails:
        asyncio.create_task(email_sos(s, emails, f"https://{request.headers.get('host', '')}/sos-monitor"))
    await audit(user, "sos.raised", "sos", s["id"])
    return {**s, "notified": len(staff), "emailed": len(emails)}


def sos_scope(user: dict) -> dict:
    if has_role(user, "registration_admin"):
        return {}
    if "club_moderator" in (user.get("roles") or []) and user.get("club_scope"):
        return {"club_id": {"$in": user["club_scope"]}}
    raise HTTPException(403, "Only the Web Master team and club moderators can view SOS alerts")


@router.get("/sos")
async def list_sos(status: str | None = None, user=Depends(current_user)):
    m = sos_scope(user) | ({"status": status} if status else {})
    return await db.sos.find(m, P).sort("created_at", -1).limit(200).to_list(200)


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
    res = await db.sos.update_one(m, {"$set": {"status": st, f"{st}_by": user["name"], f"{st}_at": now_iso()}})
    if not res.matched_count:
        raise HTTPException(404, "SOS not found")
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
    t = await db.users.find_one({"rider_code": code.strip().upper()}, {"_id": 0, "id": 1, "name": 1, "rider_code": 1, "club_id": 1, "club_status": 1})
    if not t:
        raise HTTPException(404, "No rider with this Rider ID")
    club = await db.clubs.find_one({"id": t.get("club_id")}, {"_id": 0, "name": 1}) if t.get("club_status") == "verified" else None
    return {"name": t["name"], "rider_code": t["rider_code"], "club": club["name"] if club else None, "approved_member": bool(club)}
