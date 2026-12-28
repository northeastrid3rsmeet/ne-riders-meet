import json
import os
import re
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
    email = f"test_chat_{uuid.uuid4().hex[:8]}@example.com"
    pw = "Test@12345"
    uid = core.new_id()
    sync_db.users.insert_one({
        "id": uid, "name": name, "email": email, "phone": "9000000000",
        "rider_code": f"TEST-{uuid.uuid4().hex[:8].upper()}",
        "password_hash": core.hash_pw(pw), "roles": roles, "status": "active",
        "token_version": 0, "created_at": core.now_iso(),
    })
    return uid, email, pw


def _login(api, email, pw):
    cap = requests.get(f"{api}/auth/captcha", params={"mode": "text"}, timeout=5).json()
    doc = sync_db.captchas.find_one({"id": cap["captcha_id"]}) or {}
    r = requests.post(f"{api}/auth/login", json={
        "identifier": email, "password": pw, "captcha_id": cap["captcha_id"], "captcha_answer": doc.get("answer"),
    }, timeout=5)
    assert r.status_code == 200, r.text
    return r.json()["token"]


class SseReader:
    def __init__(self, resp):
        self.resp = resp
        self.chunks = resp.iter_content(chunk_size=None)
        self.buffer = ""

    def _events(self):
        blocks = re.split(r"\r?\n\r?\n", self.buffer)
        self.buffer = blocks.pop() or ""
        events = []
        for block in blocks:
            lines = [line[5:].strip() for line in block.splitlines() if line.startswith("data:")]
            if lines:
                events.append(json.loads("\n".join(lines)))
        return events

    def next_event(self, wanted_type=None, predicate=None):
        pending = []
        while True:
            if not pending:
                try:
                    chunk = next(self.chunks)
                except StopIteration:
                    raise AssertionError("chat stream closed before an expected event")
                self.buffer += chunk.decode("utf-8") if isinstance(chunk, bytes) else chunk
                pending.extend(self._events())
                continue
            event = pending.pop(0)
            if (wanted_type is None or event.get("type") == wanted_type) and (predicate is None or predicate(event)):
                return event


def _cleanup(user_ids, thread_ids):
    for tid in thread_ids:
        sync_db.chat_messages.delete_many({"thread_id": tid})
        sync_db.chat_threads.delete_one({"id": tid})
    for uid in user_ids:
        threads = [t["id"] for t in sync_db.chat_threads.find({"user_id": uid}, {"id": 1})]
        for tid in threads:
            sync_db.chat_messages.delete_many({"thread_id": tid})
        sync_db.chat_threads.delete_many({"user_id": uid})
        sync_db.chat_messages.delete_many({"sender_id": uid})
        sync_db.chat_rate_limits.delete_many({"id": {"$regex": f":{re.escape(uid)}:"}})
        sync_db.users.delete_one({"id": uid})


