import asyncio
import logging
import os
import smtplib
from email.message import EmailMessage

from fastapi import HTTPException

from core import db
from email_guard import _assert_safe_email
from gmail_sender import gmail_configured, send_gmail

logger = logging.getLogger(__name__)
EMAIL_FROM_NAME = "North East Riders Meet"
TEST_DOMAINS = ("example.com", "example.org", "example.net")


def _is_test(addr: str) -> bool:
    d = addr.lower().rsplit("@", 1)[-1]
    return d in TEST_DOMAINS or any(d.endswith("." + t) for t in TEST_DOMAINS) or d.endswith((".invalid", ".test"))


def smtp_configured() -> bool:
    return bool(os.environ.get("GMAIL_APP_PASSWORD") and os.environ.get("GMAIL_SMTP_USER"))


def _smtp_send(to: list[str], subject: str, html: str, from_name: str, reply_to: str | None) -> str:
    user = os.environ["GMAIL_SMTP_USER"]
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
        s.login(user, os.environ["GMAIL_APP_PASSWORD"].replace(" ", ""))
        s.send_message(msg)
    return "smtp:"


async def send_email(*, to: list[str], subject: str, html: str, idempotency_key: str | None = None) -> str | None:
    _assert_safe_email(subject, html)
    to = [a for a in to if not _is_test(a)]
    if not to:
        return None
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "email_from_name": 1, "email_reply_to": 1, "email_order": 1}) or {}
    from_name = (s.get("email_from_name") or EMAIL_FROM_NAME).strip()[:60]
    reply_to = (s.get("email_reply_to") or "").strip() or None
    methods = [("gmail", gmail_configured()), ("smtp", smtp_configured())]
    if s.get("email_order") == "smtp_first":
        methods.reverse()
    errors = []
    for name, ok in methods:
        if not ok:
            continue
        try:
            if name == "gmail":
                return await send_gmail(to, subject, html, from_name, reply_to)
            return await asyncio.to_thread(_smtp_send, to, subject, html, from_name, reply_to)
        except Exception as exc:
            logger.error("%s send failed: %s", name, exc)
            errors.append(f"{name}: {str(exc)[:120]}")
    if not errors:
        raise HTTPException(503, "No NERM Gmail sending method is set up")
    raise HTTPException(502, "Email could not be sent from the NERM Gmail (" + "; ".join(errors) + ")")
