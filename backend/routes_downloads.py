"""Serve the packaged downloads (website zip, database export, uploads zip) to admins."""
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from core import require

router = APIRouter(prefix="/api/admin/downloads")

DOWNLOADS_DIR = Path(__file__).resolve().parent.parent / "downloads"
DOWNLOAD_ADMIN = require("registration_admin")

ALLOWED = {
    "nerm-website.zip": ("Website source, built frontend and uploads", "application/zip"),
    "nerm-database.json": ("Full database export (all collections, JSON)", "application/json"),
    "nerm-uploads.zip": ("Uploaded media files", "application/zip"),
}


@router.get("")
async def list_downloads(user=Depends(DOWNLOAD_ADMIN)):
    items = []
    for name, (label, _) in ALLOWED.items():
        p = DOWNLOADS_DIR / name
        if p.is_file():
            st = p.stat()
            items.append({
                "name": name,
                "label": label,
                "size": st.st_size,
                "modified": __import__("datetime").datetime.fromtimestamp(st.st_mtime, __import__("datetime").timezone.utc).isoformat(),
            })
    return {"files": items}


@router.get("/{name}")
async def get_download(name: str, user=Depends(DOWNLOAD_ADMIN)):
    if name not in ALLOWED:
        raise HTTPException(404, "File not found")
    p = DOWNLOADS_DIR / name
    if not p.is_file():
        raise HTTPException(404, "File not found")
    _, media_type = ALLOWED[name]
    return FileResponse(p, media_type=media_type, filename=name)
