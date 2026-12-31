import json
import os
import re
import secrets
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path

import bcrypt
import jwt
import pycountry
from dotenv import load_dotenv
from fastapi import Depends, Header, HTTPException, Query
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ReturnDocument

load_dotenv(Path(__file__).parent / ".env")

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]
JWT_SECRET = os.environ["JWT_SECRET"]
SUPER_ADMIN_EMAILS = [e.strip().lower() for e in os.environ.get("SUPER_ADMIN_EMAILS", "").split(",") if e.strip()]

ROLES = ["super_admin", "registration_admin", "finance_admin", "state_spoc", "club_moderator", "coordinator", "gate_scanner", "auditor", "live_chat_support"]
ADMINS = ("registration_admin",)
NO_ID = {"_id": 0}


def now():
    return datetime.now(timezone.utc)


def now_iso():
    return now().isoformat()


def new_id():
    return str(uuid.uuid4())


async def notify_user(uid: str | None, text: str, *, kind: str = "info", link: str | None = None):
    if not uid:
        return
    doc = {"id": new_id(), "user_id": uid, "read": False, "created_at": now_iso(), "kind": kind, "text": text}
    if link:
        doc["link"] = link
    await db.notifications.insert_one(doc)


APPROVER_ROLES = ["super_admin", "registration_admin", "finance_admin"]


async def notify_approvers(text: str, *, kind: str = "request", link: str | None = None,
                           club_id: str | None = None, state_id: str | None = None,
                           exclude_uid: str | None = None) -> int:
    ors = [{"roles": {"$in": APPROVER_ROLES}}]
    if club_id:
        ors.append({"roles": "club_moderator", "club_scope": club_id})
    if state_id:
        ors.append({"roles": "state_spoc", "state_scope": state_id})
    query = {"$or": ors, "status": {"$ne": "disabled"}}
    if exclude_uid:
        query["id"] = {"$ne": exclude_uid}
    staff = await db.users.find(query, {"_id": 0, "id": 1}).to_list(1000)
    docs = []
    for s in staff:
        doc = {"id": new_id(), "user_id": s["id"], "read": False, "created_at": now_iso(), "kind": kind, "text": text}
        if link:
            doc["link"] = link
        docs.append(doc)
    if docs:
        await db.notifications.insert_many(docs)
    return len(docs)


