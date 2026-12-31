import hashlib
import hmac
import logging
import re
from decimal import Decimal

from fastapi import APIRouter, Depends, Form, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from core import audit, current_user, db, has_role, new_id, notify_approvers, notify_user, now_iso, require
from routes_pay import (P, cfg, load_cfg, methods, rzp, rzp_auth, sbi_configured, sbi_decrypt,
                        sbi_double_verify, sbi_encrypt, sbi_fields)

log = logging.getLogger("nerm.store")
router = APIRouter(prefix="/api", dependencies=[Depends(load_cfg)])

CATEGORIES = {"merchandise": "Merchandise", "pre_nerm_kit": "Pre-NERM Kit"}
PRODUCT_ADMIN = require("registration_admin")
ORDER_ADMIN = require("registration_admin", "finance_admin", "auditor")
ORDER_FIN = require("finance_admin")
ORDER_FULFIL = require("registration_admin", "finance_admin")


def _amount(v) -> float:
    return round(float(v), 2)


def _image_ok(path: str) -> bool:
    return bool(re.match(r"^(https?://|/)", path or "")) and len(path) <= 500


def _clean_product(doc: dict) -> dict:
    out = {k: v for k, v in doc.items() if k != "_id"}
    out["price"] = _amount(out.get("price", 0))
    return out


def _clean_order(doc: dict) -> dict:
    out = {k: v for k, v in doc.items() if k != "_id"}
    out["amount"] = _amount(out.get("amount", 0))
    return out


class ProductIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str = Field(default="", max_length=1200)
    price: float = Field(gt=0, le=200000)
    category: str = Field(default="merchandise")
    image_path: str = Field(default="", max_length=500)
    stock: int | None = Field(default=None, ge=0, le=100000)
    active: bool = True
    sort: int = Field(default=0, ge=-1000, le=1000)


def _product_fields(body: ProductIn) -> dict:
    if body.category not in CATEGORIES:
        raise HTTPException(400, "Category must be Merchandise or Pre-NERM Kit")
    if body.image_path and not _image_ok(body.image_path):
        raise HTTPException(400, "Image must be an uploaded image or an https link")
    return {"name": body.name.strip(), "description": body.description.strip(), "price": _amount(body.price),
            "category": body.category, "image_path": body.image_path.strip(), "stock": body.stock,
            "active": bool(body.active), "sort": int(body.sort)}


@router.get("/store/products")
async def store_products():
    docs = await db.store_products.find({"active": True}, P).sort([("sort", 1), ("created_at", 1)]).to_list(200)
    return {"products": [_clean_product(d) for d in docs], "categories": [{"id": k, "label": v} for k, v in CATEGORIES.items()]}


async def _featured_event() -> dict:
    s = await db.settings.find_one({"id": "site"}, P) or {}
    ev = None
    if s.get("featured_event_id"):
        ev = await db.events.find_one({"id": s["featured_event_id"], "status": {"$ne": "draft"}}, P)
    if not ev:
        ev = await db.events.find_one({"status": {"$in": ["open", "closed"]}}, P, sort=[("edition_year", -1)])
    return ev or {}


@router.get("/store/payment-info")
async def store_payment_info():
    ev = await _featured_event()
    keys = ("upi_id", "payee_name", "bank_name", "account_name", "account_number", "ifsc", "branch", "upi_qr_path", "payment_instructions")
    m = await methods()
    return {"manual": m["manual"], "razorpay": m["razorpay"], "sbi_epay": m["sbi_epay"],
            "event_title": ev.get("title", ""), "details": {k: ev.get(k, "") for k in keys}}


class CartItem(BaseModel):
    product_id: str = Field(min_length=1, max_length=60)
    qty: int = Field(ge=1, le=20)


class OrderIn(BaseModel):
    items: list[CartItem] = Field(min_length=1, max_length=40)
    phone: str = Field(default="", max_length=30)
    address: str = Field(default="", max_length=500)
    note: str = Field(default="", max_length=300)


async def _new_ref() -> str:
    for _ in range(10):
        ref = "NERM-ST-" + new_id().replace("-", "")[:6].upper()
        if not await db.store_orders.find_one({"ref": ref}, {"_id": 1}):
            return ref
    raise HTTPException(503, "Could not create the order, please try again")


