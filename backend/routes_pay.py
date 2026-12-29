import base64
import hashlib
import hmac
import json
import logging
import os
from datetime import timedelta
from decimal import Decimal

import httpx
from Crypto.Cipher import AES
from Crypto.Util.Padding import pad, unpad
from fastapi import APIRouter, Depends, Form, Header, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from core import audit, current_user, db, new_id, now, now_iso, require
from logic import confirm_booking, push_history
from notify_mail import payment_verified

log = logging.getLogger("nerm.pay")
P = {"_id": 0}
RZP_API = "https://api.razorpay.com/v1"
SBI_KEYS = ("SBI_EPAY_MERCHANT_ID", "SBI_EPAY_ENCRYPTION_KEY", "SBI_EPAY_PAYMENT_URL", "SBI_EPAY_STATUS_URL")
GATEWAY_KEYS = ("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", *SBI_KEYS, "SBI_EPAY_AGGREGATOR_ID")
PAYABLE = ("payment_pending", "slot_hold")
CFG: dict[str, str] = {}


def _box() -> bytes:
    return hashlib.sha256((os.environ["JWT_SECRET"] + ":nerm-pay").encode()).digest()


def seal(v: str) -> str:
    nonce = os.urandom(12)
    c = AES.new(_box(), AES.MODE_GCM, nonce=nonce)
    ct, tag = c.encrypt_and_digest(v.encode())
    return base64.b64encode(nonce + tag + ct).decode()


def unseal(v: str) -> str:
    raw = base64.b64decode(v)
    return AES.new(_box(), AES.MODE_GCM, nonce=raw[:12]).decrypt_and_verify(raw[28:], raw[12:28]).decode()


async def load_cfg():
    doc = await db.pay_config.find_one({"id": "gateways"}, P) or {}
    CFG.clear()
    for k, v in (doc.get("values") or {}).items():
        try:
            CFG[k] = unseal(v)
        except Exception:
            log.error("stored gateway value %s could not be read", k)


def cfg(name: str, default: str = "") -> str:
    return os.environ.get(name) or CFG.get(name) or default


router = APIRouter(prefix="/api", dependencies=[Depends(load_cfg)])


async def settings() -> dict:
    return await db.settings.find_one({"id": "site"}, P) or {}


def rzp_configured() -> bool:
    return bool(cfg("RAZORPAY_KEY_ID") and cfg("RAZORPAY_KEY_SECRET"))


def sbi_configured() -> bool:
    return all(cfg(k) for k in SBI_KEYS)


async def methods() -> dict:
    s = await settings()
    return {"manual": s.get("manual_payment_enabled", True) is not False,
            "razorpay": {"enabled": bool(s.get("razorpay_enabled")) and rzp_configured(), "switched_on": bool(s.get("razorpay_enabled")),
                         "configured": rzp_configured(), "webhook_secret": bool(cfg("RAZORPAY_WEBHOOK_SECRET")),
                         "key_id_hint": (cfg("RAZORPAY_KEY_ID")[:12] + "…") if cfg("RAZORPAY_KEY_ID") else ""},
            "sbi_epay": {"enabled": bool(s.get("sbi_epay_enabled")) and sbi_configured(), "switched_on": bool(s.get("sbi_epay_enabled")),
                         "configured": sbi_configured()}}


@router.get("/payments/methods")
async def payment_methods():
    return await methods()


class MethodsIn(BaseModel):
    razorpay_enabled: bool | None = None
    sbi_epay_enabled: bool | None = None
    manual_payment_enabled: bool | None = None
    keys: dict[str, str] = Field(default_factory=dict)


@router.put("/admin/payment-methods")
async def save_methods(body: MethodsIn, user=Depends(require("finance_admin", "registration_admin"))):
    bad = [k for k in body.keys if k not in GATEWAY_KEYS]
    if bad:
        raise HTTPException(400, f"Unknown setting {bad[0]}")
    flags = {k: v for k, v in body.model_dump(exclude={"keys"}).items() if v is not None}
    if flags:
        await db.settings.update_one({"id": "site"}, {"$set": flags}, upsert=True)
    new = {k: v.strip() for k, v in body.keys.items() if v and v.strip()}
    if any(len(v) > 500 for v in new.values()):
        raise HTTPException(400, "A value is too long")
    if new:
        await db.pay_config.update_one({"id": "gateways"}, {"$set": {f"values.{k}": seal(v) for k, v in new.items()} | {"updated_at": now_iso(), "updated_by": user["name"]}}, upsert=True)
    await audit(user, "payment_methods.updated", "settings", "payments", after=flags | {"keys_saved": sorted(new)})
    await load_cfg()
    return await methods()


