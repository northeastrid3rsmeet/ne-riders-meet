import os
import uuid
from contextlib import suppress

import requests
from pymongo import MongoClient

import core
import storage

sync_db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]

PNG_1X1 = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cfc000000301010018dd8db10000000049454e44ae426082"
)


def _api_base():
    for url in [os.environ.get("NERM_API"), "http://127.0.0.1:3000/api", "http://127.0.0.1:8001/api"]:
        if not url:
            continue
        try:
            if requests.get(f"{url}/health", timeout=2).status_code == 200:
                return url
        except requests.RequestException:
            pass
    raise AssertionError("NERM API not reachable")


def _make_user(roles, prefix):
    email = f"test_{prefix}_{uuid.uuid4().hex[:8]}@example.com"
    pw = "Test@12345"
    user = {
        "id": core.new_id(), "name": f"TEST {prefix} user", "email": email, "phone": "9000000002",
        "rider_code": f"TST{uuid.uuid4().hex[:8].upper()}",
        "password_hash": core.hash_pw(pw), "roles": roles, "status": "active", "token_version": 0,
        "created_at": core.now_iso(),
    }
    sync_db.users.insert_one(user)
    return user, email, pw


def _login(api, email, pw):
    cap = requests.get(f"{api}/auth/captcha", params={"mode": "text"}, timeout=5).json()
    doc = sync_db.captchas.find_one({"id": cap["captcha_id"]}) or {}
    r = requests.post(f"{api}/auth/login", json={
        "identifier": email, "password": pw, "captcha_id": cap["captcha_id"], "captcha_answer": doc.get("answer"),
    }, timeout=5)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_register_fee_settings_editable_and_removable():
    api = _api_base()
    admin, email, pw = _make_user(["super_admin"], "fee")
    try:
        h = _login(api, email, pw)
        before = requests.get(f"{api}/public/site", timeout=5).json()["settings"]
        assert before.get("register_fee_show") is True
        assert before.get("register_fee_reg_amount") == "5,500"
        assert before.get("register_fee_coupon_amount") == "1,500"
        assert before.get("register_fee_coupon_show") is True

        r = requests.put(f"{api}/admin/settings", headers=h, json={
            "register_fee_reg_amount": "6,000", "register_fee_coupon_show": False,
            "register_fee_note": "Custom note",
        }, timeout=5)
        assert r.status_code == 200, r.text
        after = requests.get(f"{api}/public/site", timeout=5).json()["settings"]
        assert after["register_fee_reg_amount"] == "6,000"
        assert after["register_fee_coupon_show"] is False
        assert after["register_fee_note"] == "Custom note"

        r = requests.put(f"{api}/admin/settings", headers=h, json={"register_fee_show": False}, timeout=5)
        assert r.status_code == 200, r.text
        assert requests.get(f"{api}/public/site", timeout=5).json()["settings"]["register_fee_show"] is False
    finally:
        sync_db.settings.update_one({"id": "site"}, {"$set": {
            "register_fee_show": True, "register_fee_reg_amount": "5,500", "register_fee_coupon_show": True,
            "register_fee_note": "Food & Beverages QR band will be shipped to your club address in advance.",
        }})
        sync_db.users.delete_one({"email": email})


