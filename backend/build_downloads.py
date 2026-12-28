"""Build fresh download packages: website source zip, database JSON and uploads zip."""
import sys
import zipfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
ROOT = BASE_DIR.parent
OUT_DIR = ROOT / "downloads"

sys.path.insert(0, str(BASE_DIR))
import export_db  # noqa: E402

SKIP_DIRS = {".git", "node_modules", "downloads", "__pycache__", ".pytest_cache", ".emergent", "test_reports"}
SKIP_FILES = {"backend/.env", "frontend/.env", "frontend/.env.production.local"}


def build_website_zip():
    dest = OUT_DIR / "nerm-website.zip"
    count = 0
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for p in sorted(ROOT.rglob("*")):
            rel = p.relative_to(ROOT)
            if any(part in SKIP_DIRS for part in rel.parts):
                continue
            if not p.is_file() or rel.as_posix() in SKIP_FILES:
                continue
            if p.name.startswith(".env"):
                continue
            zf.write(p, rel.as_posix())
            count += 1
    print(f"wrote {dest} ({dest.stat().st_size / 1e6:.2f} MB, {count} files)")


if __name__ == "__main__":
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    export_db.main(OUT_DIR)
    build_website_zip()
