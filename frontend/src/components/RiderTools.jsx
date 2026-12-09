import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle, Bike, Download, Loader2, LocateFixed, MapPin, Radar, Share, Users } from "lucide-react";
import { api, errMsg, hasRole } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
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
  useEffect(() => { if (z?.state_id && onZone) onZone(z.state_id); }, [z, onZone]);
  const detect = async () => {
    setBusy(true);
    try {
      const r = await api.post("/zone/detect", await getPosition());
      sessionStorage.setItem("nerm_zone", JSON.stringify(r.data)); setZ(r.data);
    } catch (e) { toast.error(e.response ? errMsg(e) : e.message); } finally { setBusy(false); }
  };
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
      {z && <p className="text-xs opacity-70" data-testid="zone-coords">(Lat: {z.lat}, Lon: {z.lon}){z.place_state && !z.in_north_east ? ` · ${z.place_state}` : ""}</p>}
      {z?.in_north_east ? (
        <div className="mt-4 grid grid-cols-3 gap-2 text-center text-sm" data-testid="zone-stats">
          {[["Clubs", z.clubs], ["Members", z.members], ["Online", z.online]].map(([l, v]) => (
            <div key={l} className={`rounded-md py-2 ${dark ? "bg-white/10" : "bg-secondary"}`}><p className="tnum text-xl font-bold">{v}</p><p className="text-xs opacity-75">{l}</p></div>))}
        </div>
      ) : <p className="mt-3 text-sm opacity-75">Zone member and club stats appear here once your location is detected.</p>}
      <Link to="/clubs" className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary" data-testid="zone-my-clubs">Clubs in my zone →</Link>
    </div>
  );
}

export function SosDialog({ open, setOpen }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    let pos = {};
    try { pos = await getPosition(); } catch { toast.warning("Sending SOS without your location"); }
    try {
      const r = await api.post("/sos", { ...pos, message: msg });
      toast.success(r.data.duplicate ? "Your SOS is already active – help has been alerted" : "SOS sent to the Web Master and your club moderators");
      setOpen(false); setMsg("");
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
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

export function SosFab() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  return (
    <>
      <button onClick={() => setOpen(true)} className="fixed bottom-5 right-5 z-40 flex h-14 w-14 flex-col items-center justify-center rounded-full bg-[#b91c1c] text-[10px] font-bold text-white shadow-lg ring-4 ring-[#b91c1c]/25 transition-transform hover:scale-105" aria-label="SOS" data-testid="sos-fab">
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
        {mod && <Button asChild size="lg" className="justify-start bg-[var(--mustard)] text-[var(--chocolate)] hover:bg-[#f0b93a]" data-testid="qa-start-club-ride"><Link to="/rides?new=1"><Bike className="mr-2 h-5 w-5" />Start a club ride</Link></Button>}
        <Button asChild size="lg" variant="secondary" className="justify-start" data-testid="qa-view-rides"><Link to="/rides"><Users className="mr-2 h-5 w-5" />View club rides</Link></Button>
        <Button size="lg" className="justify-start bg-[#b91c1c] hover:bg-[#991b1b]" onClick={() => setOpen(true)} data-testid="qa-sos"><AlertTriangle className="mr-2 h-5 w-5" />SOS</Button>
        {mod && <Button asChild size="lg" variant="outline" className="justify-start" data-testid="qa-sos-monitor"><Link to="/sos-monitor"><Radar className="mr-2 h-5 w-5" />SOS Monitor</Link></Button>}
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

export const MapLink = ({ lat, lon }) => (lat == null ? <span className="text-muted-foreground">Location not shared</span> : (
  <a href={`https://www.google.com/maps?q=${lat},${lon}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline" data-testid="sos-map-link">
    <MapPin className="h-4 w-4" />{Number(lat).toFixed(4)}, {Number(lon).toFixed(4)}
  </a>
));
