import asyncio
import logging
from html import escape

from core import db, new_id, now_iso
from emailer import EMAIL_FROM_NAME, send_email

logger = logging.getLogger(__name__)
_bg: set = set()


def _html(name: str, heading: str, lines: list[str]) -> str:
    body = "".join(f"<p>{escape(x)}</p>" for x in lines)
    return (f'<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;color:#2b1a0e">'
            f'<h2 style="color:#c8521a;margin:0 0 12px">{escape(heading)}</h2><p>Hi {escape(name)},</p>{body}'
            f'<p>Open the NERM app and go to My NERM to see your booking and pass.</p>'
            f'<p style="font-size:12px;color:#888;margin-top:24px">Sent by {escape(EMAIL_FROM_NAME)}. We never ask for your password by email.</p></td></tr></table>')


async def _send(kind: str, ref: str, user_ids: list[str], subject: str, heading: str, lines: list[str]):
    users = await db.users.find({"id": {"$in": list(dict.fromkeys(user_ids))}, "status": {"$nin": ["disabled", "deleted"]}},
                                {"_id": 0, "id": 1, "name": 1, "email": 1}).to_list(50)
    for u in users:
        log = {"id": new_id(), "kind": kind, "ref": ref, "user_id": u["id"], "subject": subject, "created_at": now_iso()}
        try:
            res = await send_email(to=[u["email"]], subject=subject, html=_html(u["name"], heading, lines))
            log["status"] = "sent" if res is not None else "skipped_test_address"
        except Exception as exc:
            logger.warning("%s email failed: %s", kind, exc)
            log["status"] = "failed"
        await db.email_log.insert_one(log)


def notify(kind: str, ref: str, user_ids: list[str], subject: str, heading: str, lines: list[str]) -> None:
    task = asyncio.create_task(_send(kind, ref, user_ids, subject, heading, lines))
    _bg.add(task)
    task.add_done_callback(_bg.discard)


async def registration_verified(r: dict):
    b = await db.bookings.find_one({"id": r["booking_id"]}, {"_id": 0, "status": 1, "amount": 1, "ref": 1, "created_by": 1})
    ev = await db.events.find_one({"id": r["event_id"]}, {"_id": 0, "title": 1}) or {}
    pay = b and b.get("status") == "payment_pending" and float(b.get("amount") or 0) > 0
    lines = [f"Your registration {r['code']} for {ev.get('title', 'NERM')} has been verified by your club."]
    lines.append(f"Next step: pay for booking {b['ref']} and upload the payment proof in the app." if pay
                 else "We'll let you know as soon as your booking is confirmed.")
    notify("registration_verified", r["id"], [r["rider_id"]], "Your NERM registration is verified", "Registration verified", lines)


async def payment_verified(booking_id: str):
    b = await db.bookings.find_one({"id": booking_id}, {"_id": 0, "ref": 1, "created_by": 1, "event_id": 1})
    ev = await db.events.find_one({"id": b["event_id"]}, {"_id": 0, "title": 1}) or {}
    regs = await db.registrations.find({"booking_id": booking_id, "status": "CONFIRMED"}, {"_id": 0, "rider_id": 1, "code": 1, "rider_name": 1}).to_list(100)
    codes = ", ".join(f"{x['rider_name']} ({x['code']})" for x in regs)
    lines = [f"The payment for booking {b['ref']} ({ev.get('title', 'NERM')}) has been verified.",
             f"Confirmed riders: {codes}." if codes else "Your booking is confirmed.",
             "Your rally pass with QR code is now ready in the app. Show it at the gate."]
    notify("payment_verified", booking_id, [b["created_by"]] + [x["rider_id"] for x in regs],
           "Payment verified – your NERM pass is ready", "Payment verified", lines)
