import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Search } from "lucide-react";
import { api, errMsg, fmtDate, hasRole, inr, STATUS } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Avatar, Empty, PageHeader, Spinner, StatusPill } from "@/components/common";
import { useAdmin } from "./AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const REG_STATUSES = ["PENDING_VERIFICATION", "NEEDS_INFORMATION", "VERIFIED", "PAYMENT_PENDING", "CONFIRMED", "CHECKED_IN", "REJECTED", "CANCELLED", "EXPIRED", "WAITLISTED"];

export function SimpleSelect({ value, onChange, options, placeholder, testId, className = "w-full sm:w-48" }) {
  return (
    <Select value={value || "all"} onValueChange={(v) => onChange(v === "all" ? "" : v)}>
      <SelectTrigger className={className} data-testid={testId}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{placeholder}</SelectItem>
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function Detail({ id, onClose, onChanged, packages }) {
  const { user } = useAuth();
  const [d, setD] = useState(null);
  const [remarks, setRemarks] = useState("");
  const [ov, setOv] = useState({ status: "", reason: "" });
  const [states, setStates] = useState([]);
  const load = useCallback(() => api.get(`/admin/registrations/${id}`).then((r) => setD(r.data)), [id]);
  useEffect(() => { load(); api.get("/states").then((r) => setStates(r.data)); }, [load]);
  const act = async (fn, msg) => { try { await fn(); toast.success(msg); setRemarks(""); load(); onChanged(); } catch (e) { toast.error(errMsg(e)); } };
  if (!d) return <Spinner />;
  const { registration: r, rider } = d;
  const pending = ["PENDING_VERIFICATION", "NEEDS_INFORMATION"].includes(r.status);
  const ec = rider?.emergency_contacts || [];
  return (
    <div className="space-y-5 pb-10 text-sm" data-testid="registration-detail">
      <div className="flex items-center gap-4">
        <Avatar path={rider?.photo_path} name={r.rider_name} className="h-16 w-16 text-lg" />
        <div><p className="text-lg font-semibold">{r.rider_name}</p><p className="text-muted-foreground">{r.rider_code} · {r.code}</p><StatusPill status={r.status} /></div>
      </div>
      <dl className="grid grid-cols-2 gap-3 rounded-lg border p-3">
        {[["Phone", rider?.phone], ["Email", rider?.email], ["DOB", rider?.dob], ["Blood group", rider?.blood_group],
          ["State", states.find((s) => s.id === r.state_id)?.name], ["Club", `${r.club_name || "Independent"}${r.club_type ? ` (${r.club_type})` : ""}`],
          ["Club membership", STATUS[rider?.club_status]?.[0]], ["Membership no.", rider?.membership_ref], ["Category", r.package_name], ["Price", inr(r.price)],
          ["Phase", r.phase_name], ["T-shirt", rider?.tshirt_size], ["Booking", `${d.booking?.ref} (${STATUS[d.booking?.status]?.[0]})`], ["Submitted", fmtDate(r.created_at, true)]]
          .map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="break-words font-medium">{v || "—"}</dd></div>)}
      </dl>
      <div className="rounded-lg border p-3"><p className="mb-1 font-semibold">Motorcycles</p>{(rider?.motorcycles || []).map((m) => <p key={m.id}>{m.make} {m.model} · {m.reg_no} {m.year && `(${m.year})`}</p>)}</div>
      <div className="rounded-lg border p-3"><p className="mb-1 font-semibold">Emergency contacts</p>{ec.map((c) => <p key={c.id}>{c.name} ({c.relation}) · {c.phone}</p>)}</div>
      {r.verification && <p className="rounded-md bg-secondary p-3">Last decision: <b>{r.verification.decision}</b> by {r.verification.by} · {fmtDate(r.verification.at, true)}{r.verification.remarks && ` – ${r.verification.remarks}`}</p>}
      {pending && (
        <div className="space-y-3 rounded-lg border border-primary/30 bg-accent/40 p-3">
          <p className="font-semibold">Verify / vouch</p>
          <Textarea placeholder="Remarks (required for rejection or request info)" value={remarks} onChange={(e) => setRemarks(e.target.value)} data-testid="decision-remarks" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => act(() => api.post(`/admin/registrations/${id}/decision`, { decision: "approve", remarks }), "Approved")} data-testid="decision-approve">Approve / vouch</Button>
            <Button size="sm" variant="outline" onClick={() => act(() => api.post(`/admin/registrations/${id}/decision`, { decision: "needs_info", remarks }), "Information requested")} data-testid="decision-needs-info">Request info</Button>
            <Button size="sm" variant="outline" className="text-destructive" onClick={() => act(() => api.post(`/admin/registrations/${id}/decision`, { decision: "reject", remarks }), "Rejected")} data-testid="decision-reject">Reject</Button>
          </div>
        </div>
      )}
      {hasRole(user, "registration_admin") && (
        <div className="space-y-3 rounded-lg border p-3">
          <p className="font-semibold">Admin override</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <SimpleSelect value={ov.status} onChange={(v) => setOv({ ...ov, status: v })} placeholder="New status" testId="override-status"
              options={["PENDING_VERIFICATION", "VERIFIED", "CONFIRMED", "CHECKED_IN", "REJECTED", "CANCELLED", "WAITLISTED"].map((s) => ({ value: s, label: STATUS[s][0] }))} className="w-full" />
            <SimpleSelect value={ov.package_id} onChange={(v) => setOv({ ...ov, package_id: v })} placeholder="Keep accommodation" testId="override-package"
              options={packages.map((p) => ({ value: p.id, label: p.name }))} className="w-full" />
          </div>
          <Input placeholder="Reason (required, kept in audit log)" value={ov.reason} onChange={(e) => setOv({ ...ov, reason: e.target.value })} data-testid="override-reason" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={!ov.status || ov.reason.length < 3} onClick={() => act(() => api.post(`/admin/registrations/${id}/override`, ov), "Status updated")} data-testid="override-submit">Apply override</Button>
            {["CONFIRMED", "CHECKED_IN"].includes(r.status) && <>
              <Button size="sm" variant="outline" onClick={() => act(() => api.post(`/admin/registrations/${id}/reissue-pass`, { reason: ov.reason }), "New pass issued")} data-testid="reissue-pass">Reissue pass</Button>
              <Button size="sm" variant="outline" className="text-destructive" onClick={() => act(() => api.post(`/admin/registrations/${id}/revoke-pass`, { reason: ov.reason }), "Pass revoked")} data-testid="revoke-pass">Revoke pass</Button>
            </>}
          </div>
        </div>
      )}
      <div className="rounded-lg border p-3">
        <p className="mb-2 font-semibold">Activity</p>
        {d.audit.map((a) => <p key={a.id} className="border-b py-1.5 text-xs last:border-0"><b>{a.action}</b> · {a.actor_name} · {fmtDate(a.occurred_at, true)}{a.reason && ` – ${a.reason}`}</p>)}
      </div>
      <Button variant="ghost" onClick={onClose}>Close</Button>
    </div>
  );
}

