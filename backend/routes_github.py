"""Save the website source files to GitHub in one commit, from Admin > Downloads."""
import asyncio
import base64
import hashlib
import os
import re
from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi import APIRouter, Depends, HTTPException

from core import audit, db, require

router = APIRouter(prefix="/api/admin/github")

REPO_ROOT = Path(__file__).resolve().parent.parent
GITHUB_API = "https://api.github.com"
GITHUB_ADMIN = require("registration_admin")
MAX_FILE_BYTES = 10 * 1024 * 1024
LAST_SAVE_ID = "github_save"
TIMEOUT = httpx.Timeout(30.0, connect=10.0)

EXCLUDED_DIRS = ("downloads/", "backend/uploads/", "frontend/build/", "frames/", ".emergent/", ".git/")
SECRET_RE = re.compile(r"(^|/)(\.env(\.[^/]+)?|\.git-credentials|credentials\.json|.*\.pem|.*\.key|.*tokens?\.txt|id_rsa.*)$")
ALLOWED_SECRET_NAMES = {".env.example"}

_save_lock = asyncio.Lock()


def _token() -> str:
    return (os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN_4") or "").strip()


def _repo_from_remote() -> str:
    cfg = REPO_ROOT / ".git" / "config"
    try:
        text = cfg.read_text(errors="ignore")
    except OSError:
        return ""
    m = re.search(r"url\s*=\s*(?:https://github\.com/|git@github\.com:)([^/\s]+/[^/\s]+?)(?:\.git)?\s*$", text, re.M)
    return m.group(1) if m else ""


def _repo() -> str:
    return (os.environ.get("GITHUB_REPO") or _repo_from_remote()).strip().strip("/")


def _branch_env() -> str:
    return (os.environ.get("GITHUB_BRANCH") or "").strip()


def _git_blob_sha(data: bytes) -> str:
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def _is_secret(rel: str) -> bool:
    name = rel.rsplit("/", 1)[-1]
    if name in ALLOWED_SECRET_NAMES:
        return False
    return bool(SECRET_RE.search(rel))


def _collect_files() -> list[tuple[str, bytes, str]]:
    """Tracked and non-ignored files of the repo: (relative path, data, git mode)."""
    import subprocess

    try:
        out = subprocess.run(
            ["git", "-C", str(REPO_ROOT), "ls-files", "-z", "-co", "--exclude-standard"],
            capture_output=True, timeout=30, check=True,
        ).stdout
    except (OSError, subprocess.SubprocessError) as exc:
        raise HTTPException(500, f"Could not list the website files on the server: {exc}") from exc
    files = []
    seen = set()
    for rel in out.decode("utf-8", "replace").split("\0"):
        if not rel or rel in seen:
            continue
        seen.add(rel)
        if rel.startswith(EXCLUDED_DIRS) or _is_secret(rel):
            continue
        p = REPO_ROOT / rel
        if p.is_symlink() or not p.is_file():
            continue
        try:
            st = p.stat()
            if st.st_size > MAX_FILE_BYTES:
                continue
            data = p.read_bytes()
        except OSError:
            continue
        mode = "100755" if os.access(p, os.X_OK) else "100644"
        files.append((rel, data, mode))
    return files


def _headers(token: str) -> dict:
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "NERM-admin-panel",
    }


def _fail(r: httpx.Response, what: str) -> HTTPException:
    try:
        msg = (r.json() or {}).get("message") or ""
    except ValueError:
        msg = ""
    if r.status_code == 401:
        return HTTPException(400, "GitHub rejected the saved token. Update GITHUB_TOKEN in backend/.env and restart the server.")
    if r.status_code == 403:
        return HTTPException(400, "GitHub refused the request. The token needs Contents: Read and write permission for this repository.")
    if r.status_code == 404:
        return HTTPException(400, f"GitHub could not find {what}. Check the repository name and branch, and that the token can access it.")
    return HTTPException(502, f"GitHub error while {what}: {msg or r.status_code}")


async def _repo_details(token: str, repo: str, client: httpx.AsyncClient) -> dict:
    try:
        r = await client.get(f"{GITHUB_API}/repos/{repo}", headers=_headers(token))
    except httpx.HTTPError:
        return {}
    if r.status_code != 200:
        if r.status_code in (401, 403, 404):
            return {"error_status": r.status_code}
        return {}
    data = r.json() or {}
    return {
        "default_branch": data.get("default_branch") or "",
        "can_push": bool((data.get("permissions") or {}).get("push", False)),
        "html_url": data.get("html_url") or "",
    }


