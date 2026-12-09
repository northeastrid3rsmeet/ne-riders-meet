import asyncio
import logging
from html import escape

from pymongo.errors import DuplicateKeyError

from core import db, new_id, now_iso
from emailer import EMAIL_FROM_NAME, send_email

logger = logging.getLogger(__name__)
_bg: set = set()
P = {"_id": 0}


def _html(name: str, heading: str, lines: list[str]) -> str:
    body = "".join(f"<p>{escape(x)}</p>" for x in lines)
    return (f'<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;color:#2b1a0e">'
            f'<h2 style="color:#c8521a;margin:0 0 12px">{escape(heading)}</h2><p>Hi {escape(name)},</p>{body}'
            f'<p>Open the NERM app and go to My NERM to see your booking and pass.</p>'
            f'<p style="font-size:12px;color:#888;margin-top:24px">Sent by {escape(EMAIL_FROM_NAME)}. We never ask for your password by email.</p></td></tr></table>')


async def deliver(log_id: str) -> dict:
    log = await db.email_log.find_one({"id": log_id}, P)
    u = await db.users.find_one({"id": log["user_id"], "status": {"$nin": ["disabled", "deleted"]}}, {"_id": 0, "name": 1, "email": 1})
    upd = {"updated_at": now_iso(), "attempts": log.get("attempts", 0) + 1}
    if not u:
        upd |= {"status": "failed", "error": "Rider account no longer active"}
    else:
        upd["to"] = u["email"]
        try:
            res = await send_email(to=[u["email"]], subject=log["subject"], html=_html(u["name"], log["heading"], log["lines"]))
            upd |= {"status": "sent" if res is not None else "skipped_test_address", "error": None, "sent_at": now_iso(),
                    "via": "gmail" if (res or "").startswith("gmail:") else ("backup" if res else None)}
        except Exception as exc:
            logger.warning("%s email failed: %s", log["kind"], exc)
            upd |= {"status": "failed", "error": str(getattr(exc, "detail", "") or exc)[:200]}
    await db.email_log.update_one({"id": log_id}, {"$set": upd})
    return {**log, **upd}


async def queue(kind: str, ref: str, user_id: str, subject: str, heading: str, lines: list[str]) -> None:
    log = {"id": new_id(), "kind": kind, "ref": ref, "user_id": user_id, "subject": subject, "heading": heading, "lines": lines,
           "status": "queued", "attempts": 0, "created_at": now_iso()}
    try:
        await db.email_log.insert_one(log.copy())
    except DuplicateKeyError:
        return
    task = asyncio.create_task(deliver(log["id"]))
    _bg.add(task)
    task.add_done_callback(_bg.discard)


async def resume_queued() -> None:
    for log in await db.email_log.find({"status": "queued"}, {"_id": 0, "id": 1}).to_list(500):
        await deliver(log["id"])


async def registration_verified(r: dict):
    try:
        await _registration_verified(r)
    except Exception as exc:
        logger.error("could not queue registration email: %s", exc)


async def payment_verified(booking_id: str):
    try:
        await _payment_verified(booking_id)
    except Exception as exc:
        logger.error("could not queue payment email: %s", exc)


async def _registration_verified(r: dict):
    b = await db.bookings.find_one({"id": r["booking_id"]}, P) or {}
    ev = await db.events.find_one({"id": r["event_id"]}, {"_id": 0, "title": 1}) or {}
    title = ev.get("title", "NERM")
    if b.get("status") == "confirmed" or r.get("status") == "CONFIRMED":
        await queue("registration_confirmed", r["id"], r["rider_id"], "Your NERM registration is confirmed", "Registration confirmed",
                    [f"Your registration {r['code']} for {title} is confirmed.", "Your rally pass with QR code is ready in the app. Show it at the gate."])
        return
    pay = b.get("status") == "payment_pending" and float(b.get("amount") or 0) > 0
    lines = [f"Your registration {r['code']} for {title} has been verified."]
    if pay and b.get("created_by") == r["rider_id"]:
        lines.append(f"Next step: pay for booking {b['ref']} and upload the payment proof in the app.")
    elif pay:
        owner = await db.users.find_one({"id": b.get("created_by")}, {"_id": 0, "name": 1}) or {}
        lines.append(f"{owner.get('name', 'The person who made your booking')} will complete the payment for booking {b['ref']}. Your pass is issued once it is verified.")
    else:
        lines.append("We'll let you know as soon as your booking is confirmed.")
    await queue("registration_verified", r["id"], r["rider_id"], "Your NERM registration is verified", "Registration verified", lines)
    if pay:
        await queue("pay_now", b["id"], b["created_by"], f"Please pay for NERM booking {b['ref']}", "Your booking is ready for payment",
                    [f"All riders in booking {b['ref']} for {title} are verified.", "Please pay and upload the payment proof in the app before the payment window closes."])


async def _payment_verified(booking_id: str):
    b = await db.bookings.find_one({"id": booking_id}, {"_id": 0, "ref": 1, "created_by": 1, "event_id": 1})
    ev = await db.events.find_one({"id": b["event_id"]}, {"_id": 0, "title": 1}) or {}
    regs = await db.registrations.find({"booking_id": booking_id, "status": "CONFIRMED"}, {"_id": 0, "rider_id": 1, "code": 1, "rider_name": 1}).to_list(500)
    codes = ", ".join(f"{x['rider_name']} ({x['code']})" for x in regs)
    lines = [f"The payment for booking {b['ref']} ({ev.get('title', 'NERM')}) has been verified.",
             f"Confirmed riders: {codes}." if codes else "Your booking is confirmed.",
             "Your rally pass with QR code is now ready in the app. Show it at the gate."]
    for uid in dict.fromkeys([b["created_by"]] + [x["rider_id"] for x in regs]):
        await queue("payment_verified", booking_id, uid, "Payment verified – your NERM pass is ready", "Payment verified", lines)