@router.post("/store/orders")
async def create_store_order(body: OrderIn, user=Depends(current_user)):
    qty_by_id: dict[str, int] = {}
    for it in body.items:
        qty_by_id[it.product_id] = qty_by_id.get(it.product_id, 0) + it.qty
    ids = list(qty_by_id)
    docs = {d["id"]: d for d in await db.store_products.find({"id": {"$in": ids}, "active": True}, P).to_list(200)}
    items = []
    for pid, qty in qty_by_id.items():
        p = docs.get(pid)
        if not p:
            raise HTTPException(400, "One of the products is no longer available. Please refresh the store.")
        if qty > 20:
            raise HTTPException(400, f"Too many of {p['name']} in one order")
        if p.get("stock") is not None and qty > int(p["stock"]):
            raise HTTPException(400, f"Only {p['stock']} left in stock for {p['name']}")
        items.append({"product_id": pid, "name": p["name"], "price": _amount(p["price"]), "qty": qty,
                      "category": p["category"], "image_path": p.get("image_path", "")})
    amount = _amount(sum(i["price"] * i["qty"] for i in items))
    if amount <= 0:
        raise HTTPException(400, "Order total must be more than zero")
    order = {"id": new_id(), "ref": await _new_ref(), "user_id": user["id"], "user_name": user["name"],
             "user_email": user["email"], "phone": (body.phone or user.get("phone") or "").strip(),
             "address": body.address.strip(), "note": body.note.strip(), "items": items, "amount": amount,
             "status": "payment_pending", "payment": None, "fulfillment": None, "last_rejection": None,
             "created_at": now_iso(), "updated_at": now_iso()}
    await db.store_orders.insert_one(order.copy())
    await audit(user, "store.order.created", "store_order", order["id"], after={"ref": order["ref"], "amount": amount})
    await notify_approvers(f"New store order {order['ref']} by {user['name']} (₹{amount}) — awaiting payment",
                           kind="store", link="/admin/store", exclude_uid=user["id"])
    return _clean_order(order)


async def _own_order(order_id: str, user: dict) -> dict:
    o = await db.store_orders.find_one({"id": order_id}, P)
    if not o:
        raise HTTPException(404, "Order not found")
    if o["user_id"] != user["id"] and not has_role(user, "registration_admin", "finance_admin", "auditor"):
        raise HTTPException(404, "Order not found")
    return o


@router.get("/store/orders")
async def my_store_orders(user=Depends(current_user)):
    docs = await db.store_orders.find({"user_id": user["id"]}, P).sort("created_at", -1).to_list(100)
    return {"orders": [_clean_order(d) for d in docs]}


@router.get("/store/orders/{order_id}")
async def get_store_order(order_id: str, user=Depends(current_user)):
    return _clean_order(await _own_order(order_id, user))


@router.post("/store/orders/{order_id}/cancel")
async def cancel_store_order(order_id: str, user=Depends(current_user)):
    o = await db.store_orders.find_one({"id": order_id}, P)
    if not o or o["user_id"] != user["id"]:
        raise HTTPException(404, "Order not found")
    if o["status"] != "payment_pending":
        raise HTTPException(400, "This order can no longer be cancelled. Contact the NERM team.")
    await db.store_orders.update_one({"id": order_id, "status": "payment_pending"}, {"$set": {"status": "cancelled", "updated_at": now_iso()}})
    await audit(user, "store.order.cancelled", "store_order", order_id)
    return _clean_order(await db.store_orders.find_one({"id": order_id}, P))


class PaymentIn(BaseModel):
    method: str = Field(pattern="^(upi|bank)$")
    utr: str = Field(min_length=6, max_length=40)
    proof_path: str
    paid_on: str | None = None
    payer_name: str | None = None


