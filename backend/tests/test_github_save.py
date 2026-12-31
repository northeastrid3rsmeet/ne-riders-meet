import asyncio
import base64
import json
import os
import uuid

import httpx
import pytest
import requests
from pymongo import MongoClient

import core
import routes_github as gh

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


def test_blob_sha_matches_git_and_secret_files_are_skipped():
    assert gh._git_blob_sha(b"hello\n") == "ce013625030ba8dba906f756967f9e9ca394464a"
    assert gh._is_secret("backend/.env")
    assert gh._is_secret("backend/.env.production.local")
    assert gh._is_secret(".git-credentials")
    assert gh._is_secret("frames/tokens.txt")
    assert not gh._is_secret("backend/.env.example")
    files = {rel for rel, _, _ in gh._collect_files()}
    assert "backend/server.py" in files
    assert "frontend/src/pages/admin/AdminDownloads.jsx" in files
    assert "backend/.env.example" in files
    assert not any(rel.startswith(("downloads/", "backend/uploads/", "frontend/build/")) for rel in files)
    assert not any(gh._is_secret(rel) for rel in files)


def test_save_commits_only_changed_files_against_fake_github_api():
    calls = []
    remote_files = {
        "changed.txt": {"sha": gh._git_blob_sha(b"old"), "mode": "100644", "type": "blob"},
        "same.txt": {"sha": gh._git_blob_sha(b"same"), "mode": "100644", "type": "blob"},
    }
    local = [("changed.txt", b"new", "100644"), ("same.txt", b"same", "100644"), ("added.txt", b"add", "100644")]
    uploaded = []

    def handler(request: httpx.Request):
        calls.append((request.method, request.url.path))
        p = request.url.path
        if request.method == "GET" and p.endswith("/git/ref/heads/main"):
            return httpx.Response(200, json={"object": {"sha": "head1"}})
        if request.method == "GET" and p.endswith("/git/commits/head1"):
            return httpx.Response(200, json={"tree": {"sha": "tree1"}})
        if request.method == "GET" and p.endswith("/git/trees/tree1"):
            return httpx.Response(200, json={"tree": [{"path": k, **v} for k, v in remote_files.items()], "truncated": False})
        if request.method == "POST" and p.endswith("/git/blobs"):
            body = json.loads(request.content)
            data = base64.b64decode(body["content"])
            uploaded.append(data)
            return httpx.Response(201, json={"sha": gh._git_blob_sha(data)})
        if request.method == "POST" and p.endswith("/git/trees"):
            body = json.loads(request.content)
            assert body["base_tree"] == "tree1"
            names = sorted(e["path"] for e in body["tree"])
            assert names == ["added.txt", "changed.txt"], names
            return httpx.Response(201, json={"sha": "tree2"})
        if request.method == "POST" and p.endswith("/git/commits"):
            body = json.loads(request.content)
            assert body["tree"] == "tree2" and body["parents"] == ["head1"]
            return httpx.Response(201, json={"sha": "commit2", "html_url": "https://github.com/acme/site/commit/commit2"})
        if request.method == "PATCH" and p.endswith("/git/refs/heads/main"):
            body = json.loads(request.content)
            assert body == {"sha": "commit2", "force": False}
            return httpx.Response(200, json={"object": {"sha": "commit2"}})
        raise AssertionError(f"unexpected GitHub call {request.method} {request.url}")

    orig = gh._collect_files
    gh._collect_files = lambda: local
    try:
        async def run():
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                return await gh._save("tok", "acme/site", "main", "Update website", {"id": "u1"}, client)
        result = asyncio.run(run())
    finally:
        gh._collect_files = orig

    assert result["changed_files"] == 2
    assert result["up_to_date"] is False
    assert result["commit_sha"] == "commit2"
    assert result["commit_url"].endswith("/commit/commit2")
    assert sorted(uploaded) == [b"add", b"new"]


def test_github_endpoints_require_admin_and_validate_message():
    api = _api_base()
    assert requests.get(f"{api}/admin/github/status", timeout=5).status_code in (401, 403)
    assert requests.post(f"{api}/admin/github/save", json={}, timeout=5).status_code in (401, 403)

    email = f"test_github_{uuid.uuid4().hex[:8]}@example.com"
    pw = "Test@12345"
    uid = core.new_id()
    sync_db.users.insert_one({
        "id": uid, "name": "TEST GitHub Admin", "email": email, "phone": "9000000000",
        "password_hash": core.hash_pw(pw), "roles": ["super_admin"], "status": "active", "token_version": 0,
        "created_at": core.now_iso(),
    })
    try:
        cap = requests.get(f"{api}/auth/captcha", params={"mode": "text"}, timeout=5).json()
        doc = sync_db.captchas.find_one({"id": cap["captcha_id"]}) or {}
        r = requests.post(f"{api}/auth/login", json={
            "identifier": email, "password": pw, "captcha_id": cap["captcha_id"], "captcha_answer": doc.get("answer"),
        }, timeout=5)
        assert r.status_code == 200, r.text
        h = {"Authorization": f"Bearer {r.json()['token']}"}

        st = requests.get(f"{api}/admin/github/status", headers=h, timeout=15)
        assert st.status_code == 200, st.text
        data = st.json()
        for key in ("configured", "error", "repo", "branch", "last_save"):
            assert key in data
        assert isinstance(data["configured"], bool)
        assert data["branch"]

        long_msg = "x" * 201
        bad = requests.post(f"{api}/admin/github/save", headers=h, json={"message": long_msg}, timeout=15)
        assert bad.status_code == 400, bad.text
    finally:
        sync_db.users.delete_one({"id": uid})
