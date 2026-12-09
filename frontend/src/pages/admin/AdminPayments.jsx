import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ExternalLink, Search } from "lucide-react";
import { api, errMsg, fmtDate, hasRole, inr, useFileUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Empty, Field, PageHeader, Spinner, StatusPill } from "@/components/common";
import { useAdmin } from "./AdminLayout";
import { SimpleSelect } from "./AdminRegistrations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const B_STATUSES = ["payment_review", "payment_pending", "awaiting_verification", "confirmed", "expired", "cancelled", "rejected", "refund_pending", "refunded"];
const LABEL = { payment_review: "Payment under review", payment_pending: "Awaiting payment", awaiting_verification: "Awaiting verification", confirmed: "Confirmed", expired: "Expired", cancelled: "Cancelled", rejected: "Rejected", refund_pending: "Refund pending", refunded: "Refunded" };

function Proof({ path }) {
  const url = useFileUrl(path);
  if (!path) return <p className="text-sm text-muted-foreground">No screenshot</p>;
  if (!url) return <Spinner label="Loading proof…" />;
  return (
    <div>
      {path.endsWith(".pdf") ? <p className="text-sm">PDF proof</p> : <img src={url} alt="Payment proof" className="max-h-[420px] w-full rounded-md border object-contain" data-testid="payment-proof-image" />}
      <a href={url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm text-primary"><ExternalLink className="h-3.5 w-3.5" />Open full size</a>
    </div>
  );
}

function BookingDialog({ id, onClose, onChanged }) {
  const { user } = useAuth();
  const [b, setB] = useState(null);
  const [f, setF] = useState({ reason: "", received_amount: "", ref: "", amount: "", release: true });
  const load = useCallback(() => api.get(`/admin/bookings/${id}`).then((r) => { setB(r.data); setF((x) => ({ ...x, received_amount: r.data.amount, amount: r.data.amount })); }), [id]);
  useEffect(() => { load(); }, [load]);
  const act = async (fn, msg) => { try { await fn(); toast.success(msg); load(); onChanged(); } catch (e) { toast.error(errMsg(e)); } };
  if (!b) return <Spinner />;
  const fin = hasRole(user, "finance_admin");
  const p = b.payment || {};
  return (
    <div className="grid gap-5 text-sm md:grid-cols-2" data-testid="booking-dialog">
      <div className="space-y-3">
        <div className="flex items-center justify-between"><p className="tnum text-lg font-semibold">{b.ref}</p><StatusPill status={b.status} /></div>
        <p className="text-muted-foreground">By {b.created_by_name} · {b.booking_type} · {fmtDate(b.created_at, true)}</p>
        <div className="rounded-lg border">
          {b.registrations.map((r) => <div key={r.id} className="flex justify-between gap-2 border-b px-3 py-2 last:border-0"><span>{r.rider_name} <span className="text-xs text-muted-foreground">{r.package_name}</span></span><span className="tnum">{inr(r.price)}</span></div>)}
          <div className="flex justify-between bg-secondary px-3 py-2 font-semibold"><span>Expected amount</span><span className="tnum">{inr(b.amount)}</span></div>
        </div>
        <dl className="grid grid-cols-2 gap-2 rounded-lg border p-3">
          {[["Method", p.method], ["UTR", p.utr], ["Paid on", p.paid_on], ["Payer", p.payer_name], ["Submitted", fmtDate(p.submitted_at, true)], ["Verified by", p.verified_by], ["Receipt", b.receipt_no], ["Refund", b.refund ? `${inr(b.refund.amount)} · ${b.refund.reference}` : null]]
            .map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="break-all font-medium" data-testid={`pay-${k.toLowerCase().replace(/\s/g, "-")}`}>{v || "—"}</dd></div>)}
        </dl>
        {b.payment_attempts?.length > 1 && <p className="text-xs text-muted-foreground">{b.payment_attempts.length} proofs submitted for this booking.</p>}
      </div>
      <div className="space-y-4">
        <Proof path={p.proof_path} />
        {fin && b.status === "payment_review" && (
          <div className="space-y-3 rounded-lg border border-primary/30 bg-accent/40 p-3">
            <Field label="Amount received (₹)"><Input type="number" value={f.received_amount} onChange={(e) => setF({ ...f, received_amount: e.target.value })} data-testid="pay-received-amount" /></Field>
            <Field label="Remarks / rejection reason"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} data-testid="pay-reason" /></Field>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => act(() => api.post(`/admin/bookings/${id}/payment-decision`, { approve: true, reason: f.reason, received_amount: Number(f.received_amount) }), "Payment approved – passes issued")} data-testid="pay-approve">Approve & issue passes</Button>
              <Button size="sm" variant="outline" className="text-destructive" onClick={() => act(() => api.post(`/admin/bookings/${id}/payment-decision`, { approve: false, reason: f.reason }), "Payment rejected")} data-testid="pay-reject">Reject proof</Button>
            </div>
          </div>
        )}
        {fin && ["confirmed", "refund_pending", "cancelled", "payment_review"].includes(b.status) && (
          <div className="space-y-3 rounded-lg border p-3">
            <p className="font-semibold">Refund</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input type="number" placeholder="Amount" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} data-testid="refund-amount" />
              <Input placeholder="Refund reference" value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} data-testid="refund-ref" />
            </div>
            <Input placeholder="Reason (required)" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
            <label className="flex items-center gap-2"><Checkbox checked={f.release} onCheckedChange={(v) => setF({ ...f, release: !!v })} />Cancel registrations and release slots</label>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => act(() => api.post(`/admin/bookings/${id}/refund`, { action: "request", amount: Number(f.amount), reference: f.ref, reason: f.reason, release_slots: f.release }), "Refund marked pending")} data-testid="refund-request">Mark refund pending</Button>
              <Button size="sm" variant="outline" onClick={() => act(() => api.post(`/admin/bookings/${id}/refund`, { action: "complete", amount: Number(f.amount), reference: f.ref, reason: f.reason, release_slots: f.release }), "Refund recorded")} data-testid="refund-complete">Record refund done</Button>
            </div>
          </div>
        )}
        {hasRole(user, "registration_admin") && !["cancelled", "refunded", "expired"].includes(b.status) && (
          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { const reason = window.prompt("Reason for cancelling this booking?"); if (reason) act(() => api.post(`/admin/bookings/${id}/cancel`, { reason }), "Booking cancelled"); }} data-testid="admin-cancel-booking">Cancel booking</Button>
        )}
        <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}