@router.post("/store/orders/{order_id}/payment")
async def submit_store_payment(order_id: str, body: PaymentIn, user=Depends(current_user)):
    o = await db.store_orders.find_one({"id": order_id}, P)
    if not o or o["user_id"] != user["id"]:
        raise HTTPException(404, "Order not found")
    if o["status"] != "payment_pending":
        raise HTTPException(400, "This order is not waiting for payment")
    if not (await methods())["manual"]:
        raise HTTPException(400, "UPI / bank transfer is switched off. Please pay online.")
    if not re.fullmatch(r"[A-Za-z0-9]+", body.utr.strip()):
        raise HTTPException(400, "UTR / reference should contain only letters and numbers")
    utr = body.utr.strip().upper()
    if await db.store_orders.find_one({"payment.utr": utr, "id": {"$ne": order_id}}, {"_id": 1}):
        raise HTTPException(400, "This UTR has already been used for another order")
    if not await db.files.find_one({"storage_path": body.proof_path, "owner_id": user["id"]}):
        raise HTTPException(400, "Please upload the payment screenshot")
    pay = {"method": body.method, "utr": utr, "proof_path": body.proof_path, "paid_on": body.paid_on,
           "payer_name": body.payer_name, "amount": o["amount"], "submitted_at": now_iso()}
    res = await db.store_orders.update_one({"id": order_id, "status": "payment_pending"},
                                           {"$set": {"status": "payment_review", "payment": pay, "last_rejection": None, "updated_at": now_iso()},
                                            "$push": {"payment_attempts": pay}})
    if not res.modified_count:
        raise HTTPException(400, "This order is not waiting for payment")
    await audit(user, "store.payment.submitted", "store_order", order_id, after={"utr": utr})
    await notify_approvers(f"Store payment proof submitted for {o['ref']} by {user['name']} (UTR {utr}) — awaiting your confirmation",
                           kind="payment", link="/admin/store", exclude_uid=user["id"])
    return _clean_order(await db.store_orders.find_one({"id": order_id}, P))


async def confirm_store_order(order_id: str, method: str, reference: str, received: float, verified_by: str = "Automatic") -> bool:
    o = await db.store_orders.find_one({"id": order_id}, P)
    if not o:
        return False
    if o["status"] == "confirmed":
        return True
    res = await db.store_orders.update_one({"id": order_id, "status": {"$in": ["payment_pending", "payment_review"]}},
                                           {"$set": {"status": "confirmed", "fulfillment": "processing", "last_rejection": None,
                                                     "payment": {**(o.get("payment") or {}), "method": method, "reference": reference,
                                                                 "received_amount": _amount(received), "verified_by": verified_by,
                                                                 "verified_at": now_iso()},
                                                     "confirmed_at": now_iso(), "updated_at": now_iso()}})
    if not res.modified_count:
        return (await db.store_orders.find_one({"id": order_id}, P) or {}).get("status") == "confirmed"
    for it in o.get("items", []):
        p = await db.store_products.find_one({"id": it["product_id"], "stock": {"$ne": None}}, {"_id": 1, "stock": 1})
        if not p:
            continue
        upd = await db.store_products.update_one({"id": it["product_id"], "stock": {"$gte": it["qty"]}}, {"$inc": {"stock": -it["qty"]}})
        if not upd.modified_count:
            await db.store_products.update_one({"id": it["product_id"]}, {"$set": {"stock": 0}})
    await audit(None, "store.order.confirmed", "store_order", order_id, after={"method": method, "reference": reference, "received": _amount(received)})
    return True


# ---------- Razorpay ----------
@router.post("/store/orders/{order_id}/razorpay/order")
async def store_rzp_order(order_id: str, user=Depends(current_user)):
    if not (await methods())["razorpay"]["enabled"]:
        raise HTTPException(503, "Razorpay payments are not switched on")
    o = await db.store_orders.find_one({"id": order_id}, P)
    if not o or o["user_id"] != user["id"]:
        raise HTTPException(404, "Order not found")
    if o["status"] != "payment_pending":
        raise HTTPException(400, "This order is not waiting for payment")
    paise = int(round(float(o["amount"]) * 100))
    r = await rzp("POST", "/orders", json={"amount": paise, "currency": "INR", "receipt": o["ref"][:40], "notes": {"store_order_id": o["id"]}})
    await db.pay_orders.insert_one({"id": new_id(), "provider": "razorpay", "order_id": r["id"], "store_order_id": o["id"],
                                    "user_id": user["id"], "amount_paise": paise, "status": "created", "created_at": now_iso()})
    return {"key_id": cfg("RAZORPAY_KEY_ID"), "order_id": r["id"], "amount": paise, "currency": "INR",
            "name": user["name"], "email": user["email"], "phone": o.get("phone") or user.get("phone", ""),
            "description": f"NERM store order {o['ref']}"}


