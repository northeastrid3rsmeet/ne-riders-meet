import os
import uuid

import requests
from pymongo import MongoClient

import core

sync_db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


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


def _login_admin(api):
    email = f"test_gallery_{uuid.uuid4().hex[:8]}@example.com"
    pw = "Test@12345"
    user = {
        "id": core.new_id(), "name": "TEST Gallery Admin", "email": email, "phone": "9000000001",
        "password_hash": core.hash_pw(pw), "roles": ["super_admin"], "status": "active", "token_version": 0,
        "created_at": core.now_iso(),
    }
    sync_db.users.insert_one(user)
    cap = requests.get(f"{api}/auth/captcha", params={"mode": "text"}, timeout=5).json()
    doc = sync_db.captchas.find_one({"id": cap["captcha_id"]}) or {}
    r = requests.post(f"{api}/auth/login", json={
        "identifier": email, "password": pw, "captcha_id": cap["captcha_id"], "captcha_answer": doc.get("answer"),
    }, timeout=5)
    return r, user["id"]


def test_gallery_seeded_and_crud():
    api = _api_base()
    r, uid = _login_admin(api)
    created_id = None
    try:
        assert r.status_code == 200, r.text
        h = {"Authorization": f"Bearer {r.json()['token']}"}

        public = requests.get(f"{api}/gallery", timeout=5)
        assert public.status_code == 200
        items = public.json()
        assert len(items) >= 20
        assert {it["media_type"] for it in items} == {"image", "video"}
        assert all(it["media_path"].startswith("/gallery/") for it in items)

        bad = requests.post(f"{api}/admin/gallery", headers=h, json={
            "title": "TEST bad", "media_type": "image", "media_path": "javascript:alert(1)",
        }, timeout=5)
        assert bad.status_code == 400

        payload = {"title": "TEST Gallery Item", "caption": "Temporary test caption", "date": "1 Jan 2027",
                   "media_type": "image", "media_path": "/gallery/13397fd9811f4fff9c35ada123c21a78.jpg",
                   "published": True, "sort": 999}
        created = requests.post(f"{api}/admin/gallery", headers=h, json=payload, timeout=5)
        assert created.status_code == 201, created.text
        created_id = created.json()["id"]

        shown = requests.get(f"{api}/gallery", timeout=5).json()
        assert any(it["id"] == created_id and it["title"] == "TEST Gallery Item" for it in shown)

        payload.update({"title": "TEST Gallery Item Updated", "published": False})
        updated = requests.put(f"{api}/admin/gallery/{created_id}", headers=h, json=payload, timeout=5)
        assert updated.status_code == 200
        assert updated.json()["title"] == "TEST Gallery Item Updated"

        hidden = requests.get(f"{api}/gallery", timeout=5).json()
        assert all(it["id"] != created_id for it in hidden)
        admin_list = requests.get(f"{api}/admin/gallery", headers=h, timeout=5).json()
        assert any(it["id"] == created_id for it in admin_list)

        deleted = requests.delete(f"{api}/admin/gallery/{created_id}", headers=h, timeout=5)
        assert deleted.status_code == 200
        created_id = None
    finally:
        if created_id:
            sync_db.gallery.delete_one({"id": created_id})
        sync_db.users.delete_one({"id": uid})


def test_sponsor_enquiry_validated_and_listed():
    api = _api_base()
    r, uid = _login_admin(api)
    lead_ids = []
    try:
        assert r.status_code == 200, r.text
        h = {"Authorization": f"Bearer {r.json()['token']}"}

        bad_email = requests.post(f"{api}/sponsor-enquiry", json={
            "company_name": "TEST Sponsor Co", "contact_person": "Test Person", "email": "not-an-email",
            "phone": "9876543210", "interest": "Gold Sponsor",
        }, timeout=5)
        assert bad_email.status_code == 400

        bad_phone = requests.post(f"{api}/sponsor-enquiry", json={
            "company_name": "TEST Sponsor Co", "contact_person": "Test Person", "email": "test@example.com",
            "phone": "12345", "interest": "Gold Sponsor",
        }, timeout=5)
        assert bad_phone.status_code == 400

        bad_interest = requests.post(f"{api}/sponsor-enquiry", json={
            "company_name": "TEST Sponsor Co", "contact_person": "Test Person", "email": "test@example.com",
            "phone": "9876543210", "interest": "Free money",
        }, timeout=5)
        assert bad_interest.status_code == 400

        ok = requests.post(f"{api}/sponsor-enquiry", json={
            "company_name": "TEST Sponsor Co", "contact_person": "Test Person", "email": "TEST.Sponsor@Example.com",
            "phone": "+91 98765 43210", "interest": "Gold Sponsor", "website": "https://example.com",
            "message": "Temporary test enquiry",
        }, timeout=5)
        assert ok.status_code == 201, ok.text
        lead_ids.append(ok.json()["id"])

        leads = requests.get(f"{api}/admin/sponsor-leads", headers=h, timeout=5)
        assert leads.status_code == 200
        found = [l for l in leads.json() if l["id"] == lead_ids[0]]
        assert len(found) == 1
        assert found[0]["email"] == "test.sponsor@example.com"
        assert found[0]["phone"] == "+919876543210"
    finally:
        for i in lead_ids:
            sync_db.sponsor_leads.delete_one({"id": i})
        sync_db.users.delete_one({"id": uid})
