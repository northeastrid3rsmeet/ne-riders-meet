import asyncio
from contextlib import suppress
import json
import logging
import time
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from pymongo import ASCENDING, DESCENDING, IndexModel, ReturnDocument
from pymongo.errors import DuplicateKeyError

from core import current_user, db, has_role, new_id, next_seq, now, now_iso

router = APIRouter(prefix="/api")
logger = logging.getLogger(__name__)

NO_ID = {"_id": 0}
PROTOCOL_VERSION = 1
CHAT_STAFF_ROLES = ("registration_admin", "state_spoc", "club_moderator", "coordinator", "live_chat_support")
MAX_BODY_LEN = 2000
MAX_MESSAGE_PREVIEW = 160
MESSAGE_RATE_LIMIT = 20
MESSAGE_RATE_WINDOW = 10
MAX_TOTAL_CONNECTIONS = 500
MAX_CONNECTIONS_PER_USER = 5
MAX_CLIENT_QUEUE = 100
MAX_REPLAY_EVENTS = 400
POLL_LOOKBACK = 200
POLL_INTERVAL = 0.5
HEARTBEAT_SECONDS = 15


CHAT_DEFAULT_TITLE = "Chat with Hilik"
CHAT_DEFAULT_IMAGE = "/hilik-chat.png"
CHAT_DEFAULT_GREETING = "Hey! I'm Hilik from the NERM team. Ask us anything about registration, clubs, rides or payments."


def chat_is_staff(user: dict) -> bool:
    return has_role(user, *CHAT_STAFF_ROLES)


async def chat_settings() -> dict:
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "live_chat_enabled": 1, "live_chat_title": 1,
                                                     "live_chat_image": 1, "live_chat_greeting": 1}) or {}
    return {
        "enabled": s.get("live_chat_enabled") is not False,
        "title": str(s.get("live_chat_title") or "").strip() or CHAT_DEFAULT_TITLE,
        "image": str(s.get("live_chat_image") or "").strip() or CHAT_DEFAULT_IMAGE,
        "greeting": str(s.get("live_chat_greeting") or "").strip() or CHAT_DEFAULT_GREETING,
    }


async def require_chat_enabled(user: dict) -> None:
    if chat_is_staff(user):
        return
    if not (await chat_settings())["enabled"]:
        raise HTTPException(403, "Live chat is currently turned off")


def _envelope(event_type: str, data: dict, *, seq: int | None = None, event_id: str | None = None) -> dict:
    return {
        "v": PROTOCOL_VERSION,
        "type": event_type,
        "id": event_id or new_id(),
        "ts": now_iso(),
        "seq": seq,
        "data": data,
    }


def _sse(event: dict) -> str:
    return f"id: {event['id']}\nevent: {event['type']}\ndata: {json.dumps(event, ensure_ascii=False)}\n\n"


async def _current_max_seq() -> int:
    doc = await db.chat_messages.find_one({}, {"seq": 1}, sort=[("seq", DESCENDING)])
    return int(doc.get("seq") or 0) if doc else 0


async def ensure_chat_indexes() -> None:
    specs = {
        "chat_threads": [
            IndexModel([("id", ASCENDING)], name="chat_thread_id", unique=True),
            IndexModel([("user_id", ASCENDING)], name="chat_thread_user", unique=True),
            IndexModel([("updated_at", DESCENDING)], name="chat_thread_updated"),
        ],
        "chat_messages": [
            IndexModel([("id", ASCENDING)], name="chat_message_id", unique=True),
            IndexModel([("seq", ASCENDING)], name="chat_message_seq", unique=True),
            IndexModel([("thread_id", ASCENDING), ("client_msg_id", ASCENDING)], name="chat_message_client", unique=True),
            IndexModel([("thread_id", ASCENDING), ("seq", ASCENDING)], name="chat_message_thread_seq"),
        ],
        "chat_rate_limits": [
            IndexModel([("id", ASCENDING)], name="chat_rate_id", unique=True),
            IndexModel([("expires_at", ASCENDING)], name="chat_rate_ttl", expireAfterSeconds=0),
        ],
    }
    for collection, models in specs.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logger.warning("chat index %s.%s: %s", collection, model.document["name"], exc)