async def own_booking(booking_id: str, user: dict) -> dict:
    b = await db.bookings.find_one({"id": booking_id}, P)
    if not b or b["created_by"] != user["id"]:
        raise HTTPException(404, "Booking not found")
    if b["status"] != "payment_pending":
        raise HTTPException(400, "This booking is not waiting for payment")
    return b


async def rehold(b: dict):
    """Put expired/cancelled riders of a booking back on hold (slot reissued)."""
    for r in await db.registrations.find({"booking_id": b["id"], "status": {"$in": ["EXPIRED", "CANCELLED"]}}, P).to_list(200):
        key = f"{r['event_id']}:{r['rider_id']}"
        if await db.registrations.find_one({"active_key": key, "id": {"$ne": r["id"]}}, {"_id": 1}):
            raise HTTPException(400, f"{r['rider_name']} already has another active registration for this event")
        await db.registrations.update_one({"id": r["id"]}, {"$set": {"status": "PAYMENT_PENDING", "active_key": key, "updated_at": now_iso()}})


async def finalize_online(b: dict, provider: str, ref: str, amount: float, actor_name: str):
    if b["status"] in ("confirmed", "confirming"):
        return
    if b["status"] not in (*PAYABLE, "expired"):
        await push_history(b["id"], "payment_received", f"{provider} payment {ref} received while booking was {b['status']} – check manually", None)
        return
    if b["status"] == "expired":
        try:
            await rehold(b)
        except HTTPException as e:
            await db.bookings.update_one({"id": b["id"]}, {"$set": {"status": "slot_hold", "hold_reason": f"Paid after expiry: {e.detail}"}})
            return
    pay = {"method": provider, "utr": ref, "amount": amount, "received_amount": amount, "submitted_at": now_iso(),
           "verified_by": actor_name, "verified_at": now_iso()}
    try:
        res = await db.bookings.update_one({"id": b["id"], "status": b["status"]}, {"$set": {"status": "confirming", "payment": pay},
                                                                                   "$push": {"payment_attempts": pay}})
    except DuplicateKeyError:
        return
    if not res.modified_count:
        return
    await confirm_booking(b, None)
    await payment_verified(b["id"])
    await audit(None, f"payment.{provider}.captured", "booking", b["id"], after={"ref": ref, "amount": amount})


async def mark_failed(booking_id: str, provider: str, reason: str):
    res = await db.bookings.update_one({"id": booking_id, "status": "payment_pending"},
                                       {"$set": {"status": "slot_hold", "hold_reason": f"{provider} payment failed: {reason}"[:300]}})
    if res.modified_count:
        await push_history(booking_id, "slot_hold", f"{provider} payment failed – slot kept on hold ({reason})"[:300], None)


# ---------- Razorpay ----------
def rzp_auth():
    if not rzp_configured():
        raise HTTPException(503, "Razorpay is not set up yet")
    return (cfg("RAZORPAY_KEY_ID"), cfg("RAZORPAY_KEY_SECRET"))


async def rzp(method: str, path: str, **kw) -> dict:
    try:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.request(method, f"{RZP_API}{path}", auth=rzp_auth(), **kw)
    except httpx.HTTPError:
        raise HTTPException(502, "Razorpay could not be reached. Please try again.")
    if r.status_code in (401, 403):
        log.error("Razorpay rejected the API keys (%s)", r.status_code)
        raise HTTPException(503, "Online payment is temporarily unavailable. Please contact the NERM team.")
    if r.status_code >= 400:
        log.error("Razorpay error %s on %s", r.status_code, path)
        raise HTTPException(502, "Razorpay could not process this request. Please try again.")
    return r.json()


