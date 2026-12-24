import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2, Upload } from "lucide-react";
import { api, errMsg, inr, publicFile, uploadFile } from "@/lib/api";
import { Field, PageHeader, Spinner } from "@/components/common";
import { useAdmin } from "./AdminLayout";
import { SimpleSelect } from "./AdminRegistrations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function FormGrid({ spec, value, onChange, cols = "sm:grid-cols-2" }) {
  return (
    <div className={`grid gap-4 ${cols}`}>
      {spec.map(([k, label, type = "text", opts]) => (
        <div key={k} className={type === "textarea" ? "sm:col-span-2" : ""}>
          <Field label={label}>
            {type === "textarea" ? <Textarea rows={3} value={value[k] ?? ""} onChange={(e) => onChange({ ...value, [k]: e.target.value })} data-testid={`f-${k}`} />
              : type === "switch" ? <div className="pt-1"><Switch checked={!!value[k]} onCheckedChange={(v) => onChange({ ...value, [k]: v })} data-testid={`f-${k}`} /></div>
              : type === "image" ? <ImageUpload label="" path={value[k]} purpose="club_logo" onUploaded={(p) => onChange({ ...value, [k]: p })} testId={`f-${k}`} />
              : type === "select" ? <SimpleSelect value={value[k]} onChange={(v) => onChange({ ...value, [k]: v })} placeholder="Select" options={opts} className="w-full" testId={`f-${k}`} />
              : <Input type={type} value={value[k] ?? ""} onChange={(e) => onChange({ ...value, [k]: type === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value })} data-testid={`f-${k}`} />}
          </Field>
        </div>
      ))}
    </div>
  );
}

export function ImageUpload({ label, path, onUploaded, purpose = "site_asset", testId }) {
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try { const rec = await uploadFile(file, purpose); onUploaded(rec.storage_path); toast.success("Uploaded – remember to save"); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <Field label={label}>
      <div className="flex items-center gap-3">
        {path && <img src={publicFile(path)} alt="" className="h-16 w-16 rounded border object-contain" />}
        <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm hover:bg-secondary" data-testid={testId}>
          <Upload className="h-4 w-4" />{busy ? "Uploading…" : path ? "Replace" : "Upload"}
          <input type="file" accept="image/*" className="hidden" onChange={pick} />
        </label>
        {path && <Button type="button" variant="ghost" size="sm" onClick={() => onUploaded("")}>Remove</Button>}
      </div>
    </Field>
  );
}

const DETAILS = [["title", "Title"], ["code", "Event code"], ["edition_year", "Edition year", "number"], ["reg_prefix", "Registration ID prefix"],
  ["venue", "Venue"], ["map_url", "Map link"], ["start_date", "Start date", "date"], ["end_date", "End date", "date"], ["capacity", "Total capacity", "number"],
  ["hold_hours", "Payment window (hours)", "number"], ["max_riders_per_booking", "Max riders per friends booking", "number"], ["club_booking_max", "Max riders per club booking", "number"],
  ["status", "Status", "select", ["draft", "open", "closed", "completed"].map((v) => ({ value: v, label: v }))], ["require_verification", "Require club / state verification", "switch"],
  ["tagline", "Tagline"], ["privacy_version", "Privacy notice version"], ["description", "Description", "textarea"], ["rules_text", "Event rules", "textarea"],
  ["refund_policy", "Refund policy", "textarea"], ["privacy_notice", "Privacy notice (shown at registration)", "textarea"], ["pass_instructions", "Pass instructions", "textarea"]];
const PAYMENT = [["upi_id", "UPI ID"], ["payee_name", "Payee name"], ["account_name", "Account holder name"], ["account_number", "Account number"],
  ["ifsc", "IFSC"], ["bank_name", "Bank"], ["branch", "Branch"], ["payment_instructions", "Payment instructions", "textarea"]];

const toLocal = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d) ? "" : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function Rows({ items, spec, onSave, onDelete, onAdd, addLabel, testId }) {
  const [rows, setRows] = useState(items);
  useEffect(() => { setRows(items); }, [items]);
  return (
    <div className="space-y-3" data-testid={testId}>
      {rows.map((r, i) => (
        <div key={r.id} className="rounded-lg border p-4">
          <FormGrid spec={spec} value={r} onChange={(v) => setRows(rows.map((x, j) => (j === i ? v : x)))} cols="sm:grid-cols-2 lg:grid-cols-3" />
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={() => onSave(r)} data-testid={`${testId}-save-${i}`}>Save</Button>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => onDelete(r)} data-testid={`${testId}-delete-${i}`}><Trash2 className="mr-1 h-4 w-4" />Delete</Button>
          </div>
        </div>
      ))}
      <Button variant="outline" onClick={onAdd} data-testid={`${testId}-add`}><Plus className="mr-1 h-4 w-4" />{addLabel}</Button>
    </div>
  );
}