async def settle_store_rzp(order: dict, payment: dict) -> str:
    if payment.get("order_id") != order["order_id"] or payment.get("amount") != order["amount_paise"] or payment.get("currency") != "INR":
        await db.pay_orders.update_one({"id": order["id"]}, {"$set": {"status": "mismatch"}})
        return "mismatch"
    st = payment.get("status")
    await db.pay_orders.update_one({"id": order["id"]}, {"$set": {"status": st, "payment_id": payment.get("id"), "updated_at": now_iso()}})
    if st == "captured":
        await confirm_store_order(order["store_order_id"], "Razorpay (automatic)", payment.get("id", order["order_id"]), order["amount_paise"] / 100)
    return st


class RzpVerify(BaseModel):
    razorpay_order_id: str = Field(max_length=60)
    razorpay_payment_id: str = Field(max_length=60)
    razorpay_signature: str = Field(max_length=200)


@router.post("/store/orders/{order_id}/razorpay/verify")
async def store_rzp_verify(order_id: str, body: RzpVerify, user=Depends(current_user)):
    order = await db.pay_orders.find_one({"order_id": body.razorpay_order_id, "provider": "razorpay", "store_order_id": order_id,
                                          "user_id": user["id"]}, P)
    if not order:
        raise HTTPException(404, "Payment order not found")
    msg = f"{order['order_id']}|{body.razorpay_payment_id}".encode()
    expected = hmac.new(rzp_auth()[1].encode(), msg, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, body.razorpay_signature):
        raise HTTPException(400, "Payment could not be verified")
    payment = await rzp("GET", f"/payments/{body.razorpay_payment_id}")
    if payment.get("status") == "authorized":
        payment = await rzp("POST", f"/payments/{payment['id']}/capture", json={"amount": order["amount_paise"], "currency": "INR"})
    st = await settle_store_rzp(order, payment)
    o = await db.store_orders.find_one({"id": order_id}, P) or {}
    return {"payment_status": st, "order_status": o.get("status"), "success": o.get("status") == "confirmed", "order": _clean_order(o) if o else None}


class RzpFail(BaseModel):
    order_id: str = Field(max_length=60)
    reason: str = Field(default="", max_length=200)


@router.post("/store/orders/{order_id}/razorpay/failed")
async def store_rzp_failed(order_id: str, body: RzpFail, user=Depends(current_user)):
    order = await db.pay_orders.find_one({"order_id": body.order_id, "provider": "razorpay", "store_order_id": order_id,
                                          "user_id": user["id"]}, P)
    if not order:
        raise HTTPException(404, "Payment order not found")
    await db.pay_orders.update_one({"id": order["id"]}, {"$set": {"status": "failed", "error_description": body.reason or "not completed", "updated_at": now_iso()}})
    return {"ok": True}


# ---------- SBI ePay ----------
@router.post("/store/orders/{order_id}/sbi-epay/start")
async def store_sbi_start(order_id: str, request: Request, user=Depends(current_user)):
    if not (await methods())["sbi_epay"]["enabled"]:
        raise HTTPException(503, "Online payment with SBI ePay is being set up. Please use another payment option for now.")
    o = await db.store_orders.find_one({"id": order_id}, P)
    if not o or o["user_id"] != user["id"]:
        raise HTTPException(404, "Order not found")
    if o["status"] != "payment_pending":
        raise HTTPException(400, "This order is not waiting for payment")
    origin = (request.headers.get("origin") or "").rstrip("/")
    if not origin.startswith("https://"):
        raise HTTPException(400, "Please open NERM over a secure https link to pay")
    order_no = f"NERMST{new_id().replace('-', '')[:16].upper()}"
    amount = Decimal(str(o["amount"])).quantize(Decimal("0.01"))
    ret = f"{origin}/api/store/sbi-epay/return"
    mid = cfg("SBI_EPAY_MERCHANT_ID")
    packet = "|".join([mid, "DOM", "IN", "INR", f"{amount}", "NA", ret, ret, cfg("SBI_EPAY_AGGREGATOR_ID", "SBIEPAY"),
                       order_no, user["id"][:20], "NB", "ONLINE", "ONLINE"])
    await db.pay_orders.insert_one({"id": new_id(), "provider": "sbi_epay", "order_id": order_no, "store_order_id": o["id"], "user_id": user["id"],
                                    "amount": float(amount), "origin": origin, "status": "created", "created_at": now_iso()})
    return {"action": cfg("SBI_EPAY_PAYMENT_URL"), "fields": {"EncryptTrans": sbi_encrypt(packet), "merchIdVal": mid}}


