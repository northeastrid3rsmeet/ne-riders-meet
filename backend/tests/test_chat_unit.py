import asyncio

import routes_chat as rc


def test_envelope_is_versioned_and_complete():
    event = rc._envelope("message.created", {"message": {"id": "m1"}}, seq=7, event_id="msg-m1")
    assert event["v"] == rc.PROTOCOL_VERSION == 1
    assert event["type"] == "message.created"
    assert event["id"] == "msg-m1"
    assert event["ts"]
    assert event["seq"] == 7
    assert event["data"]["message"]["id"] == "m1"


def test_staff_roles_and_access_boundaries():
    rider = {"id": "r1", "roles": []}
    staff = {"id": "s1", "roles": ["registration_admin"]}
    super_admin = {"id": "s2", "roles": ["super_admin"]}
    finance = {"id": "f1", "roles": ["finance_admin"]}
    assert not rc.chat_is_staff(rider)
    assert rc.chat_is_staff(staff)
    assert rc.chat_is_staff(super_admin)
    assert not rc.chat_is_staff(finance)
    assert rc.chat_is_staff({"id": "c1", "roles": ["live_chat_support"]})

    rider_conn = rc.ChatConnection(rider, 0)
    rider_conn.thread_id = "t1"
    staff_conn = rc.ChatConnection(staff, 0)
    message = {"thread_id": "t1"}
    assert rider_conn.can_see(message)
    assert not rider_conn.can_see({"thread_id": "t2"})
    assert staff_conn.can_see({"thread_id": "t2"})


def test_unread_flags_are_server_authoritative():
    thread = {
        "id": "t1", "user_id": "r1", "user_name": "Rider", "user_rider_code": "NERM-AR01",
        "status": "open", "last_seq": 4, "last_sender_kind": "rider",
        "user_last_read_seq": 2, "staff_last_read_seq": 3,
    }
    assert rc.thread_view(thread, True)["unread"] == 1
    assert rc.thread_view(thread, True)["user_email"] == ""
    assert rc.thread_view(thread, False)["unread"] == 0
    thread["last_sender_kind"] = "staff"
    assert rc.thread_view(thread, True)["unread"] == 0
    assert rc.thread_view(thread, False)["unread"] == 1
    thread["user_last_read_seq"] = 4
    assert rc.thread_view(thread, False)["unread"] == 0


def test_connection_queue_backpressure_sets_overflow():
    conn = rc.ChatConnection({"id": "r1", "roles": []}, 0)
    for i in range(rc.MAX_CLIENT_QUEUE):
        conn.enqueue({"id": f"e{i}"})
    assert not conn.overflow
    conn.enqueue({"id": "overflow"})
    assert conn.overflow


def test_hub_enforces_per_user_connection_limit(monkeypatch):
    monkeypatch.setattr(rc, "MAX_CONNECTIONS_PER_USER", 1)

    async def scenario():
        hub = rc.ChatHub()
        hub.initialized = True
        u1 = {"id": "u1", "roles": []}
        c1 = rc.ChatConnection(u1, 0)
        c2 = rc.ChatConnection(u1, 0)
        assert await hub.register(c1) is True
        assert await hub.register(c2) is False
        await hub.stop()

    asyncio.run(scenario())


def test_hub_enforces_total_connection_limit(monkeypatch):
    monkeypatch.setattr(rc, "MAX_TOTAL_CONNECTIONS", 1)

    async def scenario():
        hub = rc.ChatHub()
        hub.initialized = True
        c1 = rc.ChatConnection({"id": "u1", "roles": []}, 0)
        c2 = rc.ChatConnection({"id": "u2", "roles": []}, 0)
        assert await hub.register(c1) is True
        assert await hub.register(c2) is False
        await hub.stop()

    asyncio.run(scenario())