function Quotas({ ev, reload }) {
  const [clubs, setClubs] = useState([]);
  const [vals, setVals] = useState({});
  useEffect(() => { api.get("/admin/clubs/all").then((r) => setClubs(r.data)); }, []);
  useEffect(() => { setVals(Object.fromEntries(ev.quotas.map((q) => [q.club_id, q.quota]))); }, [ev]);
  const save = async (club_id) => {
    try { await api.put(`/admin/events/${ev.id}/quotas`, { club_id, quota: vals[club_id] === "" ? null : vals[club_id] }); toast.success("Quota saved"); reload(); } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div className="space-y-2" data-testid="quota-list">
      <p className="text-sm text-muted-foreground">Leave empty for no club limit. Quotas count every active registration of the club's riders.</p>
      {clubs.map((c) => (
        <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-md border px-3 py-2">
          <span className="flex-1 text-sm font-medium">{c.name} <span className="text-xs text-muted-foreground">{c.club_type}</span></span>
          <Input type="number" className="w-28" value={vals[c.id] ?? ""} onChange={(e) => setVals({ ...vals, [c.id]: e.target.value })} placeholder="No limit" data-testid={`quota-${c.id}`} />
          <Button size="sm" variant="outline" onClick={() => save(c.id)}>Save</Button>
        </div>
      ))}
    </div>
  );
}

function Editions() {
  const [items, setItems] = useState([]);
  const load = () => api.get("/editions").then((r) => setItems(r.data));
  useEffect(() => { load(); }, []);
  const spec = [["year", "Year", "number"], ["edition", "Edition no.", "number"], ["venue", "Venue"], ["host_club", "Host club"], ["notes", "Notes"],
    ["host_logo_path", "Host club logo", "image"], ["story", "Short story of this edition", "textarea"]];
  const wrap = (fn) => async (x) => { try { await fn(x); toast.success("Saved"); load(); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <div>
      <p className="mb-3 text-sm text-muted-foreground">Past NERM editions shown on the home page and in every rider's attendance history. Add the host club logo and a short story for each.</p>
      <Rows items={items} spec={spec} testId="editions" addLabel="Add edition"
        onSave={wrap((r) => api.put(`/admin/editions/${r.id}`, r))} onDelete={wrap((r) => api.delete(`/admin/editions/${r.id}`))}
        onAdd={wrap(() => api.post("/admin/editions", { year: new Date().getFullYear() - 1, venue: "" }))} />
    </div>
  );
}

function HostClubSelect({ value, onChange }) {
  const [clubs, setClubs] = useState([]);
  useEffect(() => { api.get("/clubs").then((r) => setClubs(r.data)).catch(() => {}); }, []);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value, clubs.find((c) => c.id === e.target.value)?.name || "")} className="h-10 w-full rounded-md border bg-background px-3 text-sm" data-testid="event-host-club-id">
      <option value="">No host club</option>{clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
}

