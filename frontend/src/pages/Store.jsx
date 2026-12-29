import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { CheckCircle2, Copy, Loader2, Minus, Plus, ShieldCheck, ShoppingBag, Truck, Upload } from "lucide-react";
import { api, errMsg, fmtDate, inr, publicFile, uploadFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Field, Spinner } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const CAT_LABEL = { merchandise: "Merchandise", pre_nerm_kit: "Pre-NERM Kit" };
const STATUS_LABEL = { payment_pending: "Awaiting payment", payment_review: "Payment under review", confirmed: "Confirmed", cancelled: "Cancelled" };
const STATUS_TONE = { payment_pending: "bg-[#fef9c3] text-[#854d0e]", payment_review: "bg-[#dbeafe] text-[#1e40af]", confirmed: "bg-[#dcfce7] text-[#166534]", cancelled: "bg-[#fee2e2] text-[#991b1b]" };
const FULFIL_LABEL = { processing: "Being prepared", shipped: "Shipped", delivered: "Delivered" };

const imgSrc = (path) => (!path ? null : /^(https?:|\/)/.test(path) ? path : publicFile(path));

function StatusBadge({ status }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[status] || "bg-secondary text-foreground"}`} data-testid={`order-status-${status}`}>{STATUS_LABEL[status] || status}</span>;
}

const Copyable = ({ label, value, testId }) => (
  <div className="flex items-center justify-between gap-3 border-b py-2 last:border-0">
    <div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="truncate font-medium" data-testid={testId}>{value || "—"}</p></div>
    {value && <button type="button" aria-label={`Copy ${label}`} onClick={() => { navigator.clipboard.writeText(value); toast.success(`${label} copied`); }} className="rounded p-1.5 hover:bg-secondary"><Copy className="h-4 w-4" /></button>}
  </div>
);

const loadRzp = () => new Promise((resolve, reject) => {
  if (window.Razorpay) return resolve();
  const s = document.createElement("script");
  s.src = "https://checkout.razorpay.com/v1/checkout.js";
  s.onload = resolve; s.onerror = () => reject(new Error("Could not load Razorpay. Check your connection."));
  document.body.appendChild(s);
});

function StoreOnlinePay({ order, info, reload }) {
  const [busy, setBusy] = useState("");
  const m = info || {};
  const rzpOn = m.razorpay?.enabled;
  const sbiOn = m.sbi_epay?.enabled;
  const rzp = async () => {
    setBusy("razorpay");
    try {
      await loadRzp();
      const o = (await api.post(`/store/orders/${order.id}/razorpay/order`)).data;
      const chk = new window.Razorpay({
        key: o.key_id, amount: o.amount, currency: o.currency, order_id: o.order_id, name: "NERM Store", description: o.description,
        prefill: { name: o.name, email: o.email, contact: o.phone }, theme: { color: getComputedStyle(document.documentElement).getPropertyValue("--terracotta").trim() || "#b3121b" },
        handler: async (resp) => {
          try {
            const v = (await api.post(`/store/orders/${order.id}/razorpay/verify`, resp)).data;
            if (v.success) toast.success("Payment received – order confirmed!"); else toast("Payment received, confirming with Razorpay…");
          } catch (err) { toast.error(errMsg(err)); }
          reload();
        },
        modal: { ondismiss: () => setBusy("") },
      });
      chk.on("payment.failed", async (resp) => {
        await api.post(`/store/orders/${order.id}/razorpay/failed`, { order_id: o.order_id, reason: resp.error?.description || "" }).catch(() => {});
        toast.error("Payment failed. You can try again.");
        reload();
      });
      chk.open();
    } catch (err) { toast.error(errMsg(err)); setBusy(""); }
  };
  const sbi = async () => {
    setBusy("sbi");
    try {
      const { action, fields } = (await api.post(`/store/orders/${order.id}/sbi-epay/start`)).data;
      const form = document.createElement("form");
      form.method = "POST"; form.action = action;
      Object.entries(fields).forEach(([k, v]) => { const i = document.createElement("input"); i.type = "hidden"; i.name = k; i.value = v; form.appendChild(i); });
      document.body.appendChild(form); form.submit();
    } catch (err) { toast.error(errMsg(err)); setBusy(""); }
  };
  if (!rzpOn && !sbiOn) return null;
  return (
    <div className="mt-5 rounded-lg border-2 border-primary/30 bg-accent/40 p-4" data-testid="store-online-pay">
      <p className="font-semibold">Pay online – instant confirmation</p>
      <p className="text-xs text-muted-foreground">Your order is confirmed as soon as the payment goes through.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {rzpOn && <Button onClick={rzp} disabled={!!busy} data-testid="store-pay-razorpay">{busy === "razorpay" ? "Opening…" : "Pay with Razorpay (UPI / card / netbanking)"}</Button>}
        {sbiOn && <Button variant="outline" onClick={sbi} disabled={!!busy} data-testid="store-pay-sbi-epay">{busy === "sbi" ? "Opening SBI ePay…" : "Pay with SBI ePay"}</Button>}
      </div>
    </div>
  );
}

function StoreManualPay({ order, info, reload }) {
  const d = info?.details || {};
  const [f, setF] = useState({ method: "upi", utr: "", proof_path: "", paid_on: "", payer_name: "" });
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const upiLink = d.upi_id && !d.upi_id.startsWith("[") ? `upi://pay?pa=${d.upi_id}&pn=${encodeURIComponent(d.payee_name || "NERM")}&am=${order.amount}&cu=INR&tn=${order.ref}` : null;
  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try { const rec = await uploadFile(file, "payment_proof"); setF((x) => ({ ...x, proof_path: rec.storage_path })); setFileName(file.name); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await api.post(`/store/orders/${order.id}/payment`, f); toast.success("Payment proof submitted"); reload(); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  if (info && info.manual === false) return null;
  return (
    <div className="mt-6" data-testid="store-manual-pay">
      {info && (info.razorpay?.enabled || info.sbi_epay?.enabled) && <p className="mt-2 text-sm font-semibold">Or pay {inr(order.amount)} by UPI / bank transfer and upload the proof</p>}
      <Tabs value={f.method} onValueChange={(v) => setF({ ...f, method: v })} className="mt-4">
        <TabsList><TabsTrigger value="upi" data-testid="store-pay-tab-upi">UPI</TabsTrigger><TabsTrigger value="bank" data-testid="store-pay-tab-bank">Bank transfer</TabsTrigger></TabsList>
        <TabsContent value="upi" className="grid gap-5 sm:grid-cols-[auto_1fr]">
          <div className="flex justify-center rounded-lg border-4 border-[var(--mustard)] bg-white p-3">
            {d.upi_qr_path ? <img src={publicFile(d.upi_qr_path)} alt="UPI QR" className="h-52 w-52 object-contain" />
              : upiLink ? <QRCodeSVG value={upiLink} size={200} /> : <p className="flex h-52 w-52 items-center text-center text-sm text-muted-foreground">UPI QR will be added by the NERM team</p>}
          </div>
          <div>
            <Copyable label="UPI ID" value={d.upi_id} testId="store-upi-id" />
            <Copyable label="Payee" value={d.payee_name} />
            <Copyable label="Amount" value={inr(order.amount)} />
            <Copyable label="Note / reference" value={order.ref} />
            {upiLink && <Button asChild variant="outline" className="mt-3 sm:hidden"><a href={upiLink}>Open UPI app</a></Button>}
          </div>
        </TabsContent>
        <TabsContent value="bank">
          <Copyable label="Account name" value={d.account_name} />
          <Copyable label="Account number" value={d.account_number} testId="store-bank-account" />
          <Copyable label="IFSC" value={d.ifsc} />
          <Copyable label="Bank" value={d.bank_name} />
          <Copyable label="Branch" value={d.branch} />
          <Copyable label="Amount" value={inr(order.amount)} />
          <Copyable label="Note / reference" value={order.ref} />
        </TabsContent>
      </Tabs>
      {d.payment_instructions && <p className="mt-4 text-sm text-muted-foreground">{d.payment_instructions}</p>}
      <form onSubmit={submit} className="mt-6 grid gap-4 border-t pt-5 sm:grid-cols-2">
        <Field label="UTR / transaction reference"><Input value={f.utr} onChange={(e) => setF({ ...f, utr: e.target.value.replace(/\s/g, "") })} required minLength={6} data-testid="store-payment-utr-input" /></Field>
        <Field label="Paid on"><Input type="date" value={f.paid_on} onChange={(e) => setF({ ...f, paid_on: e.target.value })} data-testid="store-payment-date-input" /></Field>
        <Field label="Payer name (as in bank / UPI)"><Input value={f.payer_name} onChange={(e) => setF({ ...f, payer_name: e.target.value })} data-testid="store-payment-payer-input" /></Field>
        <Field label="Payment screenshot">
          <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm hover:bg-secondary" data-testid="store-payment-proof-upload">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : f.proof_path ? <CheckCircle2 className="h-4 w-4 text-[#3b6e44]" /> : <Upload className="h-4 w-4" />}
            <span className="truncate">{fileName || "Upload JPG / PNG / PDF"}</span>
            <input type="file" accept="image/*,application/pdf" className="hidden" onChange={onFile} data-testid="store-payment-proof-input" />
          </label>
        </Field>
        <div className="flex justify-end sm:col-span-2">
          <Button type="submit" size="lg" disabled={busy || !f.proof_path || f.utr.length < 6} data-testid="store-payment-submit-button">Submit payment proof</Button>
        </div>
      </form>
    </div>
  );
}

function OrderDetail({ id, onBack, onChanged }) {
  const [order, setOrder] = useState(null);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get(`/store/orders/${id}`).then((r) => { setOrder(r.data); setError(""); }).catch((e) => setError(errMsg(e))), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.get("/store/payment-info").then((r) => setInfo(r.data)).catch(() => {}); }, []);
  const cancel = async () => {
    setBusy(true);
    try { await api.post(`/store/orders/${id}/cancel`); toast.success("Order cancelled"); load(); onChanged?.(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  if (error) return <div className="rounded-xl border bg-card p-6 text-center"><p className="text-sm text-muted-foreground">{error}</p><Button variant="outline" className="mt-4" onClick={onBack}>Back to store</Button></div>;
  if (!order) return <Spinner label="Loading order…" />;
  const pay = order.payment || {};
  return (
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm" data-testid="store-order-detail">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--chocolate)] px-5 py-4 text-[#f4e7d3] sm:px-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--mustard)]">Order {order.ref}</p>
          <p className="font-display text-xl font-bold">{order.status === "confirmed" ? "Order confirmed" : order.status === "payment_review" ? "Payment under review" : order.status === "cancelled" ? "Order cancelled" : "Complete your payment"}</p>
          <p className="mt-0.5 text-xs opacity-80">Placed {fmtDate(order.created_at, true)}</p>
        </div>
        <StatusBadge status={order.status} />
      </div>
      <div className="space-y-5 p-5 sm:p-6">
        {order.status === "confirmed" && (
          <div className="flex items-start gap-3 rounded-xl border border-[#86efac] bg-[#f0fdf4] p-4" data-testid="store-order-confirmed">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#166534]" />
            <div className="text-sm">
              <p className="font-semibold text-[#166534]">Payment confirmed – thank you!</p>
              <p className="text-[#166534]/90">Paid by {pay.method || "online payment"}{pay.reference ? ` · Ref ${pay.reference}` : ""}. {FULFIL_LABEL[order.fulfillment] ? `Status: ${FULFIL_LABEL[order.fulfillment]}.` : ""} Keep this order number for any queries.</p>
            </div>
          </div>
        )}
        {order.status === "payment_review" && (
          <div className="rounded-xl border border-[#bfdbfe] bg-[#eff6ff] p-4 text-sm text-[#1e40af]" data-testid="store-order-review">
            <p className="font-semibold">Payment proof received</p>
            <p>We are checking your payment (UTR {pay.utr}). This page updates as soon as the NERM team confirms it.</p>
          </div>
        )}
        {order.status === "payment_pending" && order.last_rejection && (
          <p className="rounded-md bg-[#fef2f2] p-3 text-sm text-[#991b1b]" data-testid="store-payment-rejection">Your previous proof was rejected: {order.last_rejection}. Please submit again.</p>
        )}
        {order.status === "cancelled" && <p className="rounded-md bg-secondary p-3 text-sm text-muted-foreground">This order was cancelled. You can place a new order from the store.</p>}

        <div className="overflow-hidden rounded-xl border">
          {order.items.map((it) => (
            <div key={it.product_id} className="flex items-center gap-3 border-b p-3 last:border-0">
              {it.image_path ? <img src={imgSrc(it.image_path)} alt="" className="h-12 w-12 rounded-md border object-cover" /> : <div className="flex h-12 w-12 items-center justify-center rounded-md bg-secondary"><ShoppingBag className="h-5 w-5 text-muted-foreground" /></div>}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{it.name}</p>
                <p className="text-xs text-muted-foreground">{CAT_LABEL[it.category] || it.category} · {it.qty} × {inr(it.price)}</p>
              </div>
              <p className="tnum font-semibold">{inr(it.price * it.qty)}</p>
            </div>
          ))}
          <div className="flex items-center justify-between bg-secondary/60 px-3 py-2.5">
            <span className="text-sm font-semibold">Total</span>
            <span className="tnum font-display text-lg font-bold text-[var(--terracotta)]" data-testid="store-order-total">{inr(order.amount)}</span>
          </div>
        </div>

        {(order.phone || order.address) && (
          <div className="grid gap-1 text-sm sm:grid-cols-2">
            {order.phone && <p><span className="text-muted-foreground">Phone: </span>{order.phone}</p>}
            {order.address && <p className="whitespace-pre-line sm:col-span-2"><span className="text-muted-foreground">Delivery address: </span>{order.address}</p>}
            {order.note && <p className="whitespace-pre-line sm:col-span-2"><span className="text-muted-foreground">Note: </span>{order.note}</p>}
          </div>
        )}

        {order.status === "payment_pending" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-secondary/40 p-4">
              <div>
                <p className="text-sm text-muted-foreground">Amount to pay</p>
                <p className="tnum font-display text-2xl font-bold text-primary" data-testid="store-order-amount">{inr(order.amount)}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={cancel} disabled={busy} data-testid="store-order-cancel">Cancel order</Button>
            </div>
            <StoreOnlinePay order={order} info={info} reload={load} />
            <StoreManualPay order={order} info={info} reload={load} />
            {info && !info.manual && !info.razorpay?.enabled && !info.sbi_epay?.enabled && <p className="text-sm text-muted-foreground">Online payment is being set up. Please contact the NERM team to complete this order.</p>}
          </>
        )}

        <div>
          <Button variant="outline" onClick={onBack} data-testid="store-order-back">Back to store</Button>
        </div>
      </div>
    </section>
  );
}

export default function Store() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const orderId = params.get("order");
  const paidFlag = params.get("payment");
  const [products, setProducts] = useState(null);
  const [info, setInfo] = useState(null);
  const [orders, setOrders] = useState([]);
  const [cart, setCart] = useState({});
  const [cat, setCat] = useState("all");
  const [checkout, setCheckout] = useState(false);
  const [form, setForm] = useState({ phone: "", address: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("shop");

  const loadOrders = useCallback(() => {
    if (!user) { setOrders([]); return; }
    api.get("/store/orders").then((r) => setOrders(r.data.orders || [])).catch(() => {});
  }, [user]);
  useEffect(() => {
    api.get("/store/products").then((r) => setProducts(r.data.products || [])).catch((e) => { toast.error(errMsg(e)); setProducts([]); });
    api.get("/store/payment-info").then((r) => setInfo(r.data)).catch(() => {});
  }, []);
  useEffect(() => { loadOrders(); }, [loadOrders]);
  useEffect(() => { if (user) setForm((f) => ({ ...f, phone: f.phone || user.phone || "" })); }, [user]);
  useEffect(() => {
    if (!paidFlag) return;
    if (paidFlag === "success") toast.success("Payment received – your order is confirmed!");
    else if (paidFlag === "failed") toast.error("Payment was not completed. You can try again below.");
    const next = new URLSearchParams(params); next.delete("payment"); setParams(next, { replace: true });
  }, [paidFlag]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => (products || []).filter((p) => cat === "all" || p.category === cat), [products, cat]);
  const cartItems = useMemo(() => Object.entries(cart).map(([id, qty]) => ({ product: (products || []).find((p) => p.id === id), qty })).filter((x) => x.product), [cart, products]);
  const total = cartItems.reduce((s, x) => s + x.product.price * x.qty, 0);
  const count = cartItems.reduce((s, x) => s + x.qty, 0);

  const bump = (id, d) => setCart((c) => {
    const p = (products || []).find((x) => x.id === id);
    const max = p?.stock != null ? Math.min(20, p.stock) : 20;
    const q = Math.max(0, Math.min(max, (c[id] || 0) + d));
    const next = { ...c };
    if (q <= 0) delete next[id]; else next[id] = q;
    return next;
  });

  const placeOrder = async (e) => {
    e.preventDefault();
    if (!user) { navigate("/login"); return; }
    setBusy(true);
    try {
      const created = (await api.post("/store/orders", { ...form, items: Object.entries(cart).map(([product_id, qty]) => ({ product_id, qty })) })).data;
      setCart({});
      setCheckout(false);
      setTab("orders");
      loadOrders();
      setParams({ order: created.id });
      toast.success(`Order ${created.ref} created – complete your payment`);
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };

  const openOrder = (id) => { setParams({ order: id }); };
  const backToStore = () => { setParams({}); loadOrders(); };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8" data-testid="store-page">
      <section className="relative mb-6 overflow-hidden rounded-2xl bg-[var(--chocolate)] px-6 py-8 text-[#f4e7d3] shadow-sm sm:px-10 sm:py-10">
        <div className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-[var(--mustard)]/15 blur-2xl" aria-hidden="true" />
        <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-[var(--mustard)]">NERM Store</p>
        <h1 className="mt-1 font-display text-3xl font-bold leading-tight sm:text-4xl">Merchandise &amp; Pre-NERM Kits</h1>
        <p className="mt-2 max-w-2xl text-sm opacity-90 sm:text-base">Official NERM merchandise and Pre-NERM kits, delivered to your club or address. Pay by UPI, bank transfer, Razorpay or SBI ePay.</p>
      </section>

      {orderId ? (
        <OrderDetail id={orderId} onBack={backToStore} onChanged={loadOrders} />
      ) : (
        <>
          <Tabs value={tab} onValueChange={setTab} className="mb-5">
            <TabsList>
              <TabsTrigger value="shop" data-testid="store-tab-shop">Shop</TabsTrigger>
              <TabsTrigger value="orders" data-testid="store-tab-orders">My orders{orders.length ? ` (${orders.length})` : ""}</TabsTrigger>
            </TabsList>

            <TabsContent value="shop" className="mt-5">
              <div className="mb-5 flex flex-wrap gap-2">
                {[["all", "All"], ["merchandise", "Merchandise"], ["pre_nerm_kit", "Pre-NERM Kit"]].map(([id, label]) => (
                  <button key={id} type="button" onClick={() => setCat(id)} data-testid={`store-filter-${id}`}
                    className={`rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${cat === id ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-secondary"}`}>{label}</button>
                ))}
              </div>

              {products === null ? <Spinner label="Loading store…" /> : shown.length === 0 ? (
                <div className="rounded-2xl border bg-card p-10 text-center" data-testid="store-empty">
                  <ShoppingBag className="mx-auto h-10 w-10 text-muted-foreground" />
                  <p className="mt-3 font-display text-xl font-bold">The store is being stocked</p>
                  <p className="mt-1 text-sm text-muted-foreground">New merchandise and Pre-NERM kits will appear here soon. Check back shortly.</p>
                </div>
              ) : (
                <div className="grid gap-5 lg:grid-cols-[1fr_330px]">
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {shown.map((p) => {
                      const q = cart[p.id] || 0;
                      const out = p.stock === 0;
                      return (
                        <article key={p.id} className="flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm" data-testid={`product-${p.id}`}>
                          <div className="relative flex h-44 items-center justify-center bg-secondary/60">
                            {p.image_path ? <img src={imgSrc(p.image_path)} alt={p.name} className="h-full w-full object-cover" /> : <ShoppingBag className="h-12 w-12 text-muted-foreground/50" />}
                            <span className="absolute left-3 top-3 rounded-full bg-[var(--chocolate)] px-2.5 py-0.5 text-[11px] font-semibold text-[#f4e7d3]">{CAT_LABEL[p.category] || p.category}</span>
                          </div>
                          <div className="flex flex-1 flex-col p-4">
                            <h2 className="font-display text-lg font-bold leading-tight">{p.name}</h2>
                            <p className="mt-1 line-clamp-3 flex-1 text-sm text-muted-foreground">{p.description || "Official NERM item."}</p>
                            <div className="mt-3 flex items-center justify-between gap-2">
                              <p className="tnum font-display text-xl font-bold text-[var(--terracotta)]">{inr(p.price)}</p>
                              {p.stock != null && !out && p.stock <= 10 && <span className="text-xs font-medium text-[#854d0e]">Only {p.stock} left</span>}
                            </div>
                            {out ? <Button disabled className="mt-3" variant="outline">Out of stock</Button>
                              : q > 0 ? (
                                <div className="mt-3 flex items-center justify-between rounded-md border px-2 py-1.5">
                                  <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => bump(p.id, -1)} aria-label={`Remove one ${p.name}`} data-testid={`cart-minus-${p.id}`}><Minus className="h-4 w-4" /></Button>
                                  <span className="tnum font-semibold" data-testid={`cart-qty-${p.id}`}>{q}</span>
                                  <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => bump(p.id, 1)} aria-label={`Add one ${p.name}`} data-testid={`cart-plus-${p.id}`}><Plus className="h-4 w-4" /></Button>
                                </div>
                              ) : <Button type="button" className="mt-3" onClick={() => bump(p.id, 1)} data-testid={`add-to-cart-${p.id}`}><Plus className="mr-1.5 h-4 w-4" />Add to cart</Button>}
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  <aside className="h-fit rounded-2xl border bg-card p-5 shadow-sm lg:sticky lg:top-20" data-testid="store-cart">
                    <p className="flex items-center gap-2 font-display text-lg font-bold"><ShoppingBag className="h-5 w-5 text-primary" />Your cart{count > 0 ? ` (${count})` : ""}</p>
                    {cartItems.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Your cart is empty. Add something from the store.</p> : (
                      <>
                        <div className="mt-3 space-y-2">
                          {cartItems.map(({ product, qty }) => (
                            <div key={product.id} className="flex items-center justify-between gap-2 text-sm">
                              <span className="min-w-0 truncate">{product.name} <span className="text-muted-foreground">× {qty}</span></span>
                              <span className="tnum shrink-0 font-medium">{inr(product.price * qty)}</span>
                            </div>
                          ))}
                        </div>
                        <div className="mt-3 flex items-center justify-between border-t pt-3">
                          <span className="font-semibold">Total</span>
                          <span className="tnum font-display text-xl font-bold text-[var(--terracotta)]" data-testid="cart-total">{inr(total)}</span>
                        </div>
                        {!checkout ? (
                          <Button className="mt-4 w-full" size="lg" onClick={() => { if (!user) navigate("/login"); else setCheckout(true); }} data-testid="store-checkout-button">{user ? "Proceed to checkout" : "Log in to checkout"}</Button>
                        ) : (
                          <form onSubmit={placeOrder} className="mt-4 grid gap-3 border-t pt-4" data-testid="store-checkout-form">
                            <Field label="Phone number"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="10-digit mobile number" data-testid="store-checkout-phone" /></Field>
                            <Field label="Delivery address / club pickup note"><Textarea rows={3} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="House / club address, city, state, PIN" data-testid="store-checkout-address" /></Field>
                            <Field label="Note for the team (optional)"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="T-shirt size, club name, etc." data-testid="store-checkout-note" /></Field>
                            <div className="flex gap-2">
                              <Button type="submit" className="flex-1" disabled={busy} data-testid="store-place-order-button">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Place order"}</Button>
                              <Button type="button" variant="ghost" onClick={() => setCheckout(false)}>Back</Button>
                            </div>
                            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5" />You will choose UPI, bank transfer, Razorpay or SBI ePay on the next step.</p>
                          </form>
                        )}
                      </>
                    )}
                  </aside>
                </div>
              )}
            </TabsContent>

            <TabsContent value="orders" className="mt-5">
              {!user ? (
                <div className="rounded-2xl border bg-card p-8 text-center">
                  <p className="font-semibold">Log in to see your store orders</p>
                  <Button className="mt-3" onClick={() => navigate("/login")} data-testid="store-login-button">Log in</Button>
                </div>
              ) : orders.length === 0 ? (
                <div className="rounded-2xl border bg-card p-8 text-center">
                  <Truck className="mx-auto h-9 w-9 text-muted-foreground" />
                  <p className="mt-2 font-semibold">No orders yet</p>
                  <p className="text-sm text-muted-foreground">Your merchandise and Pre-NERM kit orders will appear here.</p>
                </div>
              ) : (
                <div className="grid gap-3">
                  {orders.map((o) => (
                    <button key={o.id} type="button" onClick={() => openOrder(o.id)} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 text-left transition-colors hover:bg-secondary/40" data-testid={`store-order-${o.id}`}>
                      <div className="min-w-0">
                        <p className="font-semibold">{o.ref} <span className="ml-1 text-xs font-normal text-muted-foreground">{fmtDate(o.created_at, true)}</span></p>
                        <p className="mt-0.5 truncate text-sm text-muted-foreground">{o.items.map((i) => `${i.name} × ${i.qty}`).join(", ")}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="tnum font-semibold">{inr(o.amount)}</span>
                        <StatusBadge status={o.status} />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