@router.post("/store/sbi-epay/return")
async def store_sbi_return(encData: str = Form(...), merchIdVal: str = Form(...)):
    if not sbi_configured() or merchIdVal != cfg("SBI_EPAY_MERCHANT_ID"):
        raise HTTPException(400, "Unknown merchant")
    order, outcome = None, "pending"
    try:
        f = sbi_fields(sbi_decrypt(encData))
        order = await db.pay_orders.find_one({"order_id": f["order"], "provider": "sbi_epay", "store_order_id": {"$exists": True}}, P)
        if not order or f["amount"] != Decimal(str(order["amount"])).quantize(Decimal("0.01")):
            raise ValueError("unknown order or amount")
        v = await sbi_double_verify(order["order_id"])
        if v["order"] != order["order_id"] or v["amount"] != Decimal(str(order["amount"])).quantize(Decimal("0.01")):
            raise ValueError("status mismatch")
        await db.pay_orders.update_one({"id": order["id"]}, {"$set": {"status": v["status"], "updated_at": now_iso()}})
        if v["status"] in ("SUCCESS", "SUCCESSFUL"):
            await confirm_store_order(order["store_order_id"], "SBI ePay (automatic)", order["order_id"], order["amount"])
            outcome = "success"
        else:
            outcome = "failed"
    except Exception as exc:
        log.error("SBI ePay store return could not be processed: %s", type(exc).__name__)
    base = order["origin"] if order else ""
    oid = order["store_order_id"] if order else ""
    return RedirectResponse(f"{base}/store?order={oid}&payment={outcome}", 303)


# ---------- admin: products ----------
@router.get("/admin/store/products")
async def admin_products(user=Depends(ORDER_ADMIN)):
    docs = await db.store_products.find({}, P).sort([("sort", 1), ("created_at", 1)]).to_list(500)
    return {"products": [_clean_product(d) for d in docs]}


@router.post("/admin/store/products")
async def admin_create_product(body: ProductIn, user=Depends(PRODUCT_ADMIN)):
    fields = _product_fields(body)
    doc = {"id": new_id(), **fields, "created_at": now_iso(), "updated_at": now_iso()}
    await db.store_products.insert_one(doc.copy())
    await audit(user, "store.product.created", "store_product", doc["id"], after=fields)
    return _clean_product(doc)


@router.put("/admin/store/products/{product_id}")
async def admin_update_product(product_id: str, body: ProductIn, user=Depends(PRODUCT_ADMIN)):
    fields = _product_fields(body)
    res = await db.store_products.update_one({"id": product_id}, {"$set": {**fields, "updated_at": now_iso()}})
    if not res.matched_count:
        raise HTTPException(404, "Product not found")
    await audit(user, "store.product.updated", "store_product", product_id, after=fields)
    return _clean_product(await db.store_products.find_one({"id": product_id}, P))


@router.delete("/admin/store/products/{product_id}")
async def admin_delete_product(product_id: str, user=Depends(PRODUCT_ADMIN)):
    res = await db.store_products.delete_one({"id": product_id})
    if not res.deleted_count:
        raise HTTPException(404, "Product not found")
    await audit(user, "store.product.deleted", "store_product", product_id)
    return {"ok": True}


# ---------- admin: orders ----------
@router.get("/admin/store/orders")
async def admin_orders(status: str = "", user=Depends(ORDER_ADMIN)):
    q = {}
    if status:
        q["status"] = status
    docs = await db.store_orders.find(q, P).sort("created_at", -1).to_list(300)
    return {"orders": [_clean_order(d) for d in docs]}