async def get_or_create_thread(user: dict) -> dict:
    thread = await db.chat_threads.find_one({"user_id": user["id"]}, NO_ID)
    if thread:
        return thread
    ts = now_iso()
    thread = {
        "id": new_id(),
        "user_id": user["id"],
        "user_name": user.get("name") or "Rider",
        "user_email": user.get("email") or "",
        "user_rider_code": user.get("rider_code") or "",
        "status": "open",
        "created_at": ts,
        "updated_at": ts,
        "last_message_at": None,
        "last_message": "",
        "last_sender_id": None,
        "last_sender_name": "",
        "last_sender_kind": "",
        "last_seq": 0,
        "user_last_read_seq": 0,
        "staff_last_read_seq": 0,
    }
    try:
        await db.chat_threads.insert_one({**thread})
    except DuplicateKeyError:
        thread = await db.chat_threads.find_one({"user_id": user["id"]}, NO_ID)
    return thread


def thread_base(thread: dict) -> dict:
    return {
        "id": thread["id"],
        "user_id": thread.get("user_id"),
        "user_name": thread.get("user_name") or "Rider",
        "user_rider_code": thread.get("user_rider_code") or "",
        "status": thread.get("status") or "open",
        "created_at": thread.get("created_at"),
        "updated_at": thread.get("updated_at"),
        "last_message_at": thread.get("last_message_at"),
        "last_message": thread.get("last_message") or "",
        "last_sender_kind": thread.get("last_sender_kind") or "",
        "last_sender_name": thread.get("last_sender_name") or "",
        "last_seq": int(thread.get("last_seq") or 0),
        "user_last_read_seq": int(thread.get("user_last_read_seq") or 0),
        "staff_last_read_seq": int(thread.get("staff_last_read_seq") or 0),
    }


def thread_view(thread: dict, viewer_is_staff: bool) -> dict:
    out = thread_base(thread)
    last_seq = out["last_seq"]
    last_kind = out["last_sender_kind"]
    if viewer_is_staff:
        out["unread"] = 1 if last_kind == "rider" and last_seq > out["staff_last_read_seq"] else 0
        out["user_email"] = thread.get("user_email") or ""
    else:
        out["unread"] = 1 if last_kind == "staff" and last_seq > out["user_last_read_seq"] else 0
    return out


def message_event(message: dict, thread: dict | None) -> dict:
    data = {"message": message}
    if thread:
        data["thread"] = thread_base(thread)
    return _envelope("message.created", data, seq=int(message["seq"]), event_id=f"msg-{message['id']}")


async def _accessible_thread(thread_id: str, user: dict) -> dict:
    thread = await db.chat_threads.find_one({"id": thread_id}, NO_ID)
    if not thread or (not chat_is_staff(user) and thread.get("user_id") != user["id"]):
        raise HTTPException(404, "Conversation not found")
    return thread


async def _thread_is_visible(thread_id: str, user_id: str, is_staff: bool) -> bool:
    if is_staff:
        return True
    return bool(await db.chat_threads.find_one({"id": thread_id, "user_id": user_id}, {"_id": 1}))


