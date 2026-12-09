import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { CheckCircle2, Clock, Copy, Loader2, Upload } from "lucide-react";
import { api, errMsg, fmtDate, inr, publicFile, uploadFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Empty, Field, PageHeader, Spinner, StatusPill } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function Bookings() {
  const [items, setItems] = useState(null);
  useEffect(() => { api.get("/me/bookings").then((r) => setItems(r.data)); }, []);
  if (!items) return <Spinner />;
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <PageHeader title="My bookings" sub="Every booking you made or are part of, newest first.">
        <Button asChild data-testid="bookings-new"><Link to="/register">New registration</Link></Button>
      </PageHeader>
      {!items.length ? <Empty title="No bookings yet" text="Your NERM registrations will show up here." /> : (
        <div className="space-y-3">
          {items.map((b) => (
            <Link key={b.id} to={`/bookings/${b.id}`} className="block rounded-lg border bg-card p-4 transition-colors hover:border-primary/40" data-testid={`booking-card-${b.ref}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="tnum font-semibold">{b.ref}</p><p className="text-xs text-muted-foreground">{b.event_title} · {fmtDate(b.created_at, true)}</p></div>
                <div className="flex items-center gap-3"><span className="tnum font-semibold">{inr(b.amount)}</span><StatusPill status={b.status} /></div>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{b.registrations.map((r) => `${r.rider_name} (${r.package_name})`).join(" · ")}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Countdown({ deadline }) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, new Date(deadline) - new Date()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [deadline]);
  const h = Math.floor(left / 3600000), m = Math.floor((left % 3600000) / 60000), s = Math.floor((left % 60000) / 1000);
  return (
    <div className="flex items-center gap-2 rounded-md bg-[var(--chocolate)] px-4 py-2 text-[var(--mustard)]" data-testid="payment-countdown">
      <Clock className="h-4 w-4" /><span className="text-sm">Slots held for</span>
      <span className="tnum font-semibold">{String(h).padStart(2, "0")}:{String(m).padStart(2, "0")}:{String(s).padStart(2, "0")}</span>
    </div>
  );
}

const Copyable = ({ label, value, testId }) => (
  <div className="flex items-center justify-between gap-3 border-b py-2 last:border-0">
    <div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="truncate font-medium" data-testid={testId}>{value || "—"}</p></div>
    {value && <button type="button" aria-label={`Copy ${label}`} onClick={() => { navigator.clipboard.writeText(value); toast.success(`${label} copied`); }} className="rounded p-1.5 hover:bg-secondary"><Copy className="h-4 w-4" /></button>}
  </div>
);

function PaymentDesk({ b, reload }) {
  const ev = b.event;
  const [f, setF] = useState({ method: "upi", utr: "", proof_path: "", paid_on: "", payer_name: "" });
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const upiLink = ev.upi_id && !ev.upi_id.startsWith("[") ? `upi://pay?pa=${ev.upi_id}&pn=${encodeURIComponent(ev.payee_name || "NERM")}&am=${b.amount}&cu=INR&tn=${b.ref}` : null;
  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try { const rec = await uploadFile(file, "payment_proof"); setF((x) => ({ ...x, proof_path: rec.storage_path })); setFileName(file.name); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await api.post(`/bookings/${b.id}/payment`, f); toast.success("Payment proof submitted"); reload(); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <section className="rounded-lg border bg-card p-4 sm:p-6" data-testid="payment-desk">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm text-muted-foreground">Amount to pay</p><p className="tnum text-3xl font-semibold text-primary" data-testid="payment-amount">{inr(b.amount)}</p></div>
        {b.payment_deadline && <Countdown deadline={b.payment_deadline} />}
      </div>
      {b.last_rejection && <p className="mt-4 rounded-md bg-[#fef2f2] p-3 text-sm text-[#991b1b]" data-testid="payment-rejection">Your previous proof was rejected: {b.last_rejection}. Please submit again.</p>}
      <Tabs value={f.method} onValueChange={(v) => setF({ ...f, method: v })} className="mt-5">
        <TabsList><TabsTrigger value="upi" data-testid="pay-tab-upi">UPI</TabsTrigger><TabsTrigger value="bank" data-testid="pay-tab-bank">Bank transfer</TabsTrigger></TabsList>
        <TabsContent value="upi" className="grid gap-5 sm:grid-cols-[auto_1fr]">
          <div className="flex justify-center rounded-lg border-4 border-[var(--mustard)] bg-white p-3" data-testid="upi-qr">
            {ev.upi_qr_path ? <img src={publicFile(ev.upi_qr_path)} alt="UPI QR" className="h-52 w-52 object-contain" />
              : upiLink ? <QRCodeSVG value={upiLink} size={200} /> : <p className="flex h-52 w-52 items-center text-center text-sm text-muted-foreground">UPI QR will be added by the NERM team</p>}
          </div>
          <div>
            <Copyable label="UPI ID" value={ev.upi_id} testId="upi-id" />
            <Copyable label="Payee" value={ev.payee_name} />
            <Copyable label="Note / reference" value={b.ref} />
            {upiLink && <Button asChild variant="outline" className="mt-3 sm:hidden"><a href={upiLink}>Open UPI app</a></Button>}
          </div>
        </TabsContent>
        <TabsContent value="bank">
          <Copyable label="Account name" value={ev.account_name} />
          <Copyable label="Account number" value={ev.account_number} testId="bank-account" />
          <Copyable label="IFSC" value={ev.ifsc} />
          <Copyable label="Bank" value={ev.bank_name} />
          <Copyable label="Branch" value={ev.branch} />
        </TabsContent>
      </Tabs>
      {ev.payment_instructions && <p className="mt-4 text-sm text-muted-foreground">{ev.payment_instructions}</p>}
      <form onSubmit={submit} className="mt-6 grid gap-4 border-t pt-5 sm:grid-cols-2">
        <Field label="UTR / transaction reference"><Input value={f.utr} onChange={(e) => setF({ ...f, utr: e.target.value.replace(/\s/g, "") })} required minLength={6} data-testid="payment-utr-input" /></Field>
        <Field label="Paid on"><Input type="date" value={f.paid_on} onChange={(e) => setF({ ...f, paid_on: e.target.value })} data-testid="payment-date-input" /></Field>
        <Field label="Payer name (as in bank / UPI)"><Input value={f.payer_name} onChange={(e) => setF({ ...f, payer_name: e.target.value })} data-testid="payment-payer-input" /></Field>
        <Field label="Payment screenshot">
          <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm hover:bg-secondary" data-testid="payment-proof-upload">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : f.proof_path ? <CheckCircle2 className="h-4 w-4 text-[#3b6e44]" /> : <Upload className="h-4 w-4" />}
            <span className="truncate">{fileName || "Upload JPG / PNG / PDF"}</span>
            <input type="file" accept="image/*,application/pdf" className="hidden" onChange={onFile} data-testid="payment-proof-input" />
          </label>
        </Field>
        <div className="sm:col-span-2 flex justify-end">
          <Button type="submit" size="lg" disabled={busy || !f.proof_path || f.utr.length < 6} data-testid="payment-submit-button">Submit payment proof</Button>
        </div>
      </form>
    </section>
  );
}

const Timeline = ({ history }) => (
  <ol className="relative space-y-4 border-l-2 border-[var(--mustard)] pl-5" data-testid="booking-timeline">
    {[...(history || [])].reverse().map((h, i) => (
      <li key={i} className="relative">
        <span className="absolute -left-[27px] top-1 h-3 w-3 rotate-45 bg-primary" />
        <p className="text-sm font-medium">{h.note}</p>
        <p className="text-xs text-muted-foreground">{fmtDate(h.at, true)} · {h.by}</p>
      </li>
    ))}
  </ol>
);

export function BookingDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [b, setB] = useState(null);
  const load = useCallback(() => api.get(`/bookings/${id}`).then((r) => setB(r.data)).catch((e) => toast.error(errMsg(e))), [id]);
  useEffect(() => { load(); }, [load]);
  if (!b) return <Spinner />;
  const owner = b.created_by === user.id;
  const cancel = async () => {
    if (!window.confirm("Cancel this booking? The slots will be released.")) return;
    try { await api.post(`/bookings/${b.id}/cancel`); toast.success("Booking cancelled"); load(); } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <PageHeader title={`Booking ${b.ref}`} sub={`${b.event.title} · created ${fmtDate(b.created_at, true)} by ${b.created_by_name}`}>
        <StatusPill status={b.status} testId="booking-status" />
      </PageHeader>
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          {b.status === "awaiting_verification" && <div className="rounded-lg border border-[#f5e1a4] bg-[#fffbeb] p-4 text-sm text-[#854d0e]">Your club moderator / state SPOC is verifying the riders. The payment window opens once everyone is verified.</div>}
          {b.status === "payment_review" && <div className="rounded-lg border border-[#cfe0fb] bg-[#eff6ff] p-4 text-sm text-[#1e40af]" data-testid="payment-review-note">Payment proof received (UTR {b.payment?.utr}). The NERM team is verifying it – usually within a day.</div>}
          {b.status === "confirmed" && <div className="rounded-lg border border-[#cfe5cf] bg-[#edf7ed] p-4 text-sm text-[#1e4620]">Confirmed! Receipt {b.receipt_no}. Passes are in each rider's <Link to="/profile" className="font-semibold underline">My NERM</Link>.</div>}
          {b.status === "payment_pending" && owner && <PaymentDesk b={b} reload={load} />}
          <section className="rounded-lg border bg-card">
            <div className="border-b px-4 py-3 font-semibold">Riders</div>
            {b.registrations.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 last:border-0" data-testid={`booking-reg-${r.code}`}>
                <div><p className="font-medium">{r.rider_name} <span className="text-xs text-muted-foreground">{r.rider_code}</span></p>
                  <p className="text-xs text-muted-foreground">{r.code} · {r.package_name} · {r.club_name || "Independent"}</p>
                  {r.verification?.remarks && <p className="text-xs text-[#854d0e]">Note: {r.verification.remarks}</p>}</div>
                <div className="flex items-center gap-3"><span className="tnum text-sm">{inr(r.price)}</span><StatusPill status={r.status} /></div>
              </div>
            ))}
            <div className="flex justify-between bg-secondary/60 px-4 py-3 font-semibold"><span>Total</span><span className="tnum">{inr(b.amount)}</span></div>
          </section>
          {owner && ["awaiting_verification", "payment_pending"].includes(b.status) && (
            <Button variant="outline" className="text-destructive" onClick={cancel} data-testid="booking-cancel-button">Cancel booking</Button>
          )}
        </div>
        <aside className="space-y-4 rounded-lg border bg-card p-4 sm:p-6">
          <p className="font-semibold">Status timeline</p>
          <Timeline history={b.history} />
          {b.event.refund_policy && <details className="text-sm"><summary className="cursor-pointer font-medium">Refund policy</summary><p className="mt-2 whitespace-pre-line text-muted-foreground">{b.event.refund_policy}</p></details>}
        </aside>
      </div>
    </div>
  );
}
