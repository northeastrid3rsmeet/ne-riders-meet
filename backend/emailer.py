import logging
import os

import httpx
from fastapi import HTTPException

from core import db
from email_guard import _assert_safe_email
from gmail_sender import gmail_configured, send_gmail

logger = logging.getLogger(__name__)
EMAIL_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
EMAIL_FROM_NAME = "North East Riders Meet"
BILLING_CODES = ("insufficient_credits", "integration_disabled", "daily_limit_reached")
TEST_DOMAINS = ("example.com", "example.org", "example.net")


def _is_test(addr: str) -> bool:
    d = addr.lower().rsplit("@", 1)[-1]
    return d in TEST_DOMAINS or any(d.endswith("." + t) for t in TEST_DOMAINS) or d.endswith((".invalid", ".test"))


async def send_email(*, to: list[str], subject: str, html: str, idempotency_key: str | None = None) -> str:
    _assert_safe_email(subject, html)
    to = [a for a in to if not _is_test(a)]
    if not to:
        return None
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "email_from_name": 1, "email_reply_to": 1}) or {}
    from_name = (s.get("email_from_name") or EMAIL_FROM_NAME).strip()[:60]
    reply_to = (s.get("email_reply_to") or "").strip() or None
    if gmail_configured():
        try:
            return await send_gmail(to, subject, html, from_name, reply_to)
        except Exception as exc:
            logger.error("Gmail send failed, using backup sender: %s", exc)
    key = os.environ.get("EMERGENT_EMAIL_KEY")
    if not key:
        raise HTTPException(503, "Email is not configured yet")
    payload = {"to": to, "subject": subject, "html": html, "from_name": from_name}
    if reply_to:
        payload["contact_email"] = reply_to
    if idempotency_key:
        payload["idempotency_key"] = idempotency_key
    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.post(f"{EMAIL_BASE.rstrip('/')}/api/v1/email/send",
                                 headers={"X-Email-Key": key}, json=payload)
    if resp.status_code == 202:
        return resp.json().get("id", "")
    try:
        err = resp.json()
    except ValueError:
        err = {}
    if err.get("code") in BILLING_CODES:
        logger.warning("Email paused: %s: %s", err.get("code"), err.get("message", ""))
        raise HTTPException(503, "Email is temporarily unavailable")
    if resp.status_code == 422:
        logger.warning("Email rejected: %s", err.get("error") or resp.text[:200])
        raise HTTPException(422, "This email could not be sent")
    if resp.status_code == 429:
        raise HTTPException(429, "Too many emails, try again in a few minutes")
    logger.error("Email send failed: %s %s", resp.status_code, resp.text[:200])
    raise HTTPException(502, "Failed to send email")
