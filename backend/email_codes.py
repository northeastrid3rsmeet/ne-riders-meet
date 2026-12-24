import logging
import secrets
from datetime import timedelta
from html import escape

from fastapi import HTTPException

from core import db, hash_pw, now, now_iso, verify_pw
from emailer import EMAIL_FROM_NAME, _is_test, send_email

logger = logging.getLogger(__name__)


async def send_code(kind: str, email: str, subject: str, intro: str):
    email = email.strip().lower()
    prev = await db.email_codes.find_one({"kind": kind, "email": email}, {"_id": 0, "created_at": 1})
    if prev and prev["created_at"] > (now() - timedelta(seconds=60)).isoformat():
        raise HTTPException(429, "A code was just sent. Please wait a minute before asking again.")
    code = f"{secrets.randbelow(10 ** 6):06d}"
    doc = {"kind": kind, "email": email, "code_hash": hash_pw(code), "attempts": 0, "created_at": now_iso(),
           "expires_at": (now() + timedelta(minutes=15)).isoformat()}
    if _is_test(email):
        doc["test_code"] = code
    await db.email_codes.replace_one({"kind": kind, "email": email}, doc, upsert=True)
    html = (f'<div style="font-family:Arial,sans-serif;color:#2b1a0e;padding:24px"><h2 style="color:#b3121b;margin:0 0 12px">{escape(subject)}</h2>'
            f'<p>{escape(intro)}</p><p style="font-size:32px;letter-spacing:8px;font-weight:bold;margin:16px 0">{code}</p>'
            f'<p>The code works for 15 minutes. Never share it.</p><p style="font-size:12px;color:#888">Sent by {escape(EMAIL_FROM_NAME)}.</p></div>')
    try:
        await send_email(to=[email], subject=subject, html=html)
    except Exception as exc:
        logger.warning("code email failed: %s", exc)
        await db.email_codes.delete_one({"kind": kind, "email": email})
        raise HTTPException(503, "We couldn't send the code right now. Please try again in a few minutes.")


async def check_code(kind: str, email: str, code: str):
    email = email.strip().lower()
    doc = await db.email_codes.find_one_and_update({"kind": kind, "email": email, "attempts": {"$lt": 5}, "expires_at": {"$gte": now_iso()}},
                                                   {"$inc": {"attempts": 1}}, projection={"_id": 0})
    if not doc or not verify_pw((code or "").strip(), doc["code_hash"]):
        raise HTTPException(400, "The email code is not correct or has expired")
    if not (await db.email_codes.delete_one({"kind": kind, "email": email, "code_hash": doc["code_hash"]})).deleted_count:
        raise HTTPException(400, "This code was already used")