export default function AdminPayments() {
  const { eventId } = useAdmin();
  const [status, setStatus] = useState("payment_review");
  const [q, setQ] = useState("");
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => {
    if (!eventId) return;
    api.get("/admin/bookings", { params: { event_id: eventId, status: status || undefined, q: q || undefined, size: 100 } }).then((r) => setData(r.data));
  }, [eventId, status, q]);
  useEffect(() => { load(); }, [load]);
  return (
    <div>
      <PageHeader title="Payments" sub="Verify UPI / bank transfer proofs against your bank statement." />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search booking ref, UTR or name" value={q} onChange={(e) => setQ(e.target.value)} data-testid="pay-search" /></div>
        <SimpleSelect value={status} onChange={setStatus} placeholder="All bookings" testId="pay-filter-status" options={B_STATUSES.map((s) => ({ value: s, label: LABEL[s] }))} />
      </div>
      {!data ? <Spinner /> : !data.items.length ? <Empty title="Nothing here" text={status === "payment_review" ? "No payment proofs are waiting for review." : "No bookings match."} /> : (
        <div className="overflow-hidden rounded-lg border bg-card">
          {data.items.map((b) => (
            <button key={b.id} onClick={() => setOpen(b.id)} className="flex w-full flex-wrap items-center justify-between gap-3 border-b px-4 py-3 text-left text-sm last:border-0 hover:bg-secondary/60" data-testid={`pay-row-${b.ref}`}>
              <span><b className="tnum">{b.ref}</b><span className="block text-xs text-muted-foreground">{b.created_by_name} · {b.registrations.length} rider(s) · UTR {b.payment?.utr || "—"}</span></span>
              <span className="flex items-center gap-3"><span className="tnum font-semibold">{inr(b.amount)}</span><StatusPill status={b.status} /></span>
            </button>
          ))}
        </div>
      )}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader><DialogTitle>Booking payment</DialogTitle></DialogHeader>
          {open && <BookingDialog id={open} onClose={() => setOpen(null)} onChanged={load} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
