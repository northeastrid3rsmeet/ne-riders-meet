import json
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
    email = f"test_identity_{uuid.uuid4().hex[:8]}@example.com"
    pw = "Test@12345"
    user = {
        "id": core.new_id(), "name": "TEST Identity Admin", "email": email, "phone": "9000000000",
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


def test_identity_settings_saved_validated_and_public():
    api = _api_base()
    r, uid = _login_admin(api)
    original = {}
    token = None
    try:
        assert r.status_code == 200, r.text
        token = r.json()["token"]
        h = {"Authorization": f"Bearer {token}"}

        before = requests.get(f"{api}/admin/settings", headers=h, timeout=5)
        assert before.status_code == 200
        original = before.json()

        bad = requests.put(f"{api}/admin/settings", headers=h, json={"identity_brands": '[{"role":"no name"}]'}, timeout=5)
        assert bad.status_code == 400

        cards = json.dumps([
            {"name": "TEST Brand One", "role": "Event", "description": "Test card", "logo": "https://example.com/a.png"},
            {"name": "TEST Brand Two", "role": "Alliance", "description": "Second", "logo": ""},
        ])
        saved = requests.put(f"{api}/admin/settings", headers=h, json={
            "identity_badge": "Test badge", "identity_title": "Test title", "identity_text": "Test paragraph",
            "identity_brands": cards,
        }, timeout=5)
        assert saved.status_code == 200, saved.text
        body = saved.json()
        assert body["identity_title"] == "Test title"
        assert json.loads(body["identity_brands"])[0]["name"] == "TEST Brand One"

        public = requests.get(f"{api}/public/site", timeout=5).json()["settings"]
        assert public["identity_badge"] == "Test badge"
        assert public["identity_title"] == "Test title"
        assert public["identity_text"] == "Test paragraph"
        assert len(json.loads(public["identity_brands"])) == 2
    finally:
        if token and original:
            requests.put(f"{api}/admin/settings", headers={"Authorization": f"Bearer {token}"}, json={
                k: original[k] for k in ("identity_badge", "identity_title", "identity_text", "identity_brands")
                if k in original
            }, timeout=5)
        sync_db.users.delete_one({"id": uid})
