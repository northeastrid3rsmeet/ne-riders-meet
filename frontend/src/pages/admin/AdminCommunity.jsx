import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { api, errMsg, fmtDate } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Empty, PageHeader, Spinner } from "@/components/common";
import { FormGrid } from "./AdminEvents";
import { SimpleSelect } from "./AdminRegistrations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function Contacts() {
  const [items, setItems] = useState(null);
  const [meta, setMeta] = useState({ states: [], clubs: [] });
  const load = useCallback(() => api.get("/admin/support-contacts").then((r) => setItems(r.data)), []);
  useEffect(() => { load(); Promise.all([api.get("/states"), api.get("/admin/clubs/all")]).then(([s, c]) => setMeta({ states: s.data, clubs: c.data })); }, [load]);
  if (!items) return <Spinner />;
  const spec = [["title", "Title"], ["kind", "Type", "select", [{ value: "webmaster", label: "Web master" }, { value: "whatsapp", label: "WhatsApp helpline" }, { value: "zone", label: "Zone (state)" }, { value: "club", label: "NEAR club" }]],
    ["state_id", "Zone", "select", meta.states.map((s) => ({ value: s.id, label: s.name }))], ["club_id", "Club", "select", meta.clubs.map((c) => ({ value: c.id, label: c.name }))],
    ["name", "Contact person"], ["phone", "Phone"], ["whatsapp", "WhatsApp number (with country code)"], ["email", "Email"], ["hours", "Available hours"], ["sort", "Order", "number"], ["active", "Visible", "switch"]];
  const save = async (c) => { try { await api.put(`/admin/support-contacts/${c.id}`, c); toast.success("Saved"); load(); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <div className="space-y-3">
      {items.map((c, i) => (
        <div key={c.id} className={`rounded-lg border p-4 ${c.active === false ? "opacity-60" : ""}`} data-testid={`contact-row-${i}`}>
          <FormGrid spec={spec} value={c} onChange={(v) => setItems(items.map((x) => (x.id === c.id ? v : x)))} cols="sm:grid-cols-2 lg:grid-cols-4" />
          <Button size="sm" className="mt-3" onClick={() => save(c)} data-testid={`contact-save-${i}`}>Save</Button>
        </div>
      ))}
      <Button variant="outline" onClick={async () => { await api.post("/admin/support-contacts", { title: "New support contact", kind: "club", sort: items.length + 1 }); load(); }} data-testid="contact-add"><Plus className="mr-1 h-4 w-4" />Add contact</Button>
    </div>
  );
}

export function Tickets() {
  const [status, setStatus] = useState("open");
  const [items, setItems] = useState(null);
  const [reply, setReply] = useState({});
  const load = useCallback(() => api.get("/admin/tickets", { params: { status: status || undefined } }).then((r) => setItems(r.data)).catch((e) => { toast.error(errMsg(e)); setItems([]); }), [status]);
  useEffect(() => { load(); }, [load]);
  const send = async (t, st) => { try { await api.post(`/admin/tickets/${t.id}/reply`, { message: reply[t.id] || `Status changed to ${st}`, status: st }); setReply({ ...reply, [t.id]: "" }); load(); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <div>
      <SimpleSelect value={status} onChange={setStatus} placeholder="All tickets" testId="ticket-status-filter" options={["open", "in_progress", "resolved", "closed"].map((s) => ({ value: s, label: s.replace("_", " ") }))} />
      <div className="mt-4 space-y-3">
        {items && !items.length && <Empty title="No tickets" />}
        {(items || []).map((t) => (
          <div key={t.id} className="rounded-lg border bg-card p-4" data-testid={`admin-ticket-${t.ref}`}>
            <div className="flex flex-wrap justify-between gap-2"><p className="font-semibold">{t.ref} · {t.subject}</p><span className="text-xs capitalize text-muted-foreground">{t.category} · to {t.route_to} · {t.status.replace("_", " ")}</span></div>
            <p className="text-xs text-muted-foreground">{t.user_name} ({t.rider_code}) · {fmtDate(t.created_at, true)}</p>
            <div className="mt-2 space-y-1">{t.messages.map((m, i) => <p key={i} className={`rounded p-2 text-sm ${m.staff ? "bg-accent" : "bg-secondary"}`}><b>{m.by}:</b> {m.text}</p>)}</div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Input className="flex-1" placeholder="Reply to rider" value={reply[t.id] || ""} onChange={(e) => setReply({ ...reply, [t.id]: e.target.value })} data-testid={`ticket-reply-${t.ref}`} />
              <Button size="sm" variant="outline" disabled={!reply[t.id]} onClick={() => send(t, "in_progress")} data-testid={`ticket-send-${t.ref}`}>Reply</Button>
              <Button size="sm" onClick={() => send(t, "resolved")} data-testid={`ticket-resolve-${t.ref}`}>Mark resolved</Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function AdminSupport() {
  const { user } = useAuth();
  const admin = user.roles.includes("super_admin") || user.roles.includes("registration_admin");
  return (
    <div>
      <PageHeader title="Support" sub="Zone, club, web master and WhatsApp contacts shown to riders, and their support tickets." />
      <Tabs defaultValue="tickets">
        <TabsList><TabsTrigger value="tickets" data-testid="support-tab-tickets">Tickets</TabsTrigger>{admin && <TabsTrigger value="contacts" data-testid="support-tab-contacts">Support contacts</TabsTrigger>}</TabsList>
        <TabsContent value="tickets"><Tickets /></TabsContent>
        {admin && <TabsContent value="contacts"><Contacts /></TabsContent>}
      </Tabs>
    </div>
  );
}

export function AdminTransfers() {
  const [status, setStatus] = useState("pending");
  const [items, setItems] = useState(null);
  const load = useCallback(() => api.get("/admin/transfers", { params: { status: status || undefined } }).then((r) => setItems(r.data)), [status]);
  useEffect(() => { load(); }, [load]);
  const decide = async (t, approve) => {
    const remarks = approve ? "" : window.prompt("Reason for rejecting?");
    if (!approve && !remarks) return;
    try { await api.post(`/admin/transfers/${t.id}/decision`, { approve, remarks }); toast.success(approve ? "Transfer approved – new pass issued" : "Transfer rejected"); load(); } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div>
      <PageHeader title="Slot transfers" sub="Riders handing their confirmed slot to a rider from any club." />
      <SimpleSelect value={status} onChange={setStatus} placeholder="All transfers" testId="transfer-status-filter" options={["pending", "approved", "rejected", "cancelled"].map((s) => ({ value: s, label: s }))} />
      <div className="mt-4 divide-y rounded-lg border bg-card">
        {items && !items.length && <div className="p-4"><Empty title="No transfer requests" /></div>}
        {(items || []).map((t) => (
          <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm" data-testid={`transfer-row-${t.registration_code}`}>
            <span><b>{t.registration_code}</b>: {t.from_name} ({t.from_club || "—"}) → <b>{t.to_name}</b> ({t.to_club || "—"})
              <span className="block text-xs text-muted-foreground">{t.reason} · {fmtDate(t.created_at, true)} · {t.status}</span></span>
            {t.status === "pending" && <span className="flex gap-2"><Button size="sm" onClick={() => decide(t, true)} data-testid={`transfer-approve-${t.registration_code}`}>Approve</Button>
              <Button size="sm" variant="outline" className="text-destructive" onClick={() => decide(t, false)}>Reject</Button></span>}
          </div>
        ))}
      </div>
    </div>
  );
}