export default function AdminRegistrations({ queue = false }) {
  const { eventId, event } = useAdmin();
  const [fl, setFl] = useState({ status: queue ? "PENDING_VERIFICATION" : "", state_id: "", club_id: "", package_id: "", q: "" });
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const [meta, setMeta] = useState({ states: [], clubs: [], packages: [] });
  useEffect(() => { setFl((f) => ({ ...f, status: queue ? "PENDING_VERIFICATION" : "" })); }, [queue]);
  useEffect(() => {
    Promise.all([api.get("/states"), api.get("/admin/clubs/all"), eventId ? api.get(`/admin/events/${eventId}`) : Promise.resolve({ data: { packages: [] } })])
      .then(([s, c, e]) => setMeta({ states: s.data, clubs: c.data, packages: e.data.packages }));
  }, [eventId]);
  const load = useCallback(() => {
    if (!eventId) return;
    const params = { event_id: eventId, page, size: 25, ...Object.fromEntries(Object.entries(fl).filter(([, v]) => v)) };
    api.get("/admin/registrations", { params }).then((r) => setData(r.data)).catch((e) => { toast.error(errMsg(e), { id: "admin-registrations-error" }); setData({ items: [], total: 0 }); });
  }, [eventId, fl, page]);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (v) => { setPage(1); setFl({ ...fl, [k]: v }); };
  return (
    <div>
      <PageHeader title={queue ? "Verification queue" : "Registrations"} sub={queue ? "Riders waiting for club / state verification in your scope." : event?.title} />
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:flex-wrap">
        <div className="relative flex-1 lg:min-w-[220px]"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search name, Rider ID, registration ID" value={fl.q} onChange={(e) => set("q")(e.target.value)} data-testid="reg-search" /></div>
        <SimpleSelect value={fl.status} onChange={set("status")} placeholder="All statuses" testId="reg-filter-status" options={REG_STATUSES.map((s) => ({ value: s, label: STATUS[s][0] }))} />
        <SimpleSelect value={fl.state_id} onChange={set("state_id")} placeholder="All states" testId="reg-filter-state" options={meta.states.map((s) => ({ value: s.id, label: s.name }))} />
        <SimpleSelect value={fl.club_id} onChange={set("club_id")} placeholder="All clubs" testId="reg-filter-club" options={meta.clubs.map((s) => ({ value: s.id, label: s.name }))} />
        <SimpleSelect value={fl.package_id} onChange={set("package_id")} placeholder="All accommodation" testId="reg-filter-package" options={meta.packages.map((s) => ({ value: s.id, label: s.name }))} />
      </div>
      {!data ? <Spinner /> : !data.items.length ? <Empty title={queue ? "Nothing waiting for verification" : "No registrations match"} text="Change the filters or check back later." /> : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <div className="hidden grid-cols-[1.6fr_1fr_1.2fr_1fr_auto] gap-3 bg-secondary px-4 py-2.5 text-xs font-medium text-muted-foreground md:grid">
            <span>Rider</span><span>Registration</span><span>Club</span><span>Accommodation</span><span>Status</span>
          </div>
          {data.items.map((r) => (
            <button key={r.id} onClick={() => setOpen(r.id)} data-testid={`reg-row-${r.code}`}
              className="grid w-full gap-1 border-t px-4 py-3 text-left text-sm transition-colors hover:bg-secondary/60 md:grid-cols-[1.6fr_1fr_1.2fr_1fr_auto] md:items-center md:gap-3">
              <span><b>{r.rider_name}</b><span className="block text-xs text-muted-foreground">{r.rider_code} · {r.rider?.phone}</span></span>
              <span className="tnum">{r.code}</span>
              <span>{r.club_name || "Independent"}</span>
              <span>{r.package_name}</span>
              <StatusPill status={r.status} />
            </button>
          ))}
          <div className="flex items-center justify-between border-t px-4 py-3 text-sm">
            <span className="text-muted-foreground">{data.total} total</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)} data-testid="reg-prev">Previous</Button>
              <Button size="sm" variant="outline" disabled={page * 25 >= data.total} onClick={() => setPage(page + 1)} data-testid="reg-next">Next</Button>
            </div>
          </div>
        </div>
      )}
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader><SheetTitle>Registration</SheetTitle></SheetHeader>
          {open && <Detail id={open} onClose={() => setOpen(null)} onChanged={load} packages={meta.packages} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}