@router.post("/payments/razorpay/order/{booking_id}")
async def rzp_order(booking_id: str, user=Depends(current_user)):
    if not (await methods())["razorpay"]["enabled"]:
        raise HTTPException(503, "Razorpay payments are not switched on")
    b = await own_booking(booking_id, user)
    paise = int(round(float(b["amount"]) * 100))
    o = await rzp("POST", "/orders", json={"amount": paise, "currency": "INR", "receipt": b["ref"][:40], "notes": {"booking_id": b["id"]}})
    await db.pay_orders.insert_one({"id": new_id(), "provider": "razorpay", "order_id": o["id"], "booking_id": b["id"], "user_id": user["id"],
                                    "amount_paise": paise, "status": "created", "created_at": now_iso()})
    return {"key_id": cfg("RAZORPAY_KEY_ID"), "order_id": o["id"], "amount": paise, "currency": "INR",
            "name": user["name"], "email": user["email"], "phone": user.get("phone", ""), "description": f"NERM booking {b['ref']}"}


class RzpVerify(BaseModel):
    razorpay_order_id: str = Field(max_length=60)
    razorpay_payment_id: str = Field(max_length=60)
    razorpay_signature: str = Field(max_length=200)


async def settle_rzp(order: dict, payment: dict) -> str:
    if order.get("store_order_id"):
        from routes_store import settle_store_rzp
        return await settle_store_rzp(order, payment)
    b = await db.bookings.find_one({"id": order["booking_id"]}, P)
    if payment.get("order_id") != order["order_id"] or payment.get("amount") != order["amount_paise"] or payment.get("currency") != "INR":
        await db.pay_orders.update_one({"id": order["id"]}, {"$set": {"status": "mismatch"}})
        return "mismatch"
    st = payment.get("status")
    await db.pay_orders.update_one({"id": order["id"]}, {"$set": {"status": st, "payment_id": payment.get("id"), "updated_at": now_iso()}})
    if st == "captured":
        await finalize_online(b, "razorpay", payment["id"], order["amount_paise"] / 100, "Razorpay (automatic)")
    elif st == "failed":
        await mark_failed(b["id"], "Razorpay", payment.get("error_description") or "declined")
    return st


@router.post("/payments/razorpay/verify")
async def rzp_verify(body: RzpVerify, user=Depends(current_user)):
    order = await db.pay_orders.find_one({"order_id": body.razorpay_order_id, "provider": "razorpay", "user_id": user["id"]}, P)
    if not order:
        raise HTTPException(404, "Payment order not found")
    msg = f"{order['order_id']}|{body.razorpay_payment_id}".encode()
    expected = hmac.new(rzp_auth()[1].encode(), msg, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, body.razorpay_signature):
        raise HTTPException(400, "Payment could not be verified")
    payment = await rzp("GET", f"/payments/{body.razorpay_payment_id}")
    if payment.get("status") == "authorized":
        payment = await rzp("POST", f"/payments/{payment['id']}/capture", json={"amount": order["amount_paise"], "currency": "INR"})
    st = await settle_rzp(order, payment)
    b = await db.bookings.find_one({"id": order["booking_id"]}, {"_id": 0, "status": 1})
    return {"payment_status": st, "booking_status": b["status"], "success": b["status"] == "confirmed"}


class RzpFail(BaseModel):
    order_id: str = Field(max_length=60)
    reason: str = Field(default="", max_length=200)


@router.post("/payments/razorpay/failed")
async def rzp_failed(body: RzpFail, user=Depends(current_user)):
    order = await db.pay_orders.find_one({"order_id": body.order_id, "provider": "razorpay", "user_id": user["id"]}, P)
    if not order:
        raise HTTPException(404, "Payment order not found")
    await mark_failed(order["booking_id"], "Razorpay", body.reason or "not completed")
    return {"ok": True}


@router.post("/payments/razorpay/webhook")
async def rzp_webhook(request: Request, x_razorpay_signature: str | None = Header(None), x_razorpay_event_id: str | None = Header(None)):
    secret = cfg("RAZORPAY_WEBHOOK_SECRET")
    if not secret:
        raise HTTPException(503, "Webhook not configured")
    raw = await request.body()
    if not x_razorpay_signature or not hmac.compare_digest(hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest(), x_razorpay_signature):
        raise HTTPException(400, "Invalid signature")
    if x_razorpay_event_id:
        try:
            await db.pay_events.insert_one({"id": x_razorpay_event_id, "provider": "razorpay", "at": now_iso()})
        except DuplicateKeyError:
            return {"ok": True, "duplicate": True}
    evt = json.loads(raw)
    p = evt.get("payload", {}).get("payment", {}).get("entity", {})
    order = await db.pay_orders.find_one({"order_id": p.get("order_id"), "provider": "razorpay"}, P) if p.get("order_id") else None
    if order and evt.get("event") in ("payment.captured", "payment.failed"):
        await settle_rzp(order, p)
    return {"ok": True}


