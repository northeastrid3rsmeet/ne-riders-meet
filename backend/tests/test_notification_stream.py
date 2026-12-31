import json
import os
import re
import threading
import time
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


def _make_user(name, roles):
    uid = core.new_id()
    doc = {
        "id": uid, "name": name, "email": f"test_notif_{uuid.uuid4().hex[:8]}@example.com",
        "phone": "9000000000", "rider_code": f"TN-{uuid.uuid4().hex[:8].upper()}",
        "password_hash": core.hash_pw("Test@12345"), "roles": roles, "status": "active",
        "token_version": 0, "created_at": core.now_iso(),
    }
    sync_db.users.insert_one(doc)
    return doc, {"Authorization": f"Bearer {core.make_token(doc)}"}


def _read_events(resp, out, stop, limit=None):
    buffer = ""
    try:
        for chunk in resp.iter_content(chunk_size=None):
            if stop.is_set():
                break
            buffer += chunk.decode("utf-8") if isinstance(chunk, bytes) else chunk
            blocks = re.split(r"\r?\n\r?\n", buffer)
            buffer = blocks.pop() or ""
            for block in blocks:
                lines = [line[5:].strip() for line in block.splitlines() if line.startswith("data:")]
                if not lines:
                    continue
                event = json.loads("\n".join(lines))
                out.append((time.time(), event))
                if limit and event.get("type") == "notification":
                    limit -= 1
                    if limit == 0:
                        return
    except Exception:
        pass


def _open_stream(api, headers, since=None, after_id=None, limit=None):
    params = {}
    if since:
        params = {"since": since, "after_id": after_id or ""}
    resp = requests.get(f"{api}/me/notifications/stream", headers=headers, params=params, stream=True, timeout=(3, 12))
    out, stop = [], threading.Event()
    thread = threading.Thread(target=_read_events, args=(resp, out, stop, limit), daemon=True)
    thread.start()
    return resp, out, stop, thread


def _wait_for(out, kind, timeout=5):
    deadline = time.time() + timeout
    while time.time() < deadline:
        for ts, event in list(out):
            if event.get("type") == kind:
                return ts, event
        time.sleep(0.05)
    raise AssertionError(f"timed out waiting for {kind}: {out}")


def test_approval_and_sos_notifications_deliver_and_replay():
    api = _api_base()
    rider, rider_h = _make_user("Notif Rider", [])
    admin, admin_h = _make_user("Notif Admin", ["super_admin", "registration_admin"])
    book_id = f"test-notif-book-{uuid.uuid4().hex[:8]}"
    reg_id = f"test-notif-reg-{uuid.uuid4().hex[:8]}"
    now = core.now_iso()
    sync_db.bookings.insert_one({"id": book_id, "ref": "TESTNOTIF", "created_by": rider["id"], "status": "PENDING_VERIFICATION",
                                 "event_id": "test-event", "created_at": now, "registrations": [reg_id]})
    sync_db.registrations.insert_one({"id": reg_id, "booking_id": book_id, "rider_id": rider["id"], "rider_name": rider["name"],
                                      "rider_code": rider["rider_code"], "status": "PENDING_VERIFICATION", "event_id": "test-event",
                                      "reg_code": "TESTNTF", "category": "national", "created_at": now})
    sos_ids = []
    try:
        resp, rider_out, stop, _ = _open_stream(api, rider_h, limit=1)
        _wait_for(rider_out, "ready")
        sent = time.time()
        r = requests.post(f"{api}/admin/registrations/{reg_id}/decision", headers=admin_h,
                          json={"decision": "approve", "remarks": ""}, timeout=10)
        assert r.status_code == 200, r.text
        arrived, event = _wait_for(rider_out, "notification", timeout=3)
        assert arrived - sent < 1.5, f"approval notification took {arrived - sent:.2f}s"
        assert event["v"] == 1 and event["data"]["user_id"] == rider["id"]
        assert event["data"]["kind"] == "registration"
        cursor_at, cursor_id = event["ts"], event["id"]
        stop.set()
        resp.close()

        admin_resp, admin_out, admin_stop, _ = _open_stream(api, admin_h)
        _wait_for(admin_out, "ready")
        sent = time.time()
        rs = requests.post(f"{api}/sos", headers=rider_h, json={"lat": 27.0, "lon": 93.0, "message": "test sos"}, timeout=10)
        assert rs.status_code == 200, rs.text
        sos_ids.append(rs.json()["id"])
        arrived, event = _wait_for(admin_out, "notification", timeout=3)
        assert arrived - sent < 1.5, f"SOS alert took {arrived - sent:.2f}s"
        assert event["data"]["kind"] == "sos" and event["data"]["user_id"] == admin["id"]
        admin_stop.set()
        admin_resp.close()

        sync_db.registrations.update_one({"id": reg_id}, {"$set": {"status": "PENDING_VERIFICATION"}})
        rr = requests.post(f"{api}/admin/registrations/{reg_id}/decision", headers=admin_h,
                           json={"decision": "needs_info", "remarks": "Add licence"}, timeout=10)
        assert rr.status_code == 200, rr.text
        replay_resp, replay_out, replay_stop, _ = _open_stream(api, rider_h, since=cursor_at, after_id=cursor_id, limit=1)
        _, event = _wait_for(replay_out, "notification", timeout=4)
        assert "Add licence" in event["data"]["text"]
        replay_stop.set()
        replay_resp.close()
    finally:
        sync_db.users.delete_many({"id": {"$in": [rider["id"], admin["id"]]}})
        sync_db.notifications.delete_many({"user_id": {"$in": [rider["id"], admin["id"]]}})
        sync_db.sos.delete_many({"id": {"$in": sos_ids}})
        sync_db.registrations.delete_one({"id": reg_id})
        sync_db.bookings.delete_one({"id": book_id})
        sync_db.audit.delete_many({"actor_id": {"$in": [rider["id"], admin["id"]]}})


def test_notification_stream_connection_limit_and_cleanup():
    api = _api_base()
    user, headers = _make_user("Notif Limit", [])
    held = []
    try:
        from routes_community import MAX_NOTIF_STREAM_PER_USER
        for _ in range(MAX_NOTIF_STREAM_PER_USER):
            resp, out, stop, _ = _open_stream(api, headers)
            _wait_for(out, "ready")
            held.append((resp, stop))
        resp, out, stop, _ = _open_stream(api, headers)
        try:
            _, event = _wait_for(out, "error", timeout=4)
            assert event["data"]["code"] == "connection_limit"
        finally:
            stop.set()
            resp.close()
        for resp, stop in held:
            stop.set()
            resp.close()
        time.sleep(0.8)
        assert requests.get(f"{api}/health", timeout=5).status_code == 200
    finally:
        for resp, stop in held:
            stop.set()
            resp.close()
        sync_db.users.delete_one({"id": user["id"]})
        sync_db.notifications.delete_many({"user_id": user["id"]})
