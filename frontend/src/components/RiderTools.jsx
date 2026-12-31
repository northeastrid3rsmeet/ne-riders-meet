import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle, Bike, Download, Loader2, LocateFixed, MapPin, Radar, Share, Users } from "lucide-react";
import { api, errMsg, hasRole } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const getPosition = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) { reject(new Error("Location is not available on this device")); return; }
  navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
    () => reject(new Error("Location permission was denied")), { enableHighAccuracy: true, timeout: 15000 });
});

export function ZoneCard({ onZone, dark = false }) {
  const [z, setZ] = useState(() => JSON.parse(sessionStorage.getItem("nerm_zone") || "null"));
  const [busy, setBusy] = useState(false);
  const [states, setStates] = useState([]);
  const [denied, setDenied] = useState(false);
  useEffect(() => { if (onZone && z) onZone(z.state_id || ""); }, [z, onZone]);
  useEffect(() => { api.get("/states").then((r) => setStates(r.data.filter((s) => s.code !== "OT"))).catch(() => {}); }, []);
  useEffect(() => {
    const saved = JSON.parse(sessionStorage.getItem("nerm_zone") || "null");
    if (!saved) return;
    api.post("/zone/detect", saved.manual ? { state_id: saved.state_id } : { lat: saved.lat, lon: saved.lon })
      .then((r) => { sessionStorage.setItem("nerm_zone", JSON.stringify(r.data)); setZ(r.data); }).catch(() => {});
  }, []);
  const run = async (payload) => {
    const r = await api.post("/zone/detect", payload);
    sessionStorage.setItem("nerm_zone", JSON.stringify(r.data)); setZ(r.data);
  };
  const detect = async () => {
    setBusy(true);
    try { await run(await getPosition()); setDenied(false); } catch (e) { setDenied(true); toast.error(e.response ? errMsg(e) : `${e.message}. Pick your state below instead.`); } finally { setBusy(false); }
  };
  const pick = (id) => run({ state_id: id }).catch((e) => toast.error(errMsg(e)));
  return (
    <div className={`rounded-xl border p-5 ${dark ? "bg-[var(--chocolate)] text-[#f4e7d3]" : "bg-card"}`} data-testid="zone-card">
      <div className="flex items-start justify-between gap-3">
        <p className="text-lg">You're now in the</p>
        <Button size="sm" onClick={detect} disabled={busy} className="bg-[var(--mustard)] text-[var(--chocolate)] hover:bg-[#f0b93a]" data-testid="zone-detect-btn">
          {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <LocateFixed className="mr-1 h-4 w-4" />}Detect
        </Button>
      </div>
      <p className="font-display mt-1 text-2xl font-bold text-primary" data-testid="zone-name">
        {z ? (z.in_north_east ? `${z.zone} Zone` : "Outside the North East") : "Tap Detect to find your zone"}
      </p>
      {z && !z.manual && <p className="text-xs opacity-70" data-testid="zone-coords">(Lat: {z.lat}, Lon: {z.lon}){z.place_state && !z.in_north_east ? ` · ${z.place_state}` : ""}</p>}
      {z?.manual && <p className="text-xs opacity-70" data-testid="zone-coords">Chosen manually</p>}
      {z?.in_north_east ? (
        <div className="mt-4 grid grid-cols-3 gap-2 text-center text-sm" data-testid="zone-stats">
          {[["Clubs", z.clubs], ["Members", z.members], ["Online", z.online]].filter(([, v]) => v !== undefined).map(([l, v]) => (
            <div key={l} className={`rounded-md py-2 ${dark ? "bg-white/10" : "bg-secondary"}`}><p className="tnum text-xl font-bold">{v}</p><p className="text-xs opacity-75">{l}</p></div>))}
        </div>
      ) : <p className="mt-3 text-sm opacity-75">Zone member and club stats appear here once your location is detected.</p>}
      {states.length > 0 && (
        <select aria-label="Choose your state" onChange={(e) => e.target.value && pick(e.target.value)} value={z?.manual ? z.state_id : ""} className="mt-3 w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground" data-testid="zone-manual-select">
          <option value="">{z ? "Wrong zone? Choose your state…" : denied ? "Choose your state…" : "Or choose your state…"}</option>
          {states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
      <Link to={"/clubs"} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary" data-testid="zone-my-clubs">Clubs in my zone →</Link>
    </div>
  );
}

export function SosDialog({ open, setOpen }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const posP = getPosition().catch(() => null);
    try {
      const r = (await api.post("/sos", { message: msg })).data;
      const mail = { sent: "email sent", failed: "email could not be sent", pending: "email being sent", none: "no email address on file" }[r.email_status] || "";
      const text = `${r.duplicate ? "SOS updated" : "SOS sent"}: ${r.notified} team member${r.notified === 1 ? "" : "s"} alerted in the app${mail ? `, ${mail}` : ""}`;
      if (!r.notified && r.email_status !== "sent") toast.error(`${text}. Please also call 112 or your club directly.`, { duration: 10000 });
      else (r.email_status === "failed" ? toast.warning : toast.success)(text, { duration: 8000 });
      window.dispatchEvent(new Event("nerm-sos"));
      setOpen(false); setMsg("");
      const pos = await posP;
      if (pos) {
        try {
          const l = (await api.post(`/sos/${r.id}/location`, pos)).data;
          if (l.notified || ["sent", "pending"].includes(l.email_status)) toast.success("Your location was added to the SOS and the team was alerted");
          else toast.warning("Location saved, but no team member could be alerted again. Please call 112 or your club directly.", { duration: 10000 });
        }
        catch { toast.error("Couldn't add your location – tap 'Share location' on the SOS banner", { duration: 10000 }); }
        window.dispatchEvent(new Event("nerm-sos"));
      }
      else toast.warning("Your location wasn't shared – tap 'Share location' on the SOS banner");
    } catch (e) { toast.error(`${errMsg(e)}. Please call 112 or your club directly.`); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent data-testid="sos-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2 text-[#b91c1c]"><AlertTriangle className="h-5 w-5" />Send SOS emergency alert</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Your name, phone, blood group, emergency contacts and current location go to the NERM Web Master and your club moderators straight away. For medical emergencies also call 112.</p>
        <Textarea value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="What happened? (optional)" maxLength={500} data-testid="sos-message" />
        <Button onClick={send} disabled={busy} className="bg-[#b91c1c] hover:bg-[#991b1b]" size="lg" data-testid="sos-send-btn">
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <AlertTriangle className="mr-2 h-4 w-4" />}Send SOS now
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function MySos() {
  const { user } = useAuth();
  const [s, setS] = useState(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem("nerm_sos_dismissed") || "");
  const uid = user?.id;
  const uidRef = useRef(uid);
  uidRef.current = uid;
  const load = useCallback(() => {
    const asked = uidRef.current;
    return api.get("/sos/mine").then((r) => {
      if (asked !== uidRef.current) return;
      const hour = new Date(Date.now() - 3600000).toISOString();
      const active = r.data.find((x) => x.status !== "resolved");
      if (active) sessionStorage.setItem("nerm_sos_active", asked); else sessionStorage.removeItem("nerm_sos_active");
      setS(active || r.data.find((x) => x.status === "resolved" && (x.resolved_at || "") > hour) || null);
      setOffline(false);
    }).catch(() => { if (asked === uidRef.current) setOffline(true); });
  }, []);
  useEffect(() => {
    setS(null); setOffline(false);
    if (!uid) return undefined;
    load();
    const t = setInterval(load, 20000);
    window.addEventListener("nerm-sos", load);
    return () => { clearInterval(t); window.removeEventListener("nerm-sos", load); };
  }, [uid, load]);
  if (user && !s && offline && sessionStorage.getItem("nerm_sos_active") === uid) return (
    <div className="bg-[#b91c1c] px-4 py-2 text-center text-sm font-semibold text-white" data-testid="my-sos-offline">Connection lost – can't show your SOS status. Retrying… If in danger, call 112.</div>
  );
  if (!user || !s || dismissed === s.id) return null;
  const sent = new Date(s.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (s.status === "resolved") {
    const close = () => { sessionStorage.setItem("nerm_sos_dismissed", s.id); setDismissed(s.id); };
    return (
      <div className="bg-[#1e4620] px-4 py-2.5 text-sm text-white" data-testid="my-sos-banner">
        <div className="mx-auto flex max-w-7xl items-center gap-3"><p data-testid="my-sos-status">Your SOS from {sent} was resolved{s.resolved_by ? ` by ${s.resolved_by}` : ""}.</p>
          <Button size="sm" variant="secondary" className="ml-auto" onClick={close} data-testid="my-sos-dismiss">OK</Button></div>
      </div>
    );
  }
  const share = async () => {
    setBusy(true);
    try {
      const r = (await api.post(`/sos/${s.id}/location`, await getPosition())).data;
      if (r.notified || ["sent", "pending"].includes(r.email_status)) toast.success(`Location shared: ${r.notified} team member${r.notified === 1 ? "" : "s"} alerted${r.email_status === "pending" ? ", email being sent" : ""}`);
      else toast.error("Location saved but no team member could be alerted. Please call 112 or your club directly.");
      load();
    } catch (e) { toast.error(e.response ? errMsg(e) : e.message); } finally { setBusy(false); }
  };
  const safe = async () => { try { await api.post(`/sos/${s.id}/status`, { status: "resolved" }); toast.success("Glad you're safe"); setS(null); } catch (e) { toast.error(errMsg(e)); } };
  const ack = s.status === "acknowledged";
  return (
    <div className={`sticky top-0 z-30 px-4 py-2.5 text-sm text-white ${ack ? "bg-[#854d0e]" : "bg-[#b91c1c]"}`} data-testid="my-sos-banner">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2">
        <p className="flex items-center gap-2 font-semibold" data-testid="my-sos-status"><AlertTriangle className="h-4 w-4" />
          {ack ? `Help is coming – ${s.acknowledged_by} acknowledged your SOS` : "SOS active – waiting for the team to acknowledge"}</p>
        <span className="text-xs opacity-85">Sent {sent} · {s.lat != null ? "Location shared" : "No location shared yet"} · {{ pending: "email sending…", sent: "email sent", failed: "email failed, in-app alert sent", none: "in-app alert only" }[s.email_status] || ""}</span>
        {offline && <span className="rounded bg-black/30 px-2 py-0.5 text-xs font-semibold" data-testid="my-sos-offline">Connection lost – status may be out of date</span>}
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="secondary" onClick={share} disabled={busy} data-testid="my-sos-share-location"><MapPin className="mr-1 h-4 w-4" />{s.lat != null ? "Update location" : "Share location"}</Button>
          <Button size="sm" variant="outline" className="border-white/60 bg-transparent text-white hover:bg-white/15 hover:text-white" onClick={safe} data-testid="my-sos-safe">I'm safe</Button>
        </div>
      </div>
    </div>
  );
}

export function SosFab() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  return (
    <>
      <button onClick={() => setOpen(true)} className="site-fab site-fab--sos fixed bottom-24 right-5 z-40 flex h-14 w-14 flex-col items-center justify-center rounded-full bg-[#b91c1c] text-[10px] font-bold text-white shadow-lg ring-4 ring-[#b91c1c]/25 transition-transform hover:scale-105 lg:bottom-6 lg:right-6" aria-label="SOS" data-testid="sos-fab">
        <AlertTriangle className="h-5 w-5" />SOS
      </button>
      <SosDialog open={open} setOpen={setOpen} />
    </>
  );
}

export function QuickActions() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  const mod = hasRole(user, "registration_admin", "club_moderator");
  return (
    <div className="rounded-xl border bg-card p-5" data-testid="quick-actions">
      <p className="font-display text-xl font-bold text-[var(--chocolate)]">Quick actions</p>
      <div className="mt-4 grid gap-3">
        {mod && <Button asChild size="lg" className="justify-start bg-[var(--mustard)] text-[var(--chocolate)] hover:bg-[#f0b93a]" data-testid="qa-start-club-ride"><Link to={"/rides?new=1"}><Bike className="mr-2 h-5 w-5" />Start a club ride</Link></Button>}
        <Button asChild size="lg" variant="secondary" className="justify-start" data-testid="qa-view-rides"><Link to={"/rides"}><Users className="mr-2 h-5 w-5" />View club rides</Link></Button>
        <Button size="lg" className="justify-start bg-[#b91c1c] hover:bg-[#991b1b]" onClick={() => setOpen(true)} data-testid="qa-sos"><AlertTriangle className="mr-2 h-5 w-5" />SOS</Button>
        {mod && <Button asChild size="lg" variant="outline" className="justify-start" data-testid="qa-sos-monitor"><Link to={"/sos-monitor"}><Radar className="mr-2 h-5 w-5" />SOS Monitor</Link></Button>}
      </div>
      <p className="mt-4 text-center text-sm italic text-muted-foreground">In the true spirit of the brotherhood, we watch for each other.</p>
      <SosDialog open={open} setOpen={setOpen} />
    </div>
  );
}

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;

export function InstallApp() {
  const { site } = useAuth();
  const [prompt, setPrompt] = useState(() => window.__nermInstall || null);
  const [done, setDone] = useState(isStandalone());
  useEffect(() => {
    const h = (e) => { e.preventDefault(); window.__nermInstall = e; setPrompt(e); };
    const ok = () => setDone(true);
    window.addEventListener("beforeinstallprompt", h);
    window.addEventListener("appinstalled", ok);
    return () => { window.removeEventListener("beforeinstallprompt", h); window.removeEventListener("appinstalled", ok); };
  }, []);
  const install = async () => {
    if (!prompt) { toast.info(isIos() ? "Tap the Share button, then 'Add to Home Screen'" : "Open your browser menu (⋮) and choose 'Install app' or 'Add to Home screen'"); return; }
    prompt.prompt();
    const r = await prompt.userChoice;
    if (r.outcome === "accepted") setDone(true);
    window.__nermInstall = null; setPrompt(null);
  };
  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-[var(--chocolate)] p-5 text-[#f4e7d3] sm:flex-row sm:items-center" data-testid="install-app-card">
      <img src="/api/app-icon/192.png" alt="" className="h-14 w-14 rounded-xl bg-white" />
      <div className="flex-1">
        <p className="font-semibold text-[var(--mustard)]">Install the {site?.settings?.app_short_name || "NERM"} app</p>
        <p className="text-sm opacity-85">{done ? "The app is installed on this device." : "Add NERM to your home screen for one-tap access to your pass, rides and SOS."}</p>
        {isIos() && !done && <p className="mt-1 flex items-center gap-1 text-xs opacity-75"><Share className="h-3.5 w-3.5" />On iPhone: Share → Add to Home Screen</p>}
      </div>
      {!done && <Button onClick={install} className="bg-[var(--mustard)] text-[var(--chocolate)] hover:bg-[#f0b93a]" data-testid="install-app-btn"><Download className="mr-2 h-4 w-4" />Install app</Button>}
    </div>
  );
}

export function DeleteAccount() {
  const { signOut } = useAuth();
  const [pw, setPw] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const del = async () => {
    setBusy(true);
    try { await api.post("/me/delete-account", { password: pw }); toast.success("Your account and personal data were deleted"); signOut(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="mt-8 rounded-lg border border-[#f6cccc] p-4" data-testid="delete-account-card">
      <p className="font-semibold text-[#991b1b]">Delete my account</p>
      <p className="mt-1 text-sm text-muted-foreground">Removes your name, contact details, emergency contacts, photo, bikes and address. Past attendance stays as “Deleted rider” for event records. This cannot be undone.</p>
      {!open ? <Button variant="outline" className="mt-3 border-[#f6cccc] text-[#991b1b]" onClick={() => setOpen(true)} data-testid="delete-account-open">Delete my account</Button> : (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Your password" className="max-w-xs" data-testid="delete-account-password" />
          <Button className="bg-[#b91c1c] hover:bg-[#991b1b]" disabled={!pw || busy} onClick={del} data-testid="delete-account-confirm">Permanently delete</Button>
          <Button variant="ghost" onClick={() => setOpen(false)}>Keep my account</Button>
        </div>
      )}
    </div>
  );
}

export const MapLink = ({ lat, lon }) => (lat == null ? <span className="text-muted-foreground">Location not shared</span> : (
  <a href={`https://www.google.com/maps?q=${lat},${lon}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline" data-testid="sos-map-link">
    <MapPin className="h-4 w-4" />{Number(lat).toFixed(4)}, {Number(lon).toFixed(4)}
  </a>
));