# ---------- SBI ePay (Aggregator Hosted) ----------
def sbi_key() -> bytes:
    k = cfg("SBI_EPAY_ENCRYPTION_KEY").encode()
    if len(k) not in (16, 24, 32):
        raise HTTPException(503, "SBI ePay key format needs checking against the SBI kit")
    return k


def sbi_encrypt(msg: str) -> str:
    checked = f"{msg}|{hashlib.sha256(msg.encode()).hexdigest()}"
    iv = os.urandom(16)
    return base64.b64encode(iv + AES.new(sbi_key(), AES.MODE_CBC, iv).encrypt(pad(checked.encode(), 16))).decode()


def sbi_decrypt(value: str) -> str:
    raw = base64.b64decode(value, validate=True)
    text = unpad(AES.new(sbi_key(), AES.MODE_CBC, raw[:16]).decrypt(raw[16:]), 16).decode()
    body, sep, chk = text.rpartition("|")
    if not sep or hashlib.sha256(body.encode()).hexdigest().lower() != chk.lower():
        raise ValueError("checksum mismatch")
    return body


def sbi_fields(raw: str) -> dict:
    p = raw.split("|")
    idx = {k: int(os.environ.get(f"SBI_EPAY_{k.upper()}_INDEX", d)) for k, d in (("order", "0"), ("amount", "1"), ("status", "2"))}
    return {"order": p[idx["order"]].strip(), "amount": Decimal(p[idx["amount"]].strip()), "status": p[idx["status"]].strip().upper()}


@router.post("/payments/sbi-epay/start/{booking_id}")
async def sbi_start(booking_id: str, request: Request, user=Depends(current_user)):
    if not (await methods())["sbi_epay"]["enabled"]:
        raise HTTPException(503, "Online payment with SBI ePay is being set up. Please use another payment option for now.")
    b = await own_booking(booking_id, user)
    origin = (request.headers.get("origin") or "").rstrip("/")
    if not origin.startswith("https://"):
        raise HTTPException(400, "Please open NERM over a secure https link to pay")
    order_no = f"NERM{new_id().replace('-', '')[:16].upper()}"
    amount = Decimal(str(b["amount"])).quantize(Decimal("0.01"))
    ret = f"{origin}/api/payments/sbi-epay/return"
    mid = cfg("SBI_EPAY_MERCHANT_ID")
    packet = "|".join([mid, "DOM", "IN", "INR", f"{amount}", "NA", ret, ret, cfg("SBI_EPAY_AGGREGATOR_ID", "SBIEPAY"),
                       order_no, user["id"][:20], "NB", "ONLINE", "ONLINE"])
    await db.pay_orders.insert_one({"id": new_id(), "provider": "sbi_epay", "order_id": order_no, "booking_id": b["id"], "user_id": user["id"],
                                    "amount": float(amount), "origin": origin, "status": "created", "created_at": now_iso()})
    return {"action": cfg("SBI_EPAY_PAYMENT_URL"), "fields": {"EncryptTrans": sbi_encrypt(packet), "merchIdVal": mid}}


async def sbi_double_verify(order_no: str) -> dict:
    mid = cfg("SBI_EPAY_MERCHANT_ID")
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(cfg("SBI_EPAY_STATUS_URL"), data={"queryRequest": f"|{mid}|{order_no}",
                                                            "aggregatorId": cfg("SBI_EPAY_AGGREGATOR_ID", "SBIEPAY"), "merchantId": mid})
        r.raise_for_status()
    return sbi_fields(r.text.strip())


