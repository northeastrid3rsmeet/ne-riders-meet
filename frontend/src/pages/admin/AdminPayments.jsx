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
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const B_STATUSES = ["payment_review", "slot_hold", "payment_pending", "awaiting_verification", "confirmed", "expired", "cancelled", "rejected", "refund_pending", "refunded"];
const LABEL = { payment_review: "Payment under review", slot_hold: "Slot on hold (payment failed)", payment_pending: "Awaiting payment", awaiting_verification: "Awaiting verification", confirmed: "Confirmed", expired: "Expired", cancelled: "Cancelled", rejected: "Rejected", refund_pending: "Refund pending", refunded: "Refunded" };

const KEY_FIELDS = {
  razorpay: [["RAZORPAY_KEY_ID", "Key ID (rzp_live_… or rzp_test_…)"], ["RAZORPAY_KEY_SECRET", "Key secret"], ["RAZORPAY_WEBHOOK_SECRET", "Webhook secret"]],
  sbi: [["SBI_EPAY_MERCHANT_ID", "Merchant ID"], ["SBI_EPAY_ENCRYPTION_KEY", "Encryption key"], ["SBI_EPAY_AGGREGATOR_ID", "Aggregator ID (usually SBIEPAY)"],
    ["SBI_EPAY_PAYMENT_URL", "Payment page URL (from SBI kit)"], ["SBI_EPAY_STATUS_URL", "Status query URL (from SBI kit)"]],
};

function KeyForm({ fields, onSave, testId }) {
  const [v, setV] = useState({});
  const [open, setOpen] = useState(false);
  if (!open) return <Button size="sm" variant="outline" className="mt-3" onClick={() => setOpen(true)} data-testid={`${testId}-keys-open`}>Add / change keys</Button>;
  return (
    <div className="mt-3 space-y-2" data-testid={`${testId}-keys`}>
      {fields.map(([k, l]) => <Field key={k} label={l}><Input type={/SECRET|KEY$/.test(k) && k !== "RAZORPAY_KEY_ID" ? "password" : "text"} autoComplete="off" value={v[k] || ""}
        onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder="leave empty to keep the saved value" data-testid={`${testId}-${k.toLowerCase()}`} /></Field>)}
      <div className="flex gap-2"><Button size="sm" onClick={async () => { if (await onSave({ keys: v })) { setV({}); setOpen(false); } }} data-testid={`${testId}-keys-save`}>Save keys</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Close</Button></div>
      <p className="text-[11px] text-muted-foreground">Saved keys are stored encrypted on the server and are never shown again.</p>
    </div>
  );
}

function MethodsCard() {
  const [m, setM] = useState(null);
  const load = useCallback(() => api.get("/payments/methods").then((r) => setM(r.data)).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const save = async (patch) => {
    try { setM((await api.put("/admin/payment-methods", patch)).data); toast.success("Payment methods saved"); return true; } catch (e) { toast.error(errMsg(e)); return false; }
  };
  if (!m) return null;
  const hook = `${window.location.origin}/api/payments/razorpay/webhook`;
  const Row = ({ title, on, onChange, keys, note, testId, fields }) => (
    <div className="rounded-lg border bg-card p-4 text-sm" data-testid={testId}>
      <div className="flex items-start justify-between gap-3"><p className="font-semibold">{title}</p><Switch checked={on} onCheckedChange={onChange} data-testid={`${testId}-switch`} /></div>
      {keys !== undefined && <p className="mt-2">Keys: <b className={keys ? "text-[#3b6e44]" : "text-[#854d0e]"} data-testid={`${testId}-keys-status`}>{keys ? "added" : "not added yet"}</b></p>}
      <p className="mt-1 break-words text-xs text-muted-foreground">{note}</p>
      {fields && <KeyForm fields={fields} onSave={save} testId={testId} />}
    </div>
  );
  return (
    <div className="mb-6" data-testid="payment-methods">
      <p className="mb-2 text-sm font-semibold">Payment methods</p>
      <div className="grid gap-3 md:grid-cols-3">
        <Row title="Razorpay (UPI, cards, netbanking)" on={m.razorpay.switched_on} onChange={(v) => save({ razorpay_enabled: v })} keys={m.razorpay.configured} testId="pm-razorpay" fields={KEY_FIELDS.razorpay}
          note={`Auto-captures and confirms instantly. In Razorpay, turn on auto-capture and add the webhook ${hook} (events payment.captured, payment.failed).${m.razorpay.key_id_hint ? ` Saved key: ${m.razorpay.key_id_hint}` : ""}`} />
        <Row title="SBI ePay" on={m.sbi_epay.switched_on} onChange={(v) => save({ sbi_epay_enabled: v })} keys={m.sbi_epay.configured} testId="pm-sbi" fields={KEY_FIELDS.sbi}
          note="Enter the details from SBI's merchant kit. Test on SBI's test system before switching on for riders." />
        <Row title="UPI / bank transfer (manual check)" on={m.manual} onChange={(v) => save({ manual_payment_enabled: v })} testId="pm-manual"
          note="Riders upload a payment screenshot and finance verifies it here." />
      </div>
      {(m.razorpay.switched_on && !m.razorpay.configured) || (m.sbi_epay.switched_on && !m.sbi_epay.configured) ? <p className="mt-2 text-xs text-[#854d0e]">Switched-on methods stay hidden from riders until their keys are added.</p> : null}
    </div>
  );
}

function HeldActions({ b, act }) {
  const [f, setF] = useState({ reference: "", amount: b.amount, hours: "", reason: "" });
  const go = (action, msg) => act(() => api.post(`/admin/bookings/${b.id}/payment-admin`, { action, reason: f.reason, reference: f.reference,
    amount: f.amount === "" ? null : Number(f.amount), hours: f.hours === "" ? null : Number(f.hours) }), msg);
  return (
    <div className="space-y-3 rounded-lg border border-[#f5c2c0] bg-[#fef2f2]/60 p-3" data-testid="held-actions">
      <p className="font-semibold">{b.status === "slot_hold" ? "Payment failed – slot on hold" : b.status === "expired" ? "Payment window ended" : "Unpaid booking"}</p>
      {b.hold_reason && <p className="text-xs text-muted-foreground">{b.hold_reason}</p>}
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="Payment ref / UTR"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} data-testid="held-ref" /></Field>
        <Field label="Amount (₹)"><Input type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} data-testid="held-amount" /></Field>
        <Field label="New pay window (hours)"><Input type="number" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} placeholder="event default" data-testid="held-hours" /></Field>
      </div>
      <Field label="Reason / note (required)"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} data-testid="held-reason" /></Field>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => go("confirm", "Payment confirmed – passes issued")} data-testid="held-confirm">Confirm payment</Button>
        <Button size="sm" variant="outline" onClick={() => go("reissue_payment", "Payment reissued – rider can pay again")} data-testid="held-reissue-payment">Reissue payment</Button>
        <Button size="sm" variant="outline" onClick={() => go("reissue_slot", "Slot reissued and kept on hold")} data-testid="held-reissue-slot">Reissue slot (hold)</Button>
        <Button size="sm" variant="ghost" onClick={() => go("edit", "Booking updated")} data-testid="held-edit">Save amount / window</Button>
      </div>
    </div>
  );
}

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
        {fin && ["slot_hold", "expired", "payment_pending", "cancelled"].includes(b.status) && <HeldActions b={b} act={act} />}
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
  const { user } = useAuth();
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
      <PageHeader title="Payments" sub="Online payments confirm automatically. Verify UPI / bank proofs and sort out failed payments here." />
      {hasRole(user, "registration_admin", "finance_admin") && <MethodsCard />}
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