def hash_pw(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def verify_pw(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except ValueError:
        return False


def make_token(user: dict) -> str:
    return jwt.encode({"sub": user["id"], "v": user.get("token_version", 0), "exp": now() + timedelta(days=7)},
                      JWT_SECRET, algorithm="HS256")


async def user_from_auth(authorization: str | None) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Not authenticated")
    try:
        payload = jwt.decode(authorization[7:], JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Session expired, please log in again")
    user = await db.users.find_one({"id": payload["sub"]}, NO_ID)
    if not user or user.get("status") in ("disabled", "deleted"):
        raise HTTPException(401, "Account not available")
    if payload.get("v", 0) != user.get("token_version", 0):
        raise HTTPException(401, "Session ended, please log in again")
    seen = (now() - timedelta(seconds=60)).isoformat()
    if (user.get("last_seen_at") or "") < seen:
        await db.users.update_one({"id": user["id"]}, {"$set": {"last_seen_at": now_iso()}})
    return user


async def current_user(authorization: str = Header(None)) -> dict:
    return await user_from_auth(authorization)


def has_role(user: dict, *roles: str) -> bool:
    r = set(user.get("roles") or [])
    return "super_admin" in r or bool(r.intersection(roles))


def mod_clubs(user: dict) -> list:
    return (user.get("club_scope") or []) if "club_moderator" in (user.get("roles") or []) else []


def spoc_states(user: dict) -> list:
    return (user.get("state_scope") or []) if "state_spoc" in (user.get("roles") or []) else []


def is_staff(user: dict) -> bool:
    return bool(user.get("roles"))


def require(*roles: str):
    async def dep(user: dict = Depends(current_user)) -> dict:
        if not has_role(user, *roles):
            raise HTTPException(403, "You do not have permission for this action")
        return user
    return dep


def public_user(u: dict) -> dict:
    return {k: v for k, v in u.items() if k not in ("password_hash", "_id", "token_version")}


def csv_safe(v):
    s = "" if v is None else str(v)
    return "'" + s if s.lstrip(" \t\r\n")[:1] in ("=", "+", "-", "@", "|", "%") or s[:1] in ("\t", "\r", "\n") else s


INACTIVE_UNSET = {"active_key": ""}


async def next_seq(name: str) -> int:
    doc = await db.counters.find_one_and_update({"id": name}, {"$inc": {"seq": 1}}, upsert=True,
                                                return_document=ReturnDocument.AFTER)
    return doc["seq"]


async def audit(actor: dict | None, action: str, entity_type: str, entity_id: str, before=None, after=None, reason=None):
    await db.audit_logs.insert_one({
        "id": new_id(), "actor_id": actor["id"] if actor else None,
        "actor_name": actor.get("name") if actor else "system", "action": action,
        "entity_type": entity_type, "entity_id": entity_id, "before": before, "after": after,
        "reason": reason, "occurred_at": now_iso(),
    })


def paging(page: int = Query(1, ge=1), size: int = Query(25, ge=1, le=200)):
    return {"skip": (page - 1) * size, "limit": size, "page": page, "size": size}


# ---------- rider IDs: NERM-<first 4 of DL, e.g. TR01>-<5 random> ----------
CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def rider_query(code: str) -> dict:
    c = (code or "").strip().upper()
    return {"$or": [{"rider_code": c}, {"legacy_codes": c}]}


async def rider_prefix(u: dict) -> str:
    cc = (u.get("country_code") or "").upper()
    if not cc and (u.get("country") or "India").strip().lower() not in ("india", ""):
        try:
            cc = pycountry.countries.lookup(u["country"].strip()).alpha_2
        except LookupError:
            cc = ""
    if cc and cc != "IN":
        return f"NERM-{cc}00"
    dl = re.sub(r"[^A-Za-z0-9]", "", u.get("dl_number") or "").upper()
    if re.fullmatch(r"[A-Z]{2}\d{2}", dl[:4]):
        return f"NERM-{dl[:4]}"
    st = await db.states.find_one({"id": u.get("state_id")}, {"_id": 0, "code": 1}) if u.get("state_id") else None
    region = st["code"] if st and st.get("code") not in (None, "", "OT") else "XX"
    return f"NERM-{region}00"


async def new_rider_code(u: dict, suffix: str | None = None) -> str:
    prefix = await rider_prefix(u)
    for _ in range(30):
        sfx = suffix or "".join(secrets.choice(CODE_CHARS) for _ in range(5))
        code = f"{prefix}-{sfx}"
        if not await db.users.find_one({"$or": [{"rider_code": code}, {"legacy_codes": code}], "id": {"$ne": u.get("id")}}, {"_id": 1}):
            return code
        suffix = None
    raise HTTPException(500, "Could not create a rider ID, please try again")


async def refresh_rider_code(u: dict) -> dict:
    old = u.get("rider_code") or ""
    if old.startswith(await rider_prefix(u) + "-"):
        return u
    parts = old.split("-")
    keep = parts[-1] if len(parts) in (3, 4) and len(parts[-1]) == 5 else None
    code = await new_rider_code(u, keep)
    await db.users.update_one({"id": u["id"]}, {"$set": {"rider_code": code}, **({"$addToSet": {"legacy_codes": old}} if old else {})})
    await db.registrations.update_many({"rider_id": u["id"]}, {"$set": {"rider_code": code}})
    await db.rides.update_many({"participants.id": u["id"]}, {"$set": {"participants.$.rider_code": code}})
    return {**u, "rider_code": code}



IDENTITY_BRAND_FIELDS = {"name": 120, "role": 120, "description": 600, "logo": 500}


def normalize_identity_brands(raw) -> str:
    """Validate the home-page Core Identity brand cards and return compact JSON."""
    if isinstance(raw, str):
        if not raw.strip():
            return "[]"
        try:
            raw = json.loads(raw)
        except ValueError:
            raise ValueError("Brand cards must be a JSON list")
    if not isinstance(raw, list):
        raise ValueError("Brand cards must be a JSON list")
    if len(raw) > 12:
        raise ValueError("At most 12 brand cards are allowed")
    out = []
    for i, item in enumerate(raw, 1):
        if not isinstance(item, dict):
            raise ValueError(f"Brand card {i} must be an object")
        card = {}
        for key, limit in IDENTITY_BRAND_FIELDS.items():
            val = item.get(key, "")
            if val is None:
                val = ""
            if not isinstance(val, str):
                raise ValueError(f"Brand card {i} field '{key}' must be text")
            val = val.strip()
            if len(val) > limit:
                raise ValueError(f"Brand card {i} field '{key}' is too long (max {limit})")
            card[key] = val
        if not card["name"]:
            raise ValueError(f"Brand card {i} needs a name")
        out.append(card)
    return json.dumps(out, ensure_ascii=False)
