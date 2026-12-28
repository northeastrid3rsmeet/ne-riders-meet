"""Export the local NERM MongoDB database to JSON and zip server uploads."""
import json
import os
import shutil
import sys
import zipfile
from pathlib import Path

from bson import json_util
from dotenv import load_dotenv
from pymongo import MongoClient

BASE_DIR = Path(__file__).resolve().parent
ROOT = BASE_DIR.parent
load_dotenv(BASE_DIR / ".env")

MONGO_URL = os.environ.get("MONGO_URL", "mongodb://127.0.0.1:27017")
DB_NAME = os.environ.get("DB_NAME", "nerm")
UPLOAD_DIR = Path(os.environ.get("UPLOAD_DIR") or (BASE_DIR / "uploads")).resolve()


def main(out_dir: Path):
    out_dir.mkdir(parents=True, exist_ok=True)
    db = MongoClient(MONGO_URL)[DB_NAME]
    dump = {"database": DB_NAME, "exported_at": __import__("datetime").datetime.utcnow().isoformat() + "Z", "collections": {}}
    total = 0
    for name in sorted(db.list_collection_names()):
        docs = list(db[name].find({}))
        dump["collections"][name] = docs
        total += len(docs)
        print(f"{name}: {len(docs)}")
    json_path = out_dir / "nerm-database.json"
    json_path.write_text(json_util.dumps(dump, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"wrote {json_path} ({json_path.stat().st_size / 1e6:.2f} MB, {total} documents)")

    uploads_zip = out_dir / "nerm-uploads.zip"
    if UPLOAD_DIR.is_dir():
        with zipfile.ZipFile(uploads_zip, "w", zipfile.ZIP_DEFLATED) as zf:
            for p in sorted(UPLOAD_DIR.rglob("*")):
                if p.is_file():
                    zf.write(p, arcname=str(Path("uploads") / p.relative_to(UPLOAD_DIR)))
        print(f"wrote {uploads_zip} ({uploads_zip.stat().st_size / 1e6:.2f} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "downloads"))
