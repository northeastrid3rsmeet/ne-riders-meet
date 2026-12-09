import base64
import os
import time
from datetime import datetime
from email.message import EmailMessage

import httpx

CONNECTORS_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me"
_tokens: dict[str, tuple[str, float]] = {}
_profile: dict[str, str] = {}


class ConnectorError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _expiry(expires_at: str | None) -> float:
    try:
        return datetime.fromisoformat(expires_at.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return time.time() + 300


async def provider_token(connection_id: str, fresh: bool = False) -> str:
    token, expires = _tokens.get(connection_id, ("", 0.0))
    if token and not fresh and time.time() < expires - 60:
        return token
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(CONNECTORS_BASE.rstrip("/") + "/connectors/v2/access-token",
                              headers={"Authorization": f"Bearer {os.environ['EMERGENT_LLM_KEY']}"},
                              json={"connection_id": connection_id})
    body = r.json()
    if r.status_code != 200:
        raise ConnectorError(body.get("code", "provider_error"), body.get("message", r.text))
    _tokens[connection_id] = (body["access_token"], _expiry(body.get("expires_at")))
    return body["access_token"]


async def call_provider(connection_id: str, method: str, url: str, **kwargs) -> httpx.Response:
    for fresh in (False, True):
        token = await provider_token(connection_id, fresh=fresh)
        async with httpx.AsyncClient(timeout=30) as client:
            r = await client.request(method, url, headers={"Authorization": f"Bearer {token}"}, **kwargs)
        if r.status_code != 401:
            return r
    return r


def gmail_configured() -> bool:
    return bool(os.environ.get("GMAIL_CONNECTION_ID"))


async def gmail_address() -> str:
    cid = os.environ["GMAIL_CONNECTION_ID"]
    if cid not in _profile:
        r = await call_provider(cid, "GET", f"{GMAIL}/profile")
        r.raise_for_status()
        _profile[cid] = r.json()["emailAddress"]
    return _profile[cid]


async def send_gmail(to: list[str], subject: str, html: str, from_name: str, reply_to: str | None = None) -> str:
    sender = await gmail_address()
    msg = EmailMessage()
    msg["From"] = f'"{from_name.replace(chr(34), "")}" <{sender}>'
    msg["Subject"] = subject
    if len(to) == 1:
        msg["To"] = to[0]
    else:
        msg["To"] = sender
        msg["Bcc"] = ", ".join(to)
    if reply_to:
        msg["Reply-To"] = reply_to
    msg.set_content("This message needs an email app that shows HTML.")
    msg.add_alternative(html, subtype="html")
    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode().rstrip("=")
    r = await call_provider(os.environ["GMAIL_CONNECTION_ID"], "POST", f"{GMAIL}/messages/send", json={"raw": raw})
    if r.status_code >= 300:
        raise ConnectorError("provider_error", f"Gmail send failed: {r.status_code} {r.text[:200]}")
    body = r.json()
    return f"gmail:{body.get('id', '')}:{body.get('threadId', '')}"


async def bounced_recipients(thread_id: str, candidates: list[str]) -> list[str]:
    cid = os.environ["GMAIL_CONNECTION_ID"]
    cands = {c.lower() for c in candidates}
    params = [("format", "metadata"), ("metadataHeaders", "From"), ("metadataHeaders", "X-Failed-Recipients")]
    msgs = []
    r = await call_provider(cid, "GET", f"{GMAIL}/threads/{thread_id}", params=params)
    if r.status_code >= 300:
        raise ConnectorError("provider_error", f"Gmail thread read failed: {r.status_code}")
    msgs += r.json().get("messages", [])
    r = await call_provider(cid, "GET", f"{GMAIL}/messages", params={"q": "from:(mailer-daemon OR postmaster) newer_than:3d", "maxResults": 20})
    if r.status_code < 300:
        for m in r.json().get("messages", []):
            if m.get("threadId") != thread_id:
                d = await call_provider(cid, "GET", f"{GMAIL}/messages/{m['id']}", params=params)
                if d.status_code < 300:
                    msgs.append(d.json())
    failed = set()
    for m in msgs:
        h = {x["name"].lower(): x["value"] for x in m.get("payload", {}).get("headers", [])}
        if not any(k in h.get("from", "").lower() for k in ("mailer-daemon", "postmaster")):
            continue
        listed = {a.strip().lower() for a in h.get("x-failed-recipients", "").split(",") if a.strip()}
        snippet = (m.get("snippet") or "").lower()
        failed |= (listed & cands) | {c for c in cands if c in snippet}
    return sorted(failed)