def test_chat_auth_idempotency_delivery_and_replay():
    api = _api_base()
    rider_id, rider_email, rider_pw = _make_user("TEST Chat Rider", [])
    other_id, other_email, other_pw = _make_user("TEST Chat Other", [])
    staff_id, staff_email, staff_pw = _make_user("TEST Chat Moderator", ["registration_admin"])
    thread_ids = []
    streams = []
    try:
        rider_token = _login(api, rider_email, rider_pw)
        other_token = _login(api, other_email, other_pw)
        staff_token = _login(api, staff_email, staff_pw)
        rider_h = {"Authorization": f"Bearer {rider_token}"}
        other_h = {"Authorization": f"Bearer {other_token}"}
        staff_h = {"Authorization": f"Bearer {staff_token}"}

        assert requests.get(f"{api}/chat/me", timeout=5).status_code == 401
        assert requests.get(f"{api}/chat/stream", timeout=5).status_code == 401

        me = requests.get(f"{api}/chat/me", headers=rider_h, timeout=5)
        assert me.status_code == 200, me.text
        rider_thread = me.json()["thread"]
        thread_ids.append(rider_thread["id"])
        assert me.json()["is_staff"] is False
        assert me.json()["v"] == 1

        staff_me = requests.get(f"{api}/chat/me", headers=staff_h, timeout=5)
        assert staff_me.status_code == 200
        assert staff_me.json()["is_staff"] is True

        client_id = f"test-{uuid.uuid4().hex}"
        payload = {"client_msg_id": client_id, "body": "Hello NERM team, booking question"}
        sent = requests.post(f"{api}/chat/threads/{rider_thread['id']}/messages", headers=rider_h, json=payload, timeout=5)
        assert sent.status_code == 200, sent.text
        first = sent.json()["message"]
        assert first["seq"] > 0 and first["sender_kind"] == "rider"
        assert sent.json()["deduplicated"] is False

        dup = requests.post(f"{api}/chat/threads/{rider_thread['id']}/messages", headers=rider_h, json=payload, timeout=5)
        assert dup.status_code == 200, dup.text
        assert dup.json()["deduplicated"] is True
        assert dup.json()["message"]["id"] == first["id"]
        assert sync_db.chat_messages.count_documents({"thread_id": rider_thread["id"], "client_msg_id": client_id}) == 1
        assert len(list(sync_db.chat_messages.find({"thread_id": rider_thread["id"]}))) == 1

        cross = requests.get(f"{api}/chat/threads/{rider_thread['id']}/messages", headers=other_h, timeout=5)
        assert cross.status_code == 404

        rider_stream = requests.get(f"{api}/chat/stream", headers=rider_h, params={"since": 0}, stream=True, timeout=(5, 12))
        staff_stream = requests.get(f"{api}/chat/stream", headers=staff_h, params={"since": first["seq"]}, stream=True, timeout=(5, 12))
        streams.extend([rider_stream, staff_stream])
        assert rider_stream.status_code == 200 and staff_stream.status_code == 200
        rider_reader = SseReader(rider_stream)
        staff_reader = SseReader(staff_stream)
        rider_ready = rider_reader.next_event("ready")
        staff_ready = staff_reader.next_event("ready")
        assert rider_ready["v"] == 1 and staff_ready["v"] == 1
        assert rider_ready["data"]["is_staff"] is False and staff_ready["data"]["is_staff"] is True

        followup = requests.post(
            f"{api}/chat/threads/{rider_thread['id']}/messages",
            headers=rider_h,
            json={"client_msg_id": f"rider-{uuid.uuid4().hex}", "body": "Also need help with the slot."},
            timeout=5,
        )
        assert followup.status_code == 200, followup.text
        followup_msg = followup.json()["message"]

        started = time.monotonic()
        staff_received = staff_reader.next_event("message.created", lambda e: e["data"]["message"]["id"] == followup_msg["id"])
        assert time.monotonic() - started < 1.5
        assert staff_received["data"]["message"]["sender_kind"] == "rider"
        assert staff_received["data"]["message"]["body"] == "Also need help with the slot."

        reply = requests.post(
            f"{api}/chat/threads/{rider_thread['id']}/messages",
            headers=staff_h,
            json={"client_msg_id": f"staff-{uuid.uuid4().hex}", "body": "Hi! We can help with that."},
            timeout=5,
        )
        assert reply.status_code == 200, reply.text
        reply_msg = reply.json()["message"]
        assert reply_msg["sender_kind"] == "staff"

        started = time.monotonic()
        received = rider_reader.next_event("message.created", lambda e: e["data"]["message"]["id"] == reply_msg["id"])
        assert time.monotonic() - started < 1.5
        assert received["v"] == 1 and isinstance(received["ts"], str) and received["id"]
        assert received["data"]["message"]["body"] == "Hi! We can help with that."
        assert received["data"]["message"]["seq"] == reply_msg["seq"]

        for stream in streams:
            stream.close()
        streams.clear()

        replay = requests.get(f"{api}/chat/stream", headers=rider_h, params={"since": first["seq"]}, stream=True, timeout=(5, 12))
        streams.append(replay)
        replay_reader = SseReader(replay)
        replayed_followup = replay_reader.next_event("message.created")
        replayed_reply = replay_reader.next_event("message.created")
        assert replayed_followup["data"]["message"]["id"] == followup_msg["id"]
        assert replayed_reply["data"]["message"]["id"] == reply_msg["id"]
        assert replayed_followup["seq"] < replayed_reply["seq"]
        ready = replay_reader.next_event("ready")
        assert ready["data"]["cursor"] >= reply_msg["seq"]

        events = requests.get(f"{api}/chat/events", headers=rider_h, params={"since": first["seq"]}, timeout=5)
        assert events.status_code == 200
        assert [e["data"]["message"]["id"] for e in events.json()["events"]] == [followup_msg["id"], reply_msg["id"]]
    finally:
        for stream in streams:
            try:
                stream.close()
            except Exception:
                pass
        _cleanup([rider_id, other_id, staff_id], thread_ids)
