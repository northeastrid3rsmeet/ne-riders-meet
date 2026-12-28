import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { api, errMsg, fmtDate, hasRole, inr, publicFile, uploadFile, useFileUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Empty, Field, PageHeader, Spinner } from "@/components/common";
import { SimpleSelect } from "./AdminRegistrations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const CAT_LABEL = { merchandise: "Merchandise", pre_nerm_kit: "Pre-NERM Kit" };
const STATUS_LABEL = { payment_pending: "Awaiting payment", payment_review: "Payment under review", confirmed: "Confirmed", cancelled: "Cancelled" };
const FULFIL_LABEL = { processing: "Being prepared", shipped: "Shipped", delivered: "Delivered" };
const STATUS_OPTIONS = Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }));

const imgSrc = (path) => (!path ? null : /^(https?:|\/)/.test(path) ? path : publicFile(path));

function Proof({ path }) {
  const url = useFileUrl(path);
  if (!path) return <p className="text-sm text-muted-foreground">No screenshot</p>;
  if (!url) return <Spinner label="Loading proof…" />;
  return (
    <div>
      {path.endsWith(".pdf") ? <p className="text-sm">PDF proof</p> : <img src={url} alt="Payment proof" className="max-h-[380px] w-full rounded-md border object-contain" data-testid="store-payment-proof-image" />}
      <a href={url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm text-primary"><ExternalLink className="h-3.5 w-3.5" />Open full size</a>
    </div>
  );
}

const EMPTY_PRODUCT = { name: "", description: "", price: "", category: "merchandise", image_path: "", stock: "", active: true, sort: 0 };

function ProductDialog({ product, onClose, onSaved }) {
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setF(product ? { ...EMPTY_PRODUCT, ...product, stock: product.stock ?? "" } : { ...EMPTY_PRODUCT });
  }, [product]);
  if (!f) return null;
  const pick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try { const rec = await uploadFile(file, "site_asset"); setF((x) => ({ ...x, image_path: publicFile(rec.storage_path) })); toast.success("Image uploaded"); } catch (err) { toast.error(errMsg(err)); }
  };
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const payload = { ...f, price: Number(f.price), stock: f.stock === "" || f.stock === null ? null : Number(f.stock), sort: Number(f.sort) || 0 };
    try {
      if (product?.id) await api.put(`/admin/store/products/${product.id}`, payload);
      else await api.post("/admin/store/products", payload);
      toast.success(product?.id ? "Product updated" : "Product added");
      onSaved();
      onClose();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>{product?.id ? "Edit product" : "Add product"}</DialogTitle></DialogHeader>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2" data-testid="store-product-form">
          <div className="sm:col-span-2"><Field label="Product name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} maxLength={80} data-testid="product-name-input" /></Field></div>
          <Field label="Category">
            <Select value={f.category} onValueChange={(v) => setF({ ...f, category: v })}>
              <SelectTrigger data-testid="product-category-select"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CAT_LABEL).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Price (₹)"><Input type="number" min="1" step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} required data-testid="product-price-input" /></Field>
          <Field label="Stock (empty = unlimited)"><Input type="number" min="0" step="1" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} placeholder="Unlimited" data-testid="product-stock-input" /></Field>
          <Field label="Sort order (lower shows first)"><Input type="number" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })} data-testid="product-sort-input" /></Field>
          <div className="sm:col-span-2"><Field label="Description"><Textarea rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} data-testid="product-description-input" /></Field></div>
          <div className="sm:col-span-2">
            <Field label="Product image">
              <div className="flex flex-wrap items-center gap-3">
                {f.image_path && <img src={imgSrc(f.image_path)} alt="" className="h-20 w-20 rounded-md border bg-white object-cover" />}
                <label className="cursor-pointer rounded-md border border-dashed px-3 py-2 text-sm hover:bg-secondary" data-testid="product-image-upload">Upload image<input type="file" accept="image/*" className="hidden" onChange={pick} /></label>
                {f.image_path && <Button type="button" variant="ghost" size="sm" onClick={() => setF({ ...f, image_path: "" })}>Remove image</Button>}
              </div>
            </Field>
          </div>
          <div className="flex items-center justify-between rounded-md border px-3 py-2 sm:col-span-2">
            <div><p className="text-sm font-medium">Visible in the store</p><p className="text-xs text-muted-foreground">Switch off to hide it from customers without deleting.</p></div>
            <Switch checked={!!f.active} onCheckedChange={(v) => setF({ ...f, active: v })} data-testid="product-active-switch" />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy} data-testid="product-save-button">{busy ? "Saving…" : "Save product"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function OrderDialog({ id, onClose, onChanged }) {
  const { user } = useAuth();
  const [o, setO] = useState(null);
  const [f, setF] = useState({ received: "", reason: "" });
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get(`/admin/store/orders/${id}`).then((r) => { setO(r.data); setF((x) => ({ ...x, received: x.received || r.data.amount })); }).catch((e) => toast.error(errMsg(e))), [id]);
  useEffect(() => { load(); }, [load]);
  const act = async (fn, msg) => {
    setBusy(true);
    try { await fn(); toast.success(msg); load(); onChanged(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  if (!o) return <Dialog open onOpenChange={(x) => !x && onClose()}><DialogContent><Spinner /></DialogContent></Dialog>;
  const pay = o.payment || {};
  const canFin = hasRole(user, "finance_admin");
  const canFulfil = hasRole(user, "registration_admin", "finance_admin");
  const decide = (approve) => act(() => api.post(`/admin/store/orders/${o.id}/decision`, { approve, received_amount: approve ? Number(f.received) : null, reason: f.reason }), approve ? "Payment confirmed" : "Payment proof rejected");
  const fulfil = (status) => act(() => api.post(`/admin/store/orders/${o.id}/fulfillment`, { status }), `Marked ${FULFIL_LABEL[status]}`);
  return (
    <Dialog open onOpenChange={(x) => !x && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="admin-store-order-dialog">
        <DialogHeader><DialogTitle>Order {o.ref}</DialogTitle></DialogHeader>
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold" data-testid="admin-order-status">{STATUS_LABEL[o.status] || o.status}</span>
            {o.fulfillment && <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold">Delivery: {FULFIL_LABEL[o.fulfillment] || o.fulfillment}</span>}
            <span className="text-muted-foreground">Placed {fmtDate(o.created_at, true)}</span>
          </div>
          <div className="grid gap-1 rounded-lg border p-3">
            <p><span className="text-muted-foreground">Customer: </span>{o.user_name} · {o.user_email}</p>
            {o.phone && <p><span className="text-muted-foreground">Phone: </span>{o.phone}</p>}
            {o.address && <p className="whitespace-pre-line"><span className="text-muted-foreground">Delivery address: </span>{o.address}</p>}
            {o.note && <p className="whitespace-pre-line"><span className="text-muted-foreground">Note: </span>{o.note}</p>}
          </div>
          <div className="overflow-hidden rounded-lg border">
            {o.items.map((it) => (
              <div key={it.product_id} className="flex items-center justify-between gap-2 border-b p-2.5 last:border-0">
                <span>{it.name} <span className="text-muted-foreground">({CAT_LABEL[it.category] || it.category}) × {it.qty}</span></span>
                <span className="tnum font-medium">{inr(it.price * it.qty)}</span>
              </div>
            ))}
            <div className="flex items-center justify-between bg-secondary/60 px-2.5 py-2 font-semibold"><span>Total</span><span className="tnum">{inr(o.amount)}</span></div>
          </div>
          {o.last_rejection && <p className="rounded-md bg-[#fef2f2] p-3 text-[#991b1b]">Last rejection reason: {o.last_rejection}</p>}
          {pay.method && (
            <div className="rounded-lg border p-3">
              <p className="font-semibold">Payment</p>
              <p className="mt-1">Method: {pay.method}{pay.utr ? ` · UTR ${pay.utr}` : ""}{pay.reference ? ` · Ref ${pay.reference}` : ""}</p>
              {pay.received_amount != null && <p>Received: {inr(pay.received_amount)} of {inr(o.amount)}</p>}
              {pay.payer_name && <p>Payer: {pay.payer_name}{pay.paid_on ? ` · paid on ${pay.paid_on}` : ""}</p>}
              {pay.submitted_at && <p className="text-xs text-muted-foreground">Submitted {fmtDate(pay.submitted_at, true)}</p>}
              {pay.verified_by && <p className="text-xs text-muted-foreground">Verified by {pay.verified_by} on {fmtDate(pay.verified_at, true)}</p>}
              {pay.proof_path && <div className="mt-3"><Proof path={pay.proof_path} /></div>}
            </div>
          )}
          {o.status === "payment_review" && canFin && (
            <div className="space-y-3 rounded-lg border border-[#fcd34d] bg-[#fffbeb] p-3" data-testid="admin-order-decision">
              <p className="font-semibold">Check the payment proof</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Amount received (₹)"><Input type="number" min="0" step="0.01" value={f.received} onChange={(e) => setF({ ...f, received: e.target.value })} data-testid="admin-order-received-input" /></Field>
                <Field label="Reason (required to reject)"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. UTR not found" data-testid="admin-order-reason-input" /></Field>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy || f.received === ""} onClick={() => decide(true)} data-testid="admin-order-approve">Confirm payment</Button>
                <Button variant="destructive" disabled={busy || f.reason.trim().length < 3} onClick={() => decide(false)} data-testid="admin-order-reject">Reject proof</Button>
              </div>
            </div>
          )}
          {o.status === "confirmed" && canFulfil && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3" data-testid="admin-order-fulfillment">
              <p className="mr-auto text-sm font-semibold">Delivery status</p>
              {Object.entries(FULFIL_LABEL).map(([k, l]) => (
                <Button key={k} size="sm" variant={o.fulfillment === k ? "default" : "outline"} disabled={busy || o.fulfillment === k} onClick={() => fulfil(k)} data-testid={`admin-order-fulfil-${k}`}>{l}</Button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminStore() {
  const { user } = useAuth();
  const [products, setProducts] = useState(null);
  const [orders, setOrders] = useState(null);
  const [status, setStatus] = useState("");
  const [edit, setEdit] = useState(undefined);
  const [viewId, setViewId] = useState(null);
  const canEdit = hasRole(user, "registration_admin");

  const loadProducts = useCallback(() => api.get("/admin/store/products").then((r) => setProducts(r.data.products || [])).catch((e) => { toast.error(errMsg(e)); setProducts([]); }), []);
  const loadOrders = useCallback(() => api.get("/admin/store/orders", { params: status ? { status } : {} }).then((r) => setOrders(r.data.orders || [])).catch((e) => { toast.error(errMsg(e)); setOrders([]); }), [status]);
  useEffect(() => { loadProducts(); }, [loadProducts]);
  useEffect(() => { loadOrders(); }, [loadOrders]);

  const remove = async (p) => {
    if (!window.confirm(`Delete "${p.name}" from the store? Existing orders keep their copy of the item.`)) return;
    try { await api.delete(`/admin/store/products/${p.id}`); toast.success("Product deleted"); loadProducts(); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <div data-testid="admin-store">
      <PageHeader title="Store" sub="Merchandise & Pre-NERM kits, and their orders. Payments use the same three payment methods as registrations (Admin › Payments)." />
      <Tabs defaultValue="products">
        <TabsList className="mb-4">
          <TabsTrigger value="products" data-testid="admin-store-tab-products">Products{products ? ` (${products.length})` : ""}</TabsTrigger>
          <TabsTrigger value="orders" data-testid="admin-store-tab-orders">Orders{orders ? ` (${orders.length})` : ""}</TabsTrigger>
        </TabsList>
        <TabsContent value="products">
          <div className="mb-3 flex justify-end">
            {canEdit && <Button onClick={() => setEdit(null)} data-testid="admin-store-add-product"><Plus className="mr-1.5 h-4 w-4" />Add product</Button>}
          </div>
          {products === null ? <Spinner /> : products.length === 0 ? (
            <Empty title="No products yet" text="Add your first merchandise item or Pre-NERM kit and it will appear in the store straight away." />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {products.map((p) => (
                <div key={p.id} className="flex gap-3 rounded-xl border bg-card p-3" data-testid={`admin-product-${p.id}`}>
                  {p.image_path ? <img src={imgSrc(p.image_path)} alt="" className="h-20 w-20 shrink-0 rounded-md border object-cover" /> : <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-md bg-secondary text-xs text-muted-foreground">No image</div>}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{p.name}</p>
                    <p className="text-xs text-muted-foreground">{CAT_LABEL[p.category] || p.category} · {inr(p.price)} · {p.stock == null ? "Unlimited stock" : `${p.stock} in stock`}</p>
                    <p className={`mt-1 text-xs font-medium ${p.active ? "text-[#166534]" : "text-[#991b1e]"}`}>{p.active ? "Visible in store" : "Hidden"}</p>
                    {canEdit && (
                      <div className="mt-2 flex gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => setEdit(p)} data-testid={`admin-product-edit-${p.id}`}><Pencil className="mr-1 h-3.5 w-3.5" />Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => remove(p)} data-testid={`admin-product-delete-${p.id}`}><Trash2 className="h-3.5 w-3.5" /></Button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
        <TabsContent value="orders">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <SimpleSelect value={status} onChange={setStatus} options={STATUS_OPTIONS} placeholder="All statuses" testId="admin-store-order-status-filter" />
            <Button size="sm" variant="outline" onClick={loadOrders}>Refresh</Button>
          </div>
          {orders === null ? <Spinner /> : orders.length === 0 ? (
            <Empty title="No store orders" text="Orders placed in the store will appear here for payment checking and delivery." />
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full text-sm">
                <thead className="bg-secondary/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr><th className="p-3">Order</th><th className="p-3">Customer</th><th className="p-3">Items</th><th className="p-3">Total</th><th className="p-3">Status</th><th className="p-3" /></tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id} className="border-t align-top" data-testid={`admin-order-row-${o.id}`}>
                      <td className="p-3"><p className="font-semibold">{o.ref}</p><p className="text-xs text-muted-foreground">{fmtDate(o.created_at, true)}</p></td>
                      <td className="p-3"><p>{o.user_name}</p><p className="text-xs text-muted-foreground">{o.phone || o.user_email}</p></td>
                      <td className="max-w-[220px] p-3"><p className="line-clamp-2 text-xs">{o.items.map((i) => `${i.name} × ${i.qty}`).join(", ")}</p></td>
                      <td className="tnum p-3 font-medium">{inr(o.amount)}</td>
                      <td className="p-3"><p>{STATUS_LABEL[o.status] || o.status}</p>{o.fulfillment && <p className="text-xs text-muted-foreground">{FULFIL_LABEL[o.fulfillment]}</p>}</td>
                      <td className="p-3"><Button size="sm" variant="outline" onClick={() => setViewId(o.id)} data-testid={`admin-order-open-${o.id}`}>Open</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>
      {edit !== undefined && <ProductDialog product={edit} onClose={() => setEdit(undefined)} onSaved={loadProducts} />}
      {viewId && <OrderDialog id={viewId} onClose={() => setViewId(null)} onChanged={loadOrders} />}
    </div>
  );
}
