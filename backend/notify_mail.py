import asyncio
import logging
import re
from html import escape

from pymongo.errors import DuplicateKeyError

from core import db, new_id, now_iso
from emailer import EMAIL_FROM_NAME, send_email

logger = logging.getLogger(__name__)
_bg: set = set()
P = {"_id": 0}
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
DEFAULT_SITE_URL = "https://nerm.app"

DEFAULTS = {
    "email_tpl_brand": "NORTH EAST RIDERS MEET",
    "email_tpl_tagline": "Ride. Connect. Belong.",
    "email_tpl_badge": "NERM 2027 · Gangtok, Sikkim",
    "email_tpl_accent": "#b5532f",
    "email_tpl_subject": "Your NERM registration is confirmed",
    "email_tpl_payment_subject": "Payment verified – your NERM pass is ready",
    "email_tpl_greeting": "Hi {name},",
    "email_tpl_intro": "Open the NERM app and go to My NERM to see your booking and pass.",
    "email_tpl_cta_label": "Open My NERM",
    "email_tpl_cta_url": "{site_url}/profile",
    "email_tpl_footer": "Sent by {from_name}. We never ask for your password by email.",
}


def _fill(tpl: str, **kw) -> str:
    out = tpl
    for k, v in kw.items():
        out = out.replace("{" + k + "}", str(v))
    return out


async def email_templates() -> dict:
    s = await db.settings.find_one({"id": "site"}, P) or {}
    return {k: (str(s.get(k) or "").strip() or d) for k, d in DEFAULTS.items()}


def _tint(hex_color: str, amount: float) -> str:
    try:
        r, g, b = (int(hex_color[i:i + 2], 16) for i in (1, 3, 5))
    except (ValueError, IndexError):
        r, g, b = (181, 83, 47)
    mix = lambda c: round(c + (255 - c) * amount)
    return f"#{mix(r):02x}{mix(g):02x}{mix(b):02x}"


def _safe_url(raw: str, fallback: str) -> str:
    url = (raw or "").strip()
    return url if url.startswith(("https://", "http://")) else fallback


def render_email(name: str, heading: str, lines: list[str], tpl: dict, site_url: str = DEFAULT_SITE_URL) -> str:
    site_url = (site_url or DEFAULT_SITE_URL).rstrip("/")
    accent = tpl.get("email_tpl_accent", DEFAULTS["email_tpl_accent"]).strip()
    if not HEX.match(accent):
        accent = DEFAULTS["email_tpl_accent"]
    soft = _tint(accent, 0.88)
    brand = escape(tpl.get("email_tpl_brand") or DEFAULTS["email_tpl_brand"])
    tagline = escape(tpl.get("email_tpl_tagline") or DEFAULTS["email_tpl_tagline"])
    badge = escape(tpl.get("email_tpl_badge") or DEFAULTS["email_tpl_badge"])
    greeting = escape(_fill(tpl["email_tpl_greeting"], name=name, heading=heading))
    note = escape(tpl["email_tpl_intro"])
    footer = escape(_fill(tpl["email_tpl_footer"], from_name=EMAIL_FROM_NAME))
    cta_label = escape(tpl.get("email_tpl_cta_label") or DEFAULTS["email_tpl_cta_label"])
    cta_url = escape(_safe_url(_fill(tpl.get("email_tpl_cta_url") or DEFAULTS["email_tpl_cta_url"], site_url=site_url), f"{site_url}/profile"))
    body = "".join(
        f'<p style="margin:0 0 10px;font-size:15px;line-height:1.65;color:#4a3728">{escape(x)}</p>' for x in lines)
    stripes = "".join(
        f'<td width="25%" height="5" style="height:5px;line-height:5px;font-size:0;background:{c}">&nbsp;</td>'
        for c in ("#b5532f", "#e0a526", "#3b6e44", "#3a2312"))
    return (
        '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<title>{escape(heading)}</title></head>'
        '<body style="margin:0;padding:0;background:#f4ece1">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4ece1">'
        '<tr><td align="center" style="padding:28px 12px">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #eadfce;border-radius:16px;overflow:hidden">'
        f'<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>{stripes}</tr></table></td></tr>'
        f'<tr><td style="background:#3a2312;padding:26px 32px;text-align:center">'
        f'<p style="margin:0;font-family:Georgia,\'Times New Roman\',serif;font-size:19px;font-weight:700;letter-spacing:3px;color:#fff8ee">{brand}</p>'
        f'<p style="margin:6px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#e0a526">{tagline}</p>'
        '</td></tr>'
        '<tr><td style="padding:32px">'
        f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px"><tr><td width="52" height="52" align="center" valign="middle" style="width:52px;height:52px;background:{soft};border-radius:26px">'
        f'<div style="width:36px;height:36px;line-height:36px;background:{accent};border-radius:18px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:700">&#10003;</div>'
        '</td></tr></table>'
        f'<p style="margin:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:{accent}">{badge}</p>'
        f'<h1 style="margin:0 0 16px;font-family:Georgia,\'Times New Roman\',serif;font-size:26px;line-height:1.25;color:#2b1a0e">{escape(heading)}</h1>'
        f'<p style="margin:0 0 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:#2b1a0e">{greeting}</p>'
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px"><tr><td style="background:#fbf6ee;border-left:4px solid {accent};border-radius:10px;padding:16px 18px">'
        f'<div style="font-family:Arial,Helvetica,sans-serif">{body}</div></td></tr></table>'
        f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr><td align="center" style="background:{accent};border-radius:999px">'
        f'<a href="{cta_url}" style="display:inline-block;padding:13px 28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px">{cta_label} &rarr;</a>'
        '</td></tr></table>'
        f'<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6;color:#7a6350">{note}</p>'
        '</td></tr>'
        '<tr><td style="padding:0 32px 26px">'
        f'<hr style="border:0;border-top:1px dashed #e6d8c5;margin:0 0 16px">'
        f'<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#8a7462">{footer}</p>'
        '</td></tr>'
        f'<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>{stripes}</tr></table></td></tr>'
        '</table></td></tr></table></body></html>'
    )


async def _html(name: str, heading: str, lines: list[str], tpl: dict) -> str:
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "site_url": 1}) or {}
    return render_email(name, heading, lines, tpl, s.get("site_url") or DEFAULT_SITE_URL)


async def deliver(log_id: str) -> dict:
    log = await db.email_log.find_one({"id": log_id}, P)
    u = await db.users.find_one({"id": log["user_id"], "status": {"$nin": ["disabled", "deleted"]}}, {"_id": 0, "name": 1, "email": 1})
    upd = {"updated_at": now_iso(), "attempts": log.get("attempts", 0) + 1}
    if not u:
        upd |= {"status": "failed", "error": "Rider account no longer active"}
    else:
        upd["to"] = u["email"]
        try:
            res = await send_email(to=[u["email"]], subject=log["subject"], html=await _html(u["name"], log["heading"], log["lines"], await email_templates()))
            upd |= {"status": "sent" if res is not None else "skipped_test_address", "error": None, "sent_at": now_iso(),
                    "via": ("gmail" if res.startswith("gmail:") else "app_password") if res else None}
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
        tpl = await email_templates()
        await queue("registration_confirmed", r["id"], r["rider_id"], tpl["email_tpl_subject"], "Registration confirmed",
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
    tpl = await email_templates()
    for uid in dict.fromkeys([b["created_by"]] + [x["rider_id"] for x in regs]):
        await queue("payment_verified", booking_id, uid, tpl["email_tpl_payment_subject"], "Payment verified", lines)
