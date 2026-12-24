import os
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path

import bcrypt
import jwt
from dotenv import load_dotenv
from fastapi import Depends, Header, HTTPException, Query
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ReturnDocument

load_dotenv(Path(__file__).parent / ".env")

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]
JWT_SECRET = os.environ["JWT_SECRET"]
SUPER_ADMIN_EMAILS = [e.strip().lower() for e in os.environ.get("SUPER_ADMIN_EMAILS", "").split(",") if e.strip()]

ROLES = ["super_admin", "registration_admin", "finance_admin", "state_spoc", "club_moderator", "coordinator", "gate_scanner", "auditor"]
ADMINS = ("registration_admin",)
NO_ID = {"_id": 0}


def now():
    return datetime.now(timezone.utc)


def now_iso():
    return now().isoformat()


def new_id():
    return str(uuid.uuid4())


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
