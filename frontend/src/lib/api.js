import axios from "axios";
import { useEffect, useState } from "react";

export const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
export const api = axios.create({ baseURL: API });

api.interceptors.request.use((cfg) => {
  const t = localStorage.getItem("nerm_token");
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

api.interceptors.response.use((r) => r, (err) => {
  const url = err?.config?.url || "";
  if (err?.response?.status === 401 && localStorage.getItem("nerm_token") && !url.startsWith("/auth/")) {
    localStorage.removeItem("nerm_token");
    window.location.href = "/login";
  }
  return Promise.reject(err);
});

export const errMsg = (e) => {
  const d = e?.response?.data?.detail;
  if (Array.isArray(d)) return d.map((x) => x.msg).join(", ");
  return d || e?.message || "Something went wrong";
};

export const inr = (n) =>
  n === null || n === undefined || n === "" ? "—" : `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export const fmtDate = (s, withTime = false) => {
  if (!s) return "—";
  const d = new Date(s);
  if (isNaN(d)) return s;
  return d.toLocaleString("en-IN", withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" });
};

export const STATUS = {
  PENDING_VERIFICATION: ["Club verification", "warn"],
  NEEDS_INFORMATION: ["Needs information", "warn"],
  VERIFIED: ["Verified", "info"],
  PAYMENT_PENDING: ["Awaiting payment", "warn"],
  CONFIRMED: ["Confirmed", "ok"],
  CHECKED_IN: ["Checked in", "ok"],
  REJECTED: ["Rejected", "bad"],
  CANCELLED: ["Cancelled", "bad"],
  EXPIRED: ["Expired", "neutral"],
  WAITLISTED: ["Waitlisted", "info"],
  awaiting_verification: ["Awaiting verification", "warn"],
  payment_pending: ["Awaiting payment", "warn"],
  payment_review: ["Payment under review", "info"],
  slot_hold: ["Slot on hold – payment failed", "bad"],
  confirming: ["Confirming payment", "info"],
  archived: ["Archived", "neutral"],
  confirmed: ["Confirmed", "ok"],
  rejected: ["Rejected", "bad"],
  cancelled: ["Cancelled", "bad"],
  expired: ["Expired", "neutral"],
  refund_pending: ["Refund pending", "info"],
  refunded: ["Refunded", "neutral"],
  verified: ["Verified member", "ok"],
  pending: ["Membership pending", "warn"],
  none: ["No club", "neutral"],
};

export const ROLE_LABELS = {
  super_admin: "Super Admin",
  registration_admin: "Registration Admin",
  finance_admin: "Finance Admin",
  state_spoc: "State SPOC",
  club_moderator: "Club Moderator",
  coordinator: "Country/District Coordinator",
  gate_scanner: "Gate Scanner",
  auditor: "Auditor (read-only)",
  live_chat_support: "Live Chat Support",
};

export const STAFF_ROLES = ["super_admin", "registration_admin", "finance_admin", "state_spoc", "club_moderator", "coordinator", "gate_scanner", "auditor"];
export const isStaff = (user) => !!user?.roles?.some((r) => STAFF_ROLES.includes(r));

export const hasRole = (user, ...roles) =>
  !!user && (user.roles?.includes("super_admin") || roles.some((r) => user.roles?.includes(r)));

export const publicFile = (path) => (path ? `${API}/public-files/${path}` : null);

const blobCache = {};
export function useFileUrl(path) {
  const [url, setUrl] = useState(blobCache[path] || null);
  useEffect(() => {
    if (!path) { setUrl(null); return; }
    if (blobCache[path]) { setUrl(blobCache[path]); return; }
    let alive = true;
    api.get(`/files/${path}`, { responseType: "blob" })
      .then((r) => { blobCache[path] = URL.createObjectURL(r.data); if (alive) setUrl(blobCache[path]); })
      .catch(() => alive && setUrl(null));
    return () => { alive = false; };
  }, [path]);
  return url;
}

export async function uploadFile(file, purpose) {
  if (file.size > 8 * 1024 * 1024) throw new Error("File is too large (max 8 MB)");
  const fd = new FormData();
  fd.append("file", file);
  fd.append("purpose", purpose);
  const r = await api.post("/upload", fd);
  return r.data;
}

export async function downloadCsv(path, filename) {
  const r = await api.get(path, { responseType: "blob" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(r.data);
  a.download = filename;
  a.click();
}
