import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { RotateCw } from "lucide-react";
import { api, errMsg, fmtDate, hasRole } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { SendingSetup } from "@/pages/admin/AdminClubLogins";
import { Empty, PageHeader, Spinner } from "@/components/common";
import { Button } from "@/components/ui/button";

const TONE = { sent: "bg-[#edf7ed] text-[#1e4620]", failed: "bg-[#fef2f2] text-[#991b1b]", queued: "bg-[#fffbeb] text-[#854d0e]", skipped_test_address: "bg-secondary text-muted-foreground" };
const LABEL = { sent: "Sent", failed: "Failed", queued: "Sending", skipped_test_address: "Skipped (test address)" };
const KIND = { registration_verified: "Registration verified", registration_confirmed: "Registration confirmed", pay_now: "Payment reminder", payment_verified: "Payment verified" };

function Row({ e, reload }) {
  const [busy, setBusy] = useState(false);
  const resend = async () => {
    setBusy(true);
    try { const r = (await api.post(`/admin/emails/${e.id}/resend`)).data; r.status === "sent" ? toast.success("Email sent") : toast.error(`Still failing: ${r.error || r.status}`); reload(); }
    catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <tr className="border-t align-top" data-testid={`email-row-${e.id}`}>
      <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">{fmtDate(e.created_at, true)}</td>
      <td className="px-3 py-2"><p className="font-medium">{e.rider_name || "—"}</p><p className="text-xs text-muted-foreground">{e.to || ""}{e.rider_code ? ` · ${e.rider_code}` : ""}</p></td>
      <td className="px-3 py-2"><p>{KIND[e.kind] || e.kind}</p><p className="text-xs text-muted-foreground">{e.subject}</p></td>
      <td className="px-3 py-2">
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[e.status] || ""}`} data-testid={`email-status-${e.id}`}>{LABEL[e.status] || e.status}</span>
        {e.via && e.status === "sent" && <p className="mt-1 text-xs text-muted-foreground">{e.via === "gmail" ? "from NERM Gmail" : "from backup address"}</p>}
        {e.error && <p className="mt-1 max-w-xs text-xs text-[#991b1b]">{e.error}</p>}
        {e.attempts > 1 && <p className="text-xs text-muted-foreground">{e.attempts} attempts</p>}
      </td>
      <td className="px-3 py-2 text-right">{e.status === "failed" && <Button size="sm" onClick={resend} disabled={busy} data-testid={`email-resend-${e.id}`}><RotateCw className={`mr-1 h-4 w-4 ${busy ? "animate-spin" : ""}`} />Resend</Button>}</td>
    </tr>
  );
}

export default function AdminEmails() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const load = useCallback(() => api.get("/admin/emails", { params: status ? { status } : {} }).then((r) => { setData(r.data); setErr(""); }).catch((e) => setErr(errMsg(e))), [status]);
  useEffect(() => { load(); }, [load]);
  if (err && !data) return <Empty title="Couldn't load the email outbox" text={err} action={<Button onClick={load}>Try again</Button>} />;
  if (!data) return <Spinner />;
  const c = data.counts || {};
  return (
    <div>
      <PageHeader title="Email outbox" sub="Every confirmation email sent to riders from the NERM Gmail. Resend any that failed." />
      {hasRole(user) && <SendingSetup />}
      <div className="mb-4 flex flex-wrap gap-2">
        {[["", "All"], ["failed", "Failed"], ["sent", "Sent"], ["queued", "Sending"], ["skipped_test_address", "Skipped"]].map(([k, l]) => (
          <button key={k} onClick={() => setStatus(k)} className={`rounded-md px-3 py-1.5 text-sm font-medium ${status === k ? "bg-accent text-accent-foreground" : "bg-secondary"}`} data-testid={`email-filter-${k || "all"}`}>
            {l}{k && c[k] ? ` (${c[k]})` : ""}
          </button>))}
      </div>
      {!data.items.length ? <Empty title="No emails here yet" text="Emails appear when registrations are verified or payments are approved." /> : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm" data-testid="email-outbox-table">
            <thead className="bg-secondary text-left text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Rider</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">Status</th><th /></tr></thead>
            <tbody>{data.items.map((e) => <Row key={e.id} e={e} reload={load} />)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
