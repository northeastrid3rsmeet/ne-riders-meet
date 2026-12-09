import { useCallback, useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { toast } from "sonner";
import { Camera, CameraOff, CheckCircle2, Search, XCircle, AlertTriangle } from "lucide-react";
import { api, errMsg, fmtDate } from "@/lib/api";
import { Avatar, Field, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const LOOK = {
  valid: ["bg-[#2f6b3a]", CheckCircle2], checked_in: ["bg-[#2f6b3a]", CheckCircle2],
  already_used: ["bg-[#b7791f]", AlertTriangle], not_confirmed: ["bg-[#b7791f]", AlertTriangle],
  revoked: ["bg-[#9b1c1c]", XCircle], wrong_event: ["bg-[#9b1c1c]", XCircle], invalid: ["bg-[#9b1c1c]", XCircle],
};

function Result({ r, onAdmit, onNext }) {
  const [bg, Icon] = LOOK[r.result] || LOOK.invalid;
  return (
    <div className={`rounded-xl p-5 text-white ${bg}`} data-testid="gate-result">
      <div className="flex items-center gap-3"><Icon className="h-10 w-10" /><div><p className="text-xl font-bold" data-testid="gate-result-status">{r.result.replace("_", " ").toUpperCase()}</p><p className="text-sm opacity-90">{r.message}</p></div></div>
      {r.rider_name && (
        <div className="mt-4 flex items-center gap-4 rounded-lg bg-white/10 p-3">
          <Avatar path={r.photo_path} name={r.rider_name} className="h-16 w-16 text-lg" />
          <div className="text-sm"><p className="text-lg font-semibold">{r.rider_name}</p><p>{r.rider_code} · {r.registration_code}</p><p>{r.package} · {r.club}</p>
            <p>Blood group {r.blood_group || "—"} · Bike {r.bike_reg_no || "—"}</p></div>
        </div>
      )}
      <div className="mt-4 flex gap-2">
        {r.result === "valid" && <Button className="bg-white text-[#2f6b3a] hover:bg-white/90" onClick={onAdmit} data-testid="gate-admit-button">Admit & check in</Button>}
        <Button variant="outline" className="border-white/60 bg-transparent text-white hover:bg-white/10" onClick={onNext} data-testid="gate-next-button">Scan next</Button>
      </div>
    </div>
  );
}

export default function GateScanner() {
  const [events, setEvents] = useState([]);
  const [eventId, setEventId] = useState(localStorage.getItem("nerm_admin_event") || "");
  const [gate, setGate] = useState(localStorage.getItem("nerm_gate") || "Main Gate");
  const [code, setCode] = useState("");
  const [res, setRes] = useState(null);
  const [last, setLast] = useState(null);
  const [cam, setCam] = useState(false);
  const [recent, setRecent] = useState(null);
  const scanner = useRef(null);
  const busy = useRef(false);

  useEffect(() => { api.get("/admin/events").then((r) => { setEvents(r.data); if (!eventId && r.data[0]) setEventId(r.data[0].id); }); }, [eventId]);
  const loadRecent = useCallback(() => eventId && api.get("/admin/gate/recent", { params: { event_id: eventId } }).then((r) => setRecent(r.data)), [eventId]);
  useEffect(() => { loadRecent(); }, [loadRecent]);

  const scan = useCallback(async (payload, commit = false) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await api.post("/admin/gate/scan", { ...payload, event_id: eventId, gate, commit });
      setRes(r.data); setLast(payload);
      if (navigator.vibrate) navigator.vibrate(r.data.result === "valid" || r.data.result === "checked_in" ? 80 : [80, 60, 80]);
      if (commit) loadRecent();
    } catch (e) { toast.error(errMsg(e)); } finally { busy.current = false; }
  }, [eventId, gate, loadRecent]);

  const stopCam = useCallback(async () => {
    if (scanner.current) { try { await scanner.current.stop(); } catch { /* already stopped */ } scanner.current = null; }
    setCam(false);
  }, []);
  const startCam = async () => {
    setRes(null);
    setCam(true);
    setTimeout(async () => {
      try {
        scanner.current = new Html5Qrcode("qr-reader");
        await scanner.current.start({ facingMode: "environment" }, { fps: 10, qrbox: 240 }, (text) => { stopCam(); scan({ token: text }); });
      } catch { toast.error("Camera not available – use manual lookup"); setCam(false); }
    }, 50);
  };
  useEffect(() => () => { stopCam(); }, [stopCam]);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Gate scanner" sub={recent ? `${recent.checked_in} of ${recent.expected} confirmed riders checked in` : ""} />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Field label="Event"><Select value={eventId} onValueChange={setEventId}><SelectTrigger data-testid="gate-event-select"><SelectValue placeholder="Event" /></SelectTrigger>
          <SelectContent>{events.map((e) => <SelectItem key={e.id} value={e.id}>{e.title}</SelectItem>)}</SelectContent></Select></Field>
        <Field label="Gate name"><Input value={gate} onChange={(e) => { setGate(e.target.value); localStorage.setItem("nerm_gate", e.target.value); }} data-testid="gate-name-input" /></Field>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="overflow-hidden rounded-xl border-4 border-[var(--chocolate)] bg-black">
            <div id="qr-reader" className={cam ? "min-h-[300px]" : "hidden"} />
            {!cam && <div className="flex h-[300px] items-center justify-center"><Button size="lg" onClick={startCam} data-testid="gate-start-camera"><Camera className="mr-2 h-5 w-5" />Start camera</Button></div>}
          </div>
          {cam && <Button variant="outline" onClick={stopCam} data-testid="gate-stop-camera"><CameraOff className="mr-2 h-4 w-4" />Stop camera</Button>}
          <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) scan({ code }); }} className="flex gap-2">
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Manual: registration ID or Rider ID" data-testid="gate-manual-input" />
            <Button type="submit" variant="outline" data-testid="gate-manual-submit"><Search className="mr-1 h-4 w-4" />Look up</Button>
          </form>
        </div>
        <div className="space-y-4">
          {res ? <Result r={res} onAdmit={() => scan(last, true)} onNext={() => { setRes(null); setCode(""); startCam(); }} />
            : <div className="flex h-40 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">Scan a pass to see the result</div>}
          <div className="rounded-lg border bg-card">
            <p className="border-b px-4 py-2.5 text-sm font-semibold">Recent scans</p>
            {(recent?.items || []).map((s) => (
              <div key={s.id} className="flex justify-between gap-2 border-b px-4 py-2 text-xs last:border-0"><span><b>{s.rider_name}</b> · {s.registration_code}</span><span>{s.result.replace("_", " ")} · {fmtDate(s.scanned_at, true)}</span></div>
            ))}
            {!recent?.items?.length && <p className="px-4 py-3 text-sm text-muted-foreground">No scans yet</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