export default function AdminEvents() {
  const { eventId, setEventId, loadEvents } = useAdmin();
  const [ev, setEv] = useState(null);
  const [form, setForm] = useState({});
  const load = useCallback(() => eventId && api.get(`/admin/events/${eventId}`).then((r) => { setEv(r.data); setForm(r.data); }), [eventId]);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    try { const { packages, phases, quotas, ...body } = form; await api.put(`/admin/events/${eventId}`, body); toast.success("Event saved"); load(); loadEvents(); } catch (e) { toast.error(errMsg(e)); }
  };
  const create = async () => {
    const year = new Date().getFullYear() + 1;
    try {
      const r = await api.post("/admin/events", { title: `North East Riders Meet ${year}`, code: `NERM${String(year).slice(2)}-${Date.now() % 1000}`, edition_year: year, reg_prefix: `NERM${String(year).slice(2)}` });
      await loadEvents(); setEventId(r.data.id); toast.success("Draft event created");
    } catch (e) { toast.error(errMsg(e)); }
  };
  const wrap = (fn, msg = "Saved") => async (x) => { try { await fn(x); toast.success(msg); load(); } catch (e) { toast.error(errMsg(e)); } };
  if (!ev) return <Spinner />;
  return (
    <div>
      <PageHeader title="Events & pricing" sub="Everything riders see about an edition is edited here.">
        <Button variant="outline" onClick={create} data-testid="event-create"><Plus className="mr-1 h-4 w-4" />New edition</Button>
        <Button onClick={save} data-testid="event-save">Save event</Button>
      </PageHeader>
      <Tabs defaultValue="details">
        <TabsList className="h-auto flex-wrap justify-start">
          {["details", "payment", "accommodation", "phases", "quotas", "editions"].map((t) => <TabsTrigger key={t} value={t} className="capitalize" data-testid={`event-tab-${t}`}>{t === "editions" ? "Past editions" : t}</TabsTrigger>)}
        </TabsList>
        <div className="mt-4 rounded-lg border bg-card p-4 sm:p-6">
          <TabsContent value="details" className="mt-0 space-y-4">
            <FormGrid spec={DETAILS} value={form} onChange={setForm} />
            <ImageUpload label="Event banner" path={form.banner_path} purpose="event_banner" onUploaded={(p) => setForm({ ...form, banner_path: p })} testId="event-banner-upload" />
            <ImageUpload label="Host club logo (shown next to Register on the home page)" path={form.host_logo_path} purpose="club_logo" onUploaded={(p) => setForm({ ...form, host_logo_path: p })} testId="event-host-logo-upload" />
            <Field label="Host club name"><Input value={form.host_club || ""} onChange={(e) => setForm({ ...form, host_club: e.target.value })} data-testid="event-host-club" /></Field>
            <Field label="Host club account (approves Solo riders with the super admin)"><HostClubSelect value={form.host_club_id || ""} onChange={(id, name) => setForm({ ...form, host_club_id: id, host_club: form.host_club || name })} /></Field>
          </TabsContent>
          <TabsContent value="payment" className="mt-0 space-y-4">
            <FormGrid spec={PAYMENT} value={form} onChange={setForm} />
            <ImageUpload label="UPI QR image (optional – otherwise a QR is generated from the UPI ID)" path={form.upi_qr_path} purpose="upi_qr" onUploaded={(p) => setForm({ ...form, upi_qr_path: p })} testId="upi-qr-upload" />
            <p className="text-xs text-muted-foreground">Click “Save event” after editing.</p>
          </TabsContent>
          <TabsContent value="accommodation" className="mt-0">
            <Rows items={ev.packages} testId="packages" addLabel="Add accommodation / category"
              spec={[["name", "Name"], ["price", "Price per rider (₹)", "number"], ["capacity", "Slots (empty = unlimited)", "number"], ["sort", "Order", "number"], ["active", "Active", "switch"], ["description", "Description", "textarea"]]}
              onSave={wrap((r) => api.put(`/admin/packages/${r.id}`, r))} onDelete={wrap((r) => api.delete(`/admin/packages/${r.id}`), "Deleted")}
              onAdd={wrap(() => api.post(`/admin/events/${eventId}/packages`, { name: "New category", price: 0, sort: ev.packages.length + 1 }))} />
            <p className="mt-3 text-xs text-muted-foreground">Current prices: {ev.packages.map((p) => `${p.name} ${inr(p.price)}`).join(" · ")}</p>
          </TabsContent>
          <TabsContent value="phases" className="mt-0">
            <p className="mb-3 text-sm text-muted-foreground">A rider can register when an active phase matching their affiliation is open. Leave dates empty for no limit.</p>
            <Rows items={ev.phases.map((p) => ({ ...p, opens_at: toLocal(p.opens_at), closes_at: toLocal(p.closes_at) }))} testId="phases" addLabel="Add phase"
              spec={[["name", "Name"], ["eligibility", "Who can register", "select", [{ value: "near_club", label: "NEAR club members" }, { value: "non_near_club", label: "Non-NEAR NE club members" }, { value: "open", label: "Everyone" }]],
                ["priority", "Order", "number"], ["capacity", "Slots in this phase", "number"], ["opens_at", "Opens", "datetime-local"], ["closes_at", "Closes", "datetime-local"], ["active", "Active", "switch"]]}
              onSave={wrap((r) => api.put(`/admin/phases/${r.id}`, { ...r, opens_at: r.opens_at ? new Date(r.opens_at).toISOString() : "", closes_at: r.closes_at ? new Date(r.closes_at).toISOString() : "" }))}
              onDelete={wrap((r) => api.delete(`/admin/phases/${r.id}`), "Deleted")}
              onAdd={wrap(() => api.post(`/admin/events/${eventId}/phases`, { name: "New phase", priority: ev.phases.length + 1 }))} />
          </TabsContent>
          <TabsContent value="quotas" className="mt-0"><Quotas ev={ev} reload={load} /></TabsContent>
          <TabsContent value="editions" className="mt-0"><Editions /></TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
