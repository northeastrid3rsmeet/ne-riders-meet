import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Phone } from "lucide-react";
import { api, errMsg, fmtDate } from "@/lib/api";
import { Empty, PageHeader, Spinner } from "@/components/common";
import { MapLink } from "@/components/RiderTools";
import { Button } from "@/components/ui/button";

const TONE = { open: "bg-[#fef2f2] text-[#991b1b]", acknowledged: "bg-[#fffbeb] text-[#854d0e]", resolved: "bg-[#edf7ed] text-[#1e4620]" };

function SosRow({ s, reload }) {
  const set = async (status) => { try { await api.post(`/sos/${s.id}/status`, { status }); toast.success(`Marked ${status}`); reload(); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <div className={`rounded-lg border p-4 ${s.status === "open" ? "border-[#b91c1c]/40" : ""}`} data-testid={`sos-${s.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-2 font-semibold">{s.status === "open" && <AlertTriangle className="h-4 w-4 text-[#b91c1c]" />}{s.rider_name} <span className="tnum text-xs text-muted-foreground">{s.rider_code}</span></p>
          <p className="text-xs text-muted-foreground">{s.club_name || "Independent"} · {fmtDate(s.created_at, true)}</p>
        </div>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${TONE[s.status]}`} data-testid={`sos-status-${s.id}`}>{s.status}</span>
      </div>
      <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <p><MapLink lat={s.lat} lon={s.lon} /></p>
        <p>{s.phone ? <a href={`tel:${s.phone}`} className="inline-flex items-center gap-1 text-primary"><Phone className="h-4 w-4" />{s.phone}</a> : "No phone"}{s.blood_group && ` · Blood ${s.blood_group}`}</p>
        {s.message && <p className="sm:col-span-2">“{s.message}”</p>}
        {(s.emergency_contacts || []).length > 0 && <p className="text-xs text-muted-foreground sm:col-span-2">Emergency contacts: {s.emergency_contacts.map((c) => `${c.name || ""} ${c.phone || ""}`.trim()).join(" · ")}</p>}
        {s.acknowledged_by && <p className="text-xs text-muted-foreground">Acknowledged by {s.acknowledged_by}</p>}
        {s.resolved_by && <p className="text-xs text-muted-foreground">Resolved by {s.resolved_by}</p>}
        <p className="text-xs text-muted-foreground sm:col-span-2" data-testid={`sos-email-${s.id}`}>
          Email: {{ sent: `sent${s.email_via === "gmail" ? " from the NERM Gmail" : s.email_via === "backup" ? " from the backup address" : ""}`, failed: "could not be sent", pending: "sending…", none: "no email recipients" }[s.email_status] || "—"}
          {s.email_to?.length ? ` to ${s.email_to.length} responder${s.email_to.length === 1 ? "" : "s"}` : ""}
        </p>
        {s.email_via === "backup" && s.email_status === "sent" && <p className="text-xs text-[#854d0e] sm:col-span-2" data-testid={`sos-backup-${s.id}`}>Sent from the backup address – bounces can't be tracked for it. Phone responders if you're unsure they got it.</p>}
        {s.bounce_check_error && <p className="text-xs text-[#854d0e] sm:col-span-2" data-testid={`sos-bounce-error-${s.id}`}>Couldn't check for bounced emails right now (Gmail unavailable). Retrying automatically.</p>}
        {s.bounced?.length > 0 && (
          <div className="rounded-md border border-[#f6cccc] bg-[#fef2f2] p-3 text-sm text-[#991b1b] sm:col-span-2" data-testid={`sos-bounced-${s.id}`}>
            <p className="font-semibold">Email bounced – phone these responders:</p>
            {s.bounced.map((b) => (
              <p key={b.email} className="mt-1">{b.name || b.email}{b.phone ? <> · <a href={`tel:${b.phone}`} className="font-semibold underline">{b.phone}</a></> : " · no phone on file"} <span className="text-xs opacity-75">({b.email})</span></p>
            ))}
          </div>
        )}
      </div>
      {s.status !== "resolved" && <div className="mt-3 flex gap-2">
        {s.status === "open" && <Button size="sm" variant="outline" onClick={() => set("acknowledged")} data-testid={`sos-ack-${s.id}`}>Acknowledge</Button>}
        <Button size="sm" onClick={() => set("resolved")} data-testid={`sos-resolve-${s.id}`}>Mark resolved</Button>
      </div>}
    </div>
  );
}

export default function SosMonitor() {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => api.get("/sos").then((r) => { setItems(r.data); setErr(""); }).catch((e) => setErr(errMsg(e))), []);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);
  if (err && !items) return <div className="mx-auto max-w-3xl px-4 py-12"><Empty title="SOS Monitor unavailable" text={err} action={<Button onClick={load}>Try again</Button>} /></div>;
  if (!items) return <Spinner />;
  const open = items.filter((s) => s.status !== "resolved");
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <PageHeader title="SOS Monitor" sub="Emergency alerts from riders. Refreshes every 20 seconds." />
      {err && <div className="mb-4 rounded-md border border-[#f6cccc] bg-[#fef2f2] p-3 text-sm font-medium text-[#991b1b]" data-testid="sos-offline">Connection lost – new alerts may be missing. Retrying every 20 seconds… ({err})</div>}
      <p className="mb-3 text-sm font-semibold" data-testid="sos-open-count">{open.length} active alert{open.length === 1 ? "" : "s"}</p>
      {!items.length ? <Empty title="No SOS alerts" text="Riders are safe. Alerts appear here instantly." /> : <div className="space-y-3">{items.map((s) => <SosRow key={s.id} s={s} reload={load} />)}</div>}
    </div>
  );
}
