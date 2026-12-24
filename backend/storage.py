import os

import requests
from bson import Binary
from pymongo import MongoClient

LEGACY_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
LEGACY_URL = LEGACY_BASE.rstrip("/") + "/objstore/api/v1/storage"
APP_NAME = "nerm-online"
PART = 8 * 1024 * 1024

MIME_TYPES = {
    "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png",
    "gif": "image/gif", "webp": "image/webp", "pdf": "application/pdf",
}

_blobs = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]["file_blobs"]
_blobs.create_index([("path", 1), ("n", 1)], unique=True)


def put_object(path: str, data: bytes, content_type: str) -> dict:
    parts = [data[i:i + PART] for i in range(0, len(data), PART)] or [b""]
    _blobs.delete_many({"path": path})
    _blobs.insert_many([{"path": path, "n": i, "total": len(parts), "content_type": content_type, "data": Binary(p)}
                        for i, p in enumerate(parts)])
    return {"path": path, "size": len(data)}


def _legacy(path: str) -> tuple[bytes, str] | None:
    key = os.environ.get("EMERGENT_STORAGE_KEY")
    if not key:
        return None
    resp = requests.get(f"{LEGACY_URL}/objects/{path}", headers={"X-Storage-Key": key}, timeout=60)
    if resp.status_code != 200:
        return None
    return resp.content, resp.headers.get("Content-Type", "application/octet-stream")


def get_object(path: str) -> tuple[bytes, str]:
    parts = list(_blobs.find({"path": path}, {"_id": 0, "data": 1, "content_type": 1}).sort("n", 1))
    if parts:
        return b"".join(bytes(p["data"]) for p in parts), parts[0]["content_type"]
    old = _legacy(path)
    if not old:
        raise FileNotFoundError(path)
    put_object(path, old[0], old[1])
    return old