@router.get("/admin/store/orders/{order_id}")
async def admin_order(order_id: str, user=Depends(ORDER_ADMIN)):
    o = await db.store_orders.find_one({"id": order_id}, P)
    if not o:
        raise HTTPException(404, "Order not found")
    return _clean_order(o)


class OrderDecisionIn(BaseModel):
    approve: bool
    reason: str = Field(default="", max_length=300)
    received_amount: float | None = Field(default=None, ge=0)


@router.post("/admin/store/orders/{order_id}/decision")
async def admin_order_decision(order_id: str, body: OrderDecisionIn, user=Depends(ORDER_FIN)):
    o = await db.store_orders.find_one({"id": order_id}, P)
    if not o:
        raise HTTPException(404, "Order not found")
    if o["status"] != "payment_review":
        raise HTTPException(400, "This order has no payment waiting for review")
    if body.approve:
        received = body.received_amount if body.received_amount is not None else o["amount"]
        if float(received) < float(o["amount"]):
            raise HTTPException(400, f"Received amount is less than the amount due (₹{o['amount']:.0f}). Reject the proof or ask the customer to pay the balance.")
        pay = o.get("payment") or {}
        await db.store_orders.update_one({"id": order_id, "status": "payment_review"},
                                         {"$set": {"status": "confirmed", "fulfillment": "processing", "last_rejection": None,
                                                   "payment": {**pay, "method": "UPI" if pay.get("method") == "upi" else "Bank transfer",
                                                               "reference": pay.get("utr", ""), "received_amount": _amount(received),
                                                               "verified_by": user["name"], "verified_at": now_iso()},
                                                   "confirmed_at": now_iso(), "updated_at": now_iso()}})
        for it in o.get("items", []):
            p = await db.store_products.find_one({"id": it["product_id"], "stock": {"$ne": None}}, {"_id": 1})
            if not p:
                continue
            upd = await db.store_products.update_one({"id": it["product_id"], "stock": {"$gte": it["qty"]}}, {"$inc": {"stock": -it["qty"]}})
            if not upd.modified_count:
                await db.store_products.update_one({"id": it["product_id"]}, {"$set": {"stock": 0}})
        await notify_user(o.get("user_id"), f"Payment for store order {o.get('ref') or order_id} was approved by {user['name']}. Your order is confirmed.",
                          kind="store", link="/store")
        await audit(user, "store.order.confirmed", "store_order", order_id, reason=body.reason or "Payment verified")
    else:
        if len(body.reason.strip()) < 3:
            raise HTTPException(400, "Give a short reason for rejecting the payment proof")
        await db.store_orders.update_one({"id": order_id, "status": "payment_review"},
                                         {"$set": {"status": "payment_pending", "last_rejection": body.reason.strip(), "updated_at": now_iso()}})
        await notify_user(o.get("user_id"), f"Payment proof for store order {o.get('ref') or order_id} was rejected by {user['name']}: {body.reason.strip()}. Please upload a new proof.",
                          kind="store", link="/store")
        await audit(user, "store.order.payment_rejected", "store_order", order_id, reason=body.reason.strip())
    return _clean_order(await db.store_orders.find_one({"id": order_id}, P))


class FulfilmentIn(BaseModel):
    status: str = Field(pattern="^(processing|shipped|delivered)$")


@router.post("/admin/store/orders/{order_id}/fulfillment")
async def admin_order_fulfillment(order_id: str, body: FulfilmentIn, user=Depends(ORDER_FULFIL)):
    o = await db.store_orders.find_one({"id": order_id}, P)
    if not o:
        raise HTTPException(404, "Order not found")
    if o["status"] != "confirmed":
        raise HTTPException(400, "Only paid orders can be marked as processing, shipped or delivered")
    await db.store_orders.update_one({"id": order_id}, {"$set": {"fulfillment": body.status, "updated_at": now_iso()}})
    await audit(user, "store.order.fulfillment", "store_order", order_id, after={"fulfillment": body.status})
    return _clean_order(await db.store_orders.find_one({"id": order_id}, P))
