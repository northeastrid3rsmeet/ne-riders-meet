import asyncio
import base64
import hashlib
import logging
import os
import smtplib
from email.message import EmailMessage

from Crypto.Cipher import AES
from fastapi import HTTPException

from core import db
from email_guard import _assert_safe_email

logger = logging.getLogger(__name__)
EMAIL_FROM_NAME = "North East Riders Meet"
TEST_DOMAINS = ("example.com", "example.org", "example.net")


def _is_test(addr: str) -> bool:
    d = addr.lower().rsplit("@", 1)[-1]
    return d in TEST_DOMAINS or any(d.endswith("." + t) for t in TEST_DOMAINS) or d.endswith((".invalid", ".test"))


def _key() -> bytes | None:
    secret = os.environ.get("JWT_SECRET") or ""
    if not secret:
        return None
    return hashlib.sha256(secret.encode()).digest()


def encrypt_secret(value: str) -> str:
    key = _key()
    if not key:
        raise HTTPException(500, "Server secret is not set")
    nonce = os.urandom(12)
    ct, tag = AES.new(key, AES.MODE_GCM, nonce=nonce).encrypt_and_digest(value.encode())
    return base64.urlsafe_b64encode(nonce + tag + ct).decode()


def decrypt_secret(token: str) -> str:
    key = _key()
    if not key:
        return ""
    raw = base64.urlsafe_b64decode(token.encode())
    nonce, tag, ct = raw[:12], raw[12:28], raw[28:]
    return AES.new(key, AES.MODE_GCM, nonce=nonce).decrypt_and_verify(ct, tag).decode()


async def smtp_config() -> tuple[str, str] | None:
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "smtp_user": 1, "smtp_app_password_enc": 1}) or {}
    user = (s.get("smtp_user") or "").strip()
    pw = ""
    if s.get("smtp_app_password_enc"):
        try:
            pw = decrypt_secret(s["smtp_app_password_enc"]).replace(" ", "")
        except Exception:
            logger.warning("stored Gmail app password could not be decrypted")
    if user and pw:
        return user, pw
    env_user = (os.environ.get("GMAIL_SMTP_USER") or "").strip()
    env_pw = (os.environ.get("GMAIL_APP_PASSWORD") or "").replace(" ", "")
    if env_user and env_pw:
        return env_user, env_pw
    return None


async def smtp_user() -> str | None:
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "smtp_user": 1}) or {}
    return (s.get("smtp_user") or os.environ.get("GMAIL_SMTP_USER") or "").strip() or None


def _smtp_send(user: str, password: str, to: list[str], subject: str, html: str, from_name: str, reply_to: str | None) -> str:
    msg = EmailMessage()
    msg["From"] = f'"{from_name.replace(chr(34), "")}" <{user}>'
    msg["Subject"] = subject
    msg["To"] = to[0] if len(to) == 1 else user
    if len(to) > 1:
        msg["Bcc"] = ", ".join(to)
    if reply_to:
        msg["Reply-To"] = reply_to
    msg.set_content("This message needs an email app that shows HTML.")
    msg.add_alternative(html, subtype="html")
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=30) as s:
        s.login(user, password)
        s.send_message(msg)
    return "smtp:"


async def send_email(*, to: list[str], subject: str, html: str, idempotency_key: str | None = None) -> str | None:
    _assert_safe_email(subject, html)
    to = [a for a in to if not _is_test(a)]
    if not to:
        return None
    cfg = await smtp_config()
    if not cfg:
        raise HTTPException(503, "No Gmail app password is set up. Add it in Admin › Email outbox.")
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "email_from_name": 1, "email_reply_to": 1}) or {}
    from_name = (s.get("email_from_name") or EMAIL_FROM_NAME).strip()[:60]
    reply_to = (s.get("email_reply_to") or "").strip() or None
    user, password = cfg
    try:
        return await asyncio.to_thread(_smtp_send, user, password, to, subject, html, from_name, reply_to)
    except Exception as exc:
        logger.error("smtp send failed: %s", exc)
        raise HTTPException(502, "Email could not be sent from the NERM Gmail (" + f"smtp: {str(exc)[:120]}" + ")")