async def _enforce_rate(user_id: str, action: str, limit: int, window_seconds: int) -> None:
    bucket = int(time.time() // window_seconds)
    key = f"{action}:{user_id}:{bucket}"
    payload = {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": now() + timedelta(seconds=window_seconds * 2)}}
    doc = None
    for _ in range(2):
        try:
            doc = await db.chat_rate_limits.find_one_and_update(
                {"id": key}, payload, upsert=True, return_document=ReturnDocument.AFTER
            )
            break
        except DuplicateKeyError:
            continue
    if doc and doc.get("count", 0) > limit:
        raise HTTPException(429, "Too many requests, please slow down")


class ChatMessageIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    client_msg_id: str = Field(min_length=8, max_length=100, pattern=r"^[A-Za-z0-9_.:-]+$")
    body: str = Field(min_length=1, max_length=MAX_BODY_LEN)


class ChatReadIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    seq: int | None = Field(default=None, ge=0)


class ChatConnection:
    def __init__(self, user: dict, since: int):
        self.id = new_id()
        self.user = user
        self.user_id = user["id"]
        self.is_staff = chat_is_staff(user)
        self.thread_id: str | None = None
        self.since_floor = max(0, since)
        self.cursor = max(0, since)
        self.ready = False
        self.closed = False
        self.overflow = False
        self.delivered: dict[str, None] = {}
        self.queue: asyncio.Queue = asyncio.Queue(maxsize=MAX_CLIENT_QUEUE)

    def can_see(self, message: dict) -> bool:
        return self.is_staff or message.get("thread_id") == self.thread_id

    def mark_delivered(self, event_id: str) -> bool:
        if event_id in self.delivered:
            return False
        self.delivered[event_id] = None
        while len(self.delivered) > 4000:
            self.delivered.pop(next(iter(self.delivered)))
        return True

    def enqueue(self, event: dict) -> None:
        if self.closed:
            return
        try:
            self.queue.put_nowait(event)
        except asyncio.QueueFull:
            self.overflow = True


class ChatHub:
    def __init__(self):
        self.connections: dict[str, ChatConnection] = {}
        self.hub_cursor = 0
        self.initialized = False
        self.poll_task: asyncio.Task | None = None

    def counts(self) -> dict:
        return {"total": len(self.connections), "users": len({c.user_id for c in self.connections.values()})}

    async def register(self, conn: ChatConnection) -> bool:
        if len(self.connections) >= MAX_TOTAL_CONNECTIONS:
            return False
        if sum(1 for c in self.connections.values() if c.user_id == conn.user_id) >= MAX_CONNECTIONS_PER_USER:
            return False
        if not self.initialized:
            self.hub_cursor = await _current_max_seq()
            self.initialized = True
        self.connections[conn.id] = conn
        if self.poll_task is None or self.poll_task.done():
            self.poll_task = asyncio.create_task(self._poll_loop())
        return True

    def unregister(self, conn: ChatConnection) -> None:
        conn.closed = True
        self.connections.pop(conn.id, None)

    async def bootstrap(self, conn: ChatConnection) -> tuple[list[dict], dict, bool]:
        if not conn.is_staff:
            thread = await get_or_create_thread(conn.user)
            conn.thread_id = thread["id"]
        global_max = await _current_max_seq()
        since = min(conn.since_floor, global_max)
        query = {"seq": {"$gt": since, "$lte": global_max}}
        if not conn.is_staff:
            query["thread_id"] = conn.thread_id
        total = await db.chat_messages.count_documents(query)
        truncated = total > MAX_REPLAY_EVENTS
        if truncated:
            messages = await db.chat_messages.find(query, NO_ID).sort("seq", DESCENDING).limit(MAX_REPLAY_EVENTS).to_list(MAX_REPLAY_EVENTS)
            messages.reverse()
        else:
            messages = await db.chat_messages.find(query, NO_ID).sort("seq", ASCENDING).limit(MAX_REPLAY_EVENTS).to_list(MAX_REPLAY_EVENTS)
        thread_ids = list({m["thread_id"] for m in messages})
        threads = {}
        if thread_ids:
            async for t in db.chat_threads.find({"id": {"$in": thread_ids}}, NO_ID):
                threads[t["id"]] = t
        events = []
        for message in messages:
            event = message_event(message, threads.get(message["thread_id"]))
            conn.mark_delivered(event["id"])
            events.append(event)
        conn.cursor = max(conn.since_floor, global_max)
        conn.ready = True
        ready = _envelope("ready", {
            "cursor": conn.cursor,
            "is_staff": conn.is_staff,
            "thread_id": conn.thread_id,
            "user_id": conn.user_id,
            "heartbeat_seconds": HEARTBEAT_SECONDS,
            "protocol_version": PROTOCOL_VERSION,
        })
        return events, ready, truncated

    async def resume(self, conn: ChatConnection, since: int) -> tuple[list[dict], bool]:
        since = max(0, since)
        global_max = await _current_max_seq()
        query = {"seq": {"$gt": min(since, global_max), "$lte": global_max}}
        if not conn.is_staff:
            query["thread_id"] = conn.thread_id
        total = await db.chat_messages.count_documents(query)
        truncated = total > MAX_REPLAY_EVENTS
        if truncated:
            messages = await db.chat_messages.find(query, NO_ID).sort("seq", DESCENDING).limit(MAX_REPLAY_EVENTS).to_list(MAX_REPLAY_EVENTS)
            messages.reverse()
        else:
            messages = await db.chat_messages.find(query, NO_ID).sort("seq", ASCENDING).limit(MAX_REPLAY_EVENTS).to_list(MAX_REPLAY_EVENTS)
        thread_ids = list({m["thread_id"] for m in messages})
        threads = {}
        if thread_ids:
            async for t in db.chat_threads.find({"id": {"$in": thread_ids}}, NO_ID):
                threads[t["id"]] = t
        events = []
        for message in messages:
            event = message_event(message, threads.get(message["thread_id"]))
            if conn.mark_delivered(event["id"]):
                events.append(event)
        conn.since_floor = min(conn.since_floor, since)
        conn.cursor = max(conn.cursor, global_max)
        return events, truncated

    def _fanout_message(self, message: dict, thread: dict | None) -> None:
        event = message_event(message, thread)
        for conn in list(self.connections.values()):
            if not conn.ready or conn.closed or not conn.can_see(message):
                continue
            if message["seq"] <= conn.since_floor:
                continue
            if conn.mark_delivered(event["id"]):
                conn.enqueue(event)

    async def publish_message(self, message: dict, thread: dict | None) -> None:
        self._fanout_message(message, thread)

    async def publish_read(self, thread_id: str, reader_kind: str, seq: int) -> None:
        event = _envelope("thread.read", {"thread_id": thread_id, "reader_kind": reader_kind, "seq": seq})
        for conn in list(self.connections.values()):
            if not conn.ready or conn.closed:
                continue
            if conn.is_staff or conn.thread_id == thread_id:
                conn.enqueue(event)

    async def _poll_loop(self) -> None:
        try:
            while self.connections:
                await asyncio.sleep(POLL_INTERVAL)
                try:
                    lower = max(0, self.hub_cursor - POLL_LOOKBACK)
                    batch = await db.chat_messages.find({"seq": {"$gt": lower}}, NO_ID).sort("seq", ASCENDING).limit(500).to_list(500)
                    if not batch:
                        continue
                    thread_ids = list({m["thread_id"] for m in batch})
                    threads = {}
                    async for t in db.chat_threads.find({"id": {"$in": thread_ids}}, NO_ID):
                        threads[t["id"]] = t
                    for message in batch:
                        self.hub_cursor = max(self.hub_cursor, int(message["seq"]))
                        self._fanout_message(message, threads.get(message["thread_id"]))
                    for conn in list(self.connections.values()):
                        if not conn.closed:
                            conn.cursor = max(conn.cursor, self.hub_cursor)
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    logger.warning("chat poll failed: %s", exc)
        except asyncio.CancelledError:
            pass
        finally:
            self.poll_task = None

    async def stop(self) -> None:
        task = self.poll_task
        if task and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        self.poll_task = None
        for conn in list(self.connections.values()):
            conn.closed = True
            with suppress(Exception):
                conn.queue.put_nowait({"type": "hub.stop"})
        self.connections.clear()


hub = ChatHub()


@router.get("/chat/me")
async def chat_me(user: dict = Depends(current_user)):
    await require_chat_enabled(user)
    staff = chat_is_staff(user)
    if staff:
        threads = await db.chat_threads.find({}, NO_ID).sort("updated_at", DESCENDING).limit(200).to_list(200)
        return {"v": PROTOCOL_VERSION, "is_staff": True, "threads": [thread_view(t, True) for t in threads],
                "thread": None, "messages": []}
    thread = await get_or_create_thread(user)
    messages = await db.chat_messages.find({"thread_id": thread["id"]}, NO_ID).sort("seq", DESCENDING).limit(100).to_list(100)
    messages.reverse()
    return {"v": PROTOCOL_VERSION, "is_staff": False, "thread": thread_view(thread, False),
            "threads": [thread_view(thread, False)], "messages": messages}


@router.get("/chat/threads/{thread_id}/messages")
async def chat_messages(thread_id: str, after_seq: int | None = Query(default=None, ge=0),
                        limit: int = Query(default=100, ge=1, le=200), user: dict = Depends(current_user)):
    await require_chat_enabled(user)
    thread = await _accessible_thread(thread_id, user)
    staff = chat_is_staff(user)
    query = {"thread_id": thread_id}
    if after_seq is not None:
        query["seq"] = {"$gt": after_seq}
        messages = await db.chat_messages.find(query, NO_ID).sort("seq", ASCENDING).limit(limit).to_list(limit)
    else:
        messages = await db.chat_messages.find(query, NO_ID).sort("seq", DESCENDING).limit(limit).to_list(limit)
        messages.reverse()
    return {"v": PROTOCOL_VERSION, "thread": thread_view(thread, staff), "messages": messages}


@router.get("/chat/events")
async def chat_events(since: int = Query(default=0, ge=0), limit: int = Query(default=100, ge=1, le=200),
                      user: dict = Depends(current_user)):
    await require_chat_enabled(user)
    staff = chat_is_staff(user)
    query: dict = {"seq": {"$gt": since}}
    if not staff:
        thread = await get_or_create_thread(user)
        query["thread_id"] = thread["id"]
    messages = await db.chat_messages.find(query, NO_ID).sort("seq", ASCENDING).limit(limit).to_list(limit)
    thread_ids = list({m["thread_id"] for m in messages})
    threads = {}
    if thread_ids:
        async for t in db.chat_threads.find({"id": {"$in": thread_ids}}, NO_ID):
            threads[t["id"]] = t
    events = [message_event(m, threads.get(m["thread_id"])) for m in messages]
    cursor = events[-1]["seq"] if events else since
    return {"v": PROTOCOL_VERSION, "events": events, "cursor": cursor, "is_staff": staff}


@router.post("/chat/threads/{thread_id}/messages")
async def send_chat_message(thread_id: str, body: ChatMessageIn, user: dict = Depends(current_user)):
    await require_chat_enabled(user)
    thread = await _accessible_thread(thread_id, user)
    staff = chat_is_staff(user)
    await _enforce_rate(user["id"], "message", MESSAGE_RATE_LIMIT, MESSAGE_RATE_WINDOW)
    text = body.body.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text:
        raise HTTPException(400, "Message cannot be empty")
    existing = await db.chat_messages.find_one({"thread_id": thread_id, "client_msg_id": body.client_msg_id}, NO_ID)
    if existing:
        current_thread = await db.chat_threads.find_one({"id": thread_id}, NO_ID) or thread
        return {"v": PROTOCOL_VERSION, "message": existing, "thread": thread_view(current_thread, staff), "deduplicated": True}
    seq = await next_seq("chat_messages")
    ts = now_iso()
    sender_kind = "staff" if staff else "rider"
    message = {
        "id": new_id(),
        "thread_id": thread_id,
        "client_msg_id": body.client_msg_id,
        "sender_id": user["id"],
        "sender_name": user.get("name") or ("NERM team" if staff else "Rider"),
        "sender_kind": sender_kind,
        "body": text,
        "seq": int(seq),
        "created_at": ts,
    }
    try:
        await db.chat_messages.insert_one({**message})
    except DuplicateKeyError:
        existing = await db.chat_messages.find_one({"thread_id": thread_id, "client_msg_id": body.client_msg_id}, NO_ID)
        if existing:
            current_thread = await db.chat_threads.find_one({"id": thread_id}, NO_ID) or thread
            return {"v": PROTOCOL_VERSION, "message": existing, "thread": thread_view(current_thread, staff), "deduplicated": True}
        raise
    preview = text.replace("\n", " ")[:MAX_MESSAGE_PREVIEW]
    await db.chat_threads.update_one(
        {"id": thread_id, "last_seq": {"$lt": seq}},
        {"$set": {
            "last_seq": seq,
            "last_message": preview,
            "last_message_at": ts,
            "last_sender_id": user["id"],
            "last_sender_name": message["sender_name"],
            "last_sender_kind": sender_kind,
            "updated_at": ts,
            "user_name": thread.get("user_name") or user.get("name") or "Rider",
            "user_rider_code": thread.get("user_rider_code") or user.get("rider_code") or "",
        }},
    )
    marker = "staff_last_read_seq" if staff else "user_last_read_seq"
    await db.chat_threads.update_one({"id": thread_id}, {"$max": {marker: seq}})
    current_thread = await db.chat_threads.find_one({"id": thread_id}, NO_ID) or thread
    await hub.publish_message(message, current_thread)
    return {"v": PROTOCOL_VERSION, "message": message, "thread": thread_view(current_thread, staff), "deduplicated": False}


@router.post("/chat/threads/{thread_id}/read")
async def mark_chat_read(thread_id: str, body: ChatReadIn | None = None, user: dict = Depends(current_user)):
    await require_chat_enabled(user)
    thread = await _accessible_thread(thread_id, user)
    staff = chat_is_staff(user)
    await _enforce_rate(user["id"], "read", 120, 60)
    last_seq = int(thread.get("last_seq") or 0)
    requested = last_seq if not body or body.seq is None else min(body.seq, last_seq)
    target = max(0, requested)
    marker = "staff_last_read_seq" if staff else "user_last_read_seq"
    await db.chat_threads.update_one({"id": thread_id}, {"$max": {marker: target}})
    current_thread = await db.chat_threads.find_one({"id": thread_id}, NO_ID) or thread
    await hub.publish_read(thread_id, "staff" if staff else "user", target)
    return {"v": PROTOCOL_VERSION, "thread": thread_view(current_thread, staff)}


@router.get("/chat/stream")
async def chat_stream(request: Request, since: int = Query(default=0, ge=0), user: dict = Depends(current_user)):
    await require_chat_enabled(user)
    conn = ChatConnection(user, since)
    if not await hub.register(conn):
        async def limited():
            event = _envelope("error", {"code": "connection_limit", "message": "Too many chat connections. Close another tab and retry."})
            yield _sse(event)
        return StreamingResponse(limited(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    async def events():
        try:
            replay, ready, truncated = await hub.bootstrap(conn)
            if truncated:
                yield _sse(_envelope("resume.truncated", {"cursor": ready["data"]["cursor"]}))
            for event in replay:
                yield _sse(event)
            yield _sse(ready)
            while not conn.closed:
                if await request.is_disconnected():
                    break
                if conn.overflow:
                    conn.closed = True
                    yield _sse(_envelope("error", {"code": "backpressure", "message": "Chat stream fell behind. Reconnecting."}))
                    break
                try:
                    event = await asyncio.wait_for(conn.queue.get(), timeout=HEARTBEAT_SECONDS)
                except asyncio.TimeoutError:
                    if await request.is_disconnected():
                        break
                    yield ": heartbeat\n\n"
                    continue
                if conn.closed or event["type"] == "hub.stop":
                    break
                if event["type"] == "resume.request":
                    replay_events, was_truncated = await hub.resume(conn, int(event["data"].get("since") or 0))
                    if was_truncated:
                        yield _sse(_envelope("resume.truncated", {"cursor": conn.cursor}))
                    for replayed in replay_events:
                        yield _sse(replayed)
                    yield _sse(_envelope("resumed", {"cursor": conn.cursor}))
                    continue
                yield _sse(event)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("chat stream ended: %s", exc)
        finally:
            hub.unregister(conn)

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no"})