def test_store_product_order_and_manual_payment_flow():
    api = _api_base()
    admin_u, admin_email, admin_pw = _make_user(["super_admin"], "storeadmin")
    buyer_u, buyer_email, buyer_pw = _make_user(["rider"], "storebuyer")
    product_id = None
    order_id = None
    uploaded = None
    try:
        ah = _login(api, admin_email, admin_pw)
        bh = _login(api, buyer_email, buyer_pw)

        bad = requests.post(f"{api}/admin/store/products", headers=ah, json={"name": "TEST bad", "price": 0, "category": "merchandise"}, timeout=5)
        assert bad.status_code == 422
        bad_cat = requests.post(f"{api}/admin/store/products", headers=ah, json={"name": "TEST bad", "price": 100, "category": "junk"}, timeout=5)
        assert bad_cat.status_code == 400

        created = requests.post(f"{api}/admin/store/products", headers=ah, json={
            "name": "TEST Pre-NERM Kit", "description": "Test kit", "price": 1250, "category": "pre_nerm_kit", "stock": 3, "active": True, "sort": 0,
        }, timeout=5)
        assert created.status_code == 200, created.text
        product_id = created.json()["id"]

        public = requests.get(f"{api}/store/products", timeout=5)
        assert public.status_code == 200
        assert any(p["id"] == product_id and p["price"] == 1250 for p in public.json()["products"])
        assert {c["id"] for c in public.json()["categories"]} == {"merchandise", "pre_nerm_kit"}

        anon = requests.post(f"{api}/store/orders", json={"items": [{"product_id": product_id, "qty": 1}]}, timeout=5)
        assert anon.status_code == 401

        too_many = requests.post(f"{api}/store/orders", headers=bh, json={"items": [{"product_id": product_id, "qty": 5}]}, timeout=5)
        assert too_many.status_code == 400 and "stock" in too_many.text.lower()

        order = requests.post(f"{api}/store/orders", headers=bh, json={
            "items": [{"product_id": product_id, "qty": 2}], "phone": "9876543210", "address": "TEST address",
        }, timeout=5)
        assert order.status_code == 200, order.text
        o = order.json()
        order_id = o["id"]
        assert o["amount"] == 2500 and o["status"] == "payment_pending" and o["ref"].startswith("NERM-ST-")

        other_u, other_email, other_pw = _make_user(["rider"], "storeother")
        try:
            oh = _login(api, other_email, other_pw)
            assert requests.get(f"{api}/store/orders/{order_id}", headers=oh, timeout=5).status_code == 404
        finally:
            sync_db.users.delete_one({"email": other_email})

        up = requests.post(f"{api}/upload", headers=bh, data={"purpose": "payment_proof"}, files={"file": ("proof.png", PNG_1X1, "image/png")}, timeout=10)
        assert up.status_code == 200, up.text
        uploaded = up.json()

        bad_proof = requests.post(f"{api}/store/orders/{order_id}/payment", headers=bh, json={"method": "upi", "utr": "BAD UTR", "proof_path": uploaded["storage_path"]}, timeout=5)
        assert bad_proof.status_code == 400
        submitted = requests.post(f"{api}/store/orders/{order_id}/payment", headers=bh, json={
            "method": "upi", "utr": "999988887777", "proof_path": uploaded["storage_path"], "payer_name": "TEST Payer",
        }, timeout=5)
        assert submitted.status_code == 200, submitted.text
        assert submitted.json()["status"] == "payment_review"

        listed = requests.get(f"{api}/admin/store/orders", headers=ah, params={"status": "payment_review"}, timeout=5)
        assert listed.status_code == 200 and any(x["id"] == order_id for x in listed.json()["orders"])

        low = requests.post(f"{api}/admin/store/orders/{order_id}/decision", headers=ah, json={"approve": True, "received_amount": 1000}, timeout=5)
        assert low.status_code == 400
        ok = requests.post(f"{api}/admin/store/orders/{order_id}/decision", headers=ah, json={"approve": True, "received_amount": 2500}, timeout=5)
        assert ok.status_code == 200, ok.text
        assert ok.json()["status"] == "confirmed" and ok.json()["fulfillment"] == "processing"
        assert sync_db.store_products.find_one({"id": product_id})["stock"] == 1

        shipped = requests.post(f"{api}/admin/store/orders/{order_id}/fulfillment", headers=ah, json={"status": "shipped"}, timeout=5)
        assert shipped.status_code == 200 and shipped.json()["fulfillment"] == "shipped"

        mine = requests.get(f"{api}/store/orders", headers=bh, timeout=5)
        assert mine.status_code == 200 and any(x["id"] == order_id and x["status"] == "confirmed" for x in mine.json()["orders"])
    finally:
        if order_id:
            sync_db.store_orders.delete_many({"id": order_id})
        if product_id:
            sync_db.store_products.delete_many({"id": product_id})
        if uploaded:
            sync_db.files.delete_many({"storage_path": uploaded["storage_path"]})
            with suppress(Exception):
                storage._disk_path(uploaded["storage_path"]).unlink()
        sync_db.users.delete_many({"email": {"$in": [admin_email, buyer_email]}})


def test_live_chat_button_editable_and_toggleable():
    api = _api_base()
    admin, admin_email, admin_pw = _make_user(["super_admin"], "chatadm")
    rider, rider_email, rider_pw = _make_user(["rider"], "chatrider")
    keys = ("live_chat_enabled", "live_chat_title", "live_chat_image", "live_chat_greeting")
    before = {k: (sync_db.settings.find_one({"id": "site"}) or {}).get(k) for k in keys}
    try:
        ah = _login(api, admin_email, admin_pw)
        rh = _login(api, rider_email, rider_pw)
        assert requests.get(f"{api}/chat/me", headers=rh, timeout=5).status_code == 200

        r = requests.put(f"{api}/admin/settings", headers=ah, json={
            "live_chat_enabled": False, "live_chat_title": "Ask NERM",
            "live_chat_greeting": "Hi from Hilik", "live_chat_image": "/hilik-chat.png",
        }, timeout=5)
        assert r.status_code == 200, r.text
        pub = requests.get(f"{api}/public/site", timeout=5).json()["settings"]
        assert pub["live_chat_enabled"] is False and pub["live_chat_title"] == "Ask NERM"
        assert pub["live_chat_greeting"] == "Hi from Hilik" and pub["live_chat_image"] == "/hilik-chat.png"
        assert requests.get(f"{api}/chat/me", headers=rh, timeout=5).status_code == 403
        assert requests.get(f"{api}/chat/stream", headers=rh, timeout=5).status_code == 403
        assert requests.get(f"{api}/chat/me", headers=ah, timeout=5).status_code == 200

        bad = requests.put(f"{api}/admin/settings", headers=ah, json={"live_chat_image": "javascript:alert(1)"}, timeout=5)
        assert bad.status_code == 400

        r = requests.put(f"{api}/admin/settings", headers=ah, json={
            "live_chat_enabled": True, "live_chat_title": before.get("live_chat_title") or "",
            "live_chat_image": before.get("live_chat_image") or "", "live_chat_greeting": before.get("live_chat_greeting") or "",
        }, timeout=5)
        assert r.status_code == 200, r.text
        assert requests.get(f"{api}/chat/me", headers=rh, timeout=5).status_code == 200
    finally:
        sync_db.settings.update_one({"id": "site"}, {"$set": before}, upsert=True)
        sync_db.users.delete_many({"email": {"$in": [admin_email, rider_email]}})