async def _save(token: str, repo: str, branch: str, message: str, actor: dict,
                client: httpx.AsyncClient) -> dict:
    base = f"{GITHUB_API}/repos/{repo}"

    r = await client.get(f"{base}/git/ref/heads/{branch}", headers=_headers(token))
    if r.status_code == 404:
        raise _fail(r, f"the branch {branch} of {repo}")
    if r.status_code != 200:
        raise _fail(r, "reading the repository")
    head_sha = (r.json() or {}).get("object", {}).get("sha")
    if not head_sha:
        raise HTTPException(502, "GitHub returned an unexpected branch response.")

    r = await client.get(f"{base}/git/commits/{head_sha}", headers=_headers(token))
    if r.status_code != 200:
        raise _fail(r, "reading the latest commit")
    base_tree = (r.json() or {}).get("tree", {}).get("sha")
    if not base_tree:
        raise HTTPException(502, "GitHub returned an unexpected commit response.")

    r = await client.get(f"{base}/git/trees/{base_tree}", params={"recursive": "1"}, headers=_headers(token))
    if r.status_code != 200:
        raise _fail(r, "reading the repository files")
    remote = {e["path"]: e for e in (r.json() or {}).get("tree", []) if e.get("type") == "blob"}

    files = await asyncio.to_thread(_collect_files)
    changed = [(rel, data, mode) for rel, data, mode in files if remote.get(rel, {}).get("sha") != _git_blob_sha(data)]

    result = {"repo": repo, "branch": branch, "head_sha": head_sha, "changed_files": len(changed), "total_files": len(files)}
    if not changed:
        result.update({"up_to_date": True, "commit_sha": head_sha,
                       "commit_url": f"https://github.com/{repo}/commit/{head_sha}"})
        return result

    sem = asyncio.Semaphore(8)

    async def upload(item):
        rel, data, mode = item
        async with sem:
            resp = await client.post(
                f"{base}/git/blobs",
                headers=_headers(token),
                json={"content": base64.b64encode(data).decode("ascii"), "encoding": "base64"},
            )
        if resp.status_code not in (200, 201):
            raise _fail(resp, "uploading the files")
        return {"path": rel, "mode": mode, "type": "blob", "sha": (resp.json() or {}).get("sha")}

    entries = await asyncio.gather(*(upload(item) for item in changed))

    r = await client.post(f"{base}/git/trees", headers=_headers(token), json={"base_tree": base_tree, "tree": entries})
    if r.status_code not in (200, 201):
        raise _fail(r, "building the change")
    tree_sha = (r.json() or {}).get("sha")

    r = await client.post(
        f"{base}/git/commits",
        headers=_headers(token),
        json={"message": message, "tree": tree_sha, "parents": [head_sha]},
    )
    if r.status_code not in (200, 201):
        raise _fail(r, "creating the commit")
    commit = r.json() or {}
    commit_sha = commit.get("sha")
    if not commit_sha:
        raise HTTPException(502, "GitHub did not return the new commit.")

    r = await client.patch(f"{base}/git/refs/heads/{branch}", headers=_headers(token), json={"sha": commit_sha, "force": False})
    if r.status_code == 422:
        raise HTTPException(409, f"GitHub has newer changes on {branch}. Please try again.")
    if r.status_code != 200:
        raise _fail(r, "updating the branch")

    result.update({
        "up_to_date": False,
        "commit_sha": commit_sha,
        "commit_url": commit.get("html_url") or f"https://github.com/{repo}/commit/{commit_sha}",
    })
    return result


def _public_result(saved: dict | None) -> dict | None:
    if not saved:
        return None
    return {k: saved.get(k) for k in (
        "repo", "branch", "commit_sha", "commit_url", "changed_files", "total_files",
        "up_to_date", "saved_at", "saved_by", "message",
    ) if k in saved}


@router.get("/status")
async def github_status(user=Depends(GITHUB_ADMIN)):
    token = _token()
    repo = _repo()
    saved = await db.settings.find_one({"id": LAST_SAVE_ID}, {"_id": 0}) or None
    branch = _branch_env()
    can_push = None
    repo_url = f"https://github.com/{repo}" if repo else ""
    error = ""
    if not token:
        error = "GitHub is not connected yet. Add GITHUB_TOKEN to backend/.env on the server (Contents: Read and write) and restart the app."
    elif not repo:
        error = "No GitHub repository is set. Add GITHUB_REPO=owner/repo to backend/.env and restart the app."
    else:
        async with httpx.AsyncClient(timeout=httpx.Timeout(6.0, connect=4.0)) as client:
            details = await _repo_details(token, repo, client)
        if "error_status" in details:
            error = _fail(httpx.Response(details["error_status"]), repo).detail
        else:
            if details.get("default_branch"):
                branch = branch or details["default_branch"]
            if details.get("html_url"):
                repo_url = details["html_url"]
            can_push = details.get("can_push")
            if can_push is False:
                error = "The GitHub token can read this repository but cannot write to it. It needs Contents: Read and write permission."
    return {
        "configured": bool(token and repo and not error),
        "error": error,
        "repo": repo,
        "repo_url": repo_url,
        "branch": branch or "main",
        "can_push": can_push,
        "last_save": _public_result(saved),
    }


@router.post("/save")
async def github_save(body: dict | None = None, user=Depends(GITHUB_ADMIN)):
    message = ((body or {}).get("message") or "").strip()
    if len(message) > 200:
        raise HTTPException(400, "Commit message must be 200 characters or fewer.")
    token = _token()
    repo = _repo()
    if not token or not repo:
        raise HTTPException(400, "GitHub is not connected yet. Add GITHUB_TOKEN to backend/.env on the server and restart the app.")
    if _save_lock.locked():
        raise HTTPException(409, "A save to GitHub is already running. Please wait for it to finish.")
    async with _save_lock:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            branch = _branch_env()
            if not branch:
                details = await _repo_details(token, repo, client)
                if "error_status" in details:
                    raise _fail(httpx.Response(details["error_status"]), repo)
                branch = details.get("default_branch") or "main"
            text = message or "Update website from admin panel"
            try:
                result = await _save(token, repo, branch, text, user, client)
            except httpx.HTTPError as exc:
                raise HTTPException(502, f"Could not reach GitHub: {exc}. Check the server's internet connection and try again.") from exc
    result["saved_at"] = datetime.now(timezone.utc).isoformat()
    result["saved_by"] = user.get("name") or user.get("email") or ""
    result["message"] = text
    await db.settings.update_one({"id": LAST_SAVE_ID}, {"$set": {"id": LAST_SAVE_ID, **result}}, upsert=True)
    await audit(user, "github.saved", "github", repo, after={k: result[k] for k in ("branch", "commit_sha", "changed_files", "up_to_date")})
    return {"ok": True, "result": _public_result(result)}
