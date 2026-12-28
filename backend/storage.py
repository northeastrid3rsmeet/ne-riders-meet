import json
import mimetypes
import os
import tempfile
from pathlib import Path

from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parent / ".env")

APP_NAME = "nerm-online"
BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = Path(os.environ.get("UPLOAD_DIR") or (BASE_DIR / "uploads")).resolve()

MIME_TYPES = {
    "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png",
    "gif": "image/gif", "webp": "image/webp", "pdf": "application/pdf",
}

_blobs = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]["file_blobs"]


def _disk_path(path: str) -> Path:
    clean = str(path).lstrip("/").replace("\\", "/")
    target = (UPLOAD_DIR / clean).resolve()
    if target != UPLOAD_DIR and UPLOAD_DIR not in target.parents:
        raise ValueError("Invalid storage path")
    return target


def _content_type_for(path: str) -> str:
    ext = path.rsplit(".", 1)[-1].lower() if "." in path else ""
    if ext in MIME_TYPES:
        return MIME_TYPES[ext]
    return mimetypes.guess_type(path)[0] or "application/octet-stream"


def put_object(path: str, data: bytes, content_type: str) -> dict:
    target = _disk_path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(target.parent), suffix=".part")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.replace(tmp, target)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    meta = target.with_name(target.name + ".meta.json")
    meta.write_text(json.dumps({"content_type": content_type or _content_type_for(path)}), encoding="utf-8")
    return {"path": path, "size": len(data)}


def _from_blobs(path: str) -> tuple[bytes, str]:
    parts = list(_blobs.find({"path": path}, {"_id": 0, "data": 1, "content_type": 1}).sort("n", 1))
    if not parts:
        raise FileNotFoundError(path)
    return b"".join(bytes(p["data"]) for p in parts), parts[0].get("content_type") or _content_type_for(path)


def get_object(path: str) -> tuple[bytes, str]:
    target = _disk_path(path)
    if target.is_file():
        meta = target.with_name(target.name + ".meta.json")
        ct = _content_type_for(path)
        if meta.is_file():
            try:
                ct = json.loads(meta.read_text(encoding="utf-8")).get("content_type") or ct
            except Exception:
                pass
        return target.read_bytes(), ct
    data, ct = _from_blobs(path)
    put_object(path, data, ct)
    return data, ct



def migrate_blobs_to_disk() -> int:
    """Move any legacy uploads still stored as MongoDB blobs onto local disk."""
    moved = 0
    for raw_path in _blobs.distinct("path"):
        try:
            target = _disk_path(raw_path)
            if not target.is_file():
                data, ct = _from_blobs(raw_path)
                put_object(raw_path, data, ct)
            _blobs.delete_many({"path": raw_path})
            moved += 1
        except Exception:
            continue
    return moved