@router.post("/payments/sbi-epay/return")
async def sbi_return(encData: str = Form(...), merchIdVal: str = Form(...)):
    if not sbi_configured() or merchIdVal != cfg("SBI_EPAY_MERCHANT_ID"):
        raise HTTPException(400, "Unknown merchant")
    order, outcome = None, "pending"
    try:
        f = sbi_fields(sbi_decrypt(encData))
        order = await db.pay_orders.find_one({"order_id": f["order"], "provider": "sbi_epay"}, P)
        if not order or f["amount"] != Decimal(str(order["amount"])).quantize(Decimal("0.01")):
            raise ValueError("unknown order or amount")
        v = await sbi_double_verify(order["order_id"])
        if v["order"] != order["order_id"] or v["amount"] != Decimal(str(order["amount"])).quantize(Decimal("0.01")):
            raise ValueError("status mismatch")
        await db.pay_orders.update_one({"id": order["id"]}, {"$set": {"status": v["status"], "updated_at": now_iso()}})
        b = await db.bookings.find_one({"id": order["booking_id"]}, P)
        if v["status"] in ("SUCCESS", "SUCCESSFUL"):
            await finalize_online(b, "sbi_epay", order["order_id"], order["amount"], "SBI ePay (automatic)")
            outcome = "success"
        else:
            await mark_failed(b["id"], "SBI ePay", v["status"].lower())
            outcome = "failed"
    except Exception as exc:
        log.error("SBI ePay return could not be processed: %s", type(exc).__name__)
    base = order["origin"] if order else ""
    if outcome == "success" and order:
        return RedirectResponse(f"{base}/bookings/{order['booking_id']}/confirmed", 303)
    return RedirectResponse(f"{base}/bookings/{order['booking_id'] if order else ''}?payment={outcome}", 303)


# ---------- admin: held / failed payments ----------
class PayAdminIn(BaseModel):
    action: str = Field(pattern="^(confirm|reissue_payment|reissue_slot|edit)$")
    reference: str = Field(default="", max_length=60)
    amount: float | None = Field(default=None, ge=0)
    hours: float | None = Field(default=None, gt=0, le=720)
    reason: str = Field(min_length=3, max_length=300)


@router.post("/admin/bookings/{booking_id}/payment-admin")
async def payment_admin(booking_id: str, body: PayAdminIn, user=Depends(require("finance_admin"))):
    b = await db.bookings.find_one({"id": booking_id}, P)
    if not b:
        raise HTTPException(404, "Booking not found")
    ev = await db.events.find_one({"id": b["event_id"]}, P) or {}
    deadline = (now() + timedelta(hours=body.hours or float(ev.get("hold_hours") or 48))).isoformat()
    if body.action == "edit":
        if b["status"] not in (*PAYABLE, "expired"):
            raise HTTPException(400, "Only unpaid bookings can be edited")
        upd = {k: v for k, v in (("amount", body.amount), ("payment_deadline", deadline if body.hours else None)) if v is not None}
        if not upd:
            raise HTTPException(400, "Change the amount or the payment window")
        await db.bookings.update_one({"id": booking_id}, {"$set": upd})
        note = f"Payment details edited: {body.reason}"
    elif body.action in ("reissue_payment", "reissue_slot"):
        if b["status"] not in ("slot_hold", "expired", "cancelled", "payment_pending"):
            raise HTTPException(400, "This booking is already paid or still under verification")
        await rehold(b)
        status = "payment_pending" if body.action == "reissue_payment" else "slot_hold"
        await db.bookings.update_one({"id": booking_id}, {"$set": {"status": status, "payment_deadline": deadline,
                                                                   "hold_reason": body.reason if status == "slot_hold" else None}})
        note = ("Payment reissued – rider can pay again" if status == "payment_pending" else "Slot reissued and kept on hold") + f": {body.reason}"
    else:
        if b["status"] not in (*PAYABLE, "expired"):
            raise HTTPException(400, "This booking has no unpaid amount")
        if len(body.reference.strip()) < 4:
            raise HTTPException(400, "Enter the payment reference (UTR / payment ID)")
        if b["status"] == "expired":
            await rehold(b)
        received = body.amount if body.amount is not None else b["amount"]
        if float(received) < float(b["amount"]):
            raise HTTPException(400, "Received amount is less than the amount due")
        pay = {"method": "manual", "utr": body.reference.strip().upper(), "amount": b["amount"], "received_amount": float(received),
               "submitted_at": now_iso(), "verified_by": user["name"], "verified_at": now_iso()}
        try:
            res = await db.bookings.update_one({"id": booking_id, "status": b["status"]}, {"$set": {"status": "confirming", "payment": pay}})
        except DuplicateKeyError:
            raise HTTPException(400, "This reference is already used for another booking")
        if not res.modified_count:
            raise HTTPException(400, "This booking changed meanwhile, please reopen it")
        await confirm_booking(b, user)
        await payment_verified(booking_id)
        note = f"Payment confirmed manually (ref {pay['utr']}): {body.reason}"
    await push_history(booking_id, body.action, note, user)
    await audit(user, f"payment.admin.{body.action}", "booking", booking_id, reason=body.reason)
    return {"ok": True}
