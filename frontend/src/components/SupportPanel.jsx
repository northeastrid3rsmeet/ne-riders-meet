import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Headset, LifeBuoy, Mail, MessageCircle, Phone, Repeat } from "lucide-react";
import { api, errMsg, fmtDate } from "@/lib/api";
import { Empty, Field } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const wa = (n) => `https://wa.me/${String(n).replace(/\D/g, "")}`;

export const ContactCard = ({ c, highlight }) => (
  <div className={`rounded-lg border p-4 ${highlight ? "border-primary/50 bg-accent" : "bg-card"}`} data-testid={`support-contact-${c.id}`}>
    <p className="text-xs font-medium text-primary">{c.title}</p>
    <p className="mt-1 font-semibold">{c.name || "—"}</p>
    {c.hours && <p className="text-xs text-muted-foreground">{c.hours}</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      {c.whatsapp && <Button asChild size="sm" className="bg-[#2f6b3a] hover:bg-[#25582f]"><a href={wa(c.whatsapp)} target="_blank" rel="noreferrer"><MessageCircle className="mr-1 h-4 w-4" />WhatsApp</a></Button>}
      {c.phone && <Button asChild size="sm" variant="outline"><a href={`tel:${c.phone}`}><Phone className="mr-1 h-4 w-4" />{c.phone}</a></Button>}
      {c.email && <Button asChild size="sm" variant="outline"><a href={`mailto:${c.email}`}><Mail className="mr-1 h-4 w-4" />Email</a></Button>}
      {!c.whatsapp && !c.phone && !c.email && <span className="text-xs text-muted-foreground">Contact details coming soon</span>}
    </div>
  </div>
);

function Tickets({ user }) {
  const [items, setItems] = useState(null);
  const [loadErr, setLoadErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ category: "registration", route_to: "webmaster", subject: "", message: "" });
  const [reply, setReply] = useState({});
  const load = useCallback(() => api.get("/support/tickets").then((r) => { setItems(r.data); setLoadErr(""); }).catch((e) => setLoadErr(errMsg(e))), []);
  useEffect(() => { load(); }, [load]);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try { await api.post("/support/tickets", f); toast.success("Ticket raised"); setF({ ...f, subject: "", message: "" }); load(); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const send = async (id) => {
    if (busy) return;
    setBusy(true);
    try { await api.post(`/support/tickets/${id}/reply`, { message: reply[id] }); setReply({ ...reply, [id]: "" }); load(); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const hasClub = user.club_status === "verified";
  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2" data-testid="ticket-form">
        <Field label="Topic"><Select value={f.category} onValueChange={(v) => setF({ ...f, category: v })}><SelectTrigger data-testid="ticket-category"><SelectValue /></SelectTrigger>
          <SelectContent>{["registration", "payment", "pass", "club", "account", "other"].map((c) => <SelectItem key={c} value={c} className="capitalize">{c}</SelectItem>)}</SelectContent></Select></Field>
        <Field label="Send to"><Select value={f.route_to} onValueChange={(v) => setF({ ...f, route_to: v })}><SelectTrigger data-testid="ticket-route"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="webmaster">Web master / NERM team</SelectItem><SelectItem value="zone" disabled={!user.state_id}>My zone SPOC{!user.state_id ? " (set your state first)" : ""}</SelectItem><SelectItem value="club" disabled={!hasClub}>My club moderators{!hasClub ? " (join a club first)" : ""}</SelectItem></SelectContent></Select></Field>
        <div className="sm:col-span-2"><Field label="Subject"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} required minLength={3} data-testid="ticket-subject" /></Field></div>
        <div className="sm:col-span-2"><Field label="Describe the issue (add your booking reference if any)"><Textarea value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} required minLength={5} data-testid="ticket-message" /></Field></div>
        <div><Button type="submit" disabled={busy} data-testid="ticket-submit">{busy ? "Sending…" : "Raise ticket"}</Button></div>
      </form>
      {loadErr && <div className="flex items-center gap-3 rounded-md border border-[#f6cccc] bg-[#fef2f2] p-3 text-sm text-[#991b1b]" data-testid="tickets-error">Couldn't load your tickets: {loadErr}<Button size="sm" variant="outline" onClick={load}>Try again</Button></div>}
      {items && !items.length && <Empty title="No tickets yet" />}
      {(items || []).map((t) => (
        <div key={t.id} className="rounded-lg border p-4" data-testid={`ticket-${t.ref}`}>
          <div className="flex flex-wrap justify-between gap-2"><p className="font-semibold">{t.ref} · {t.subject}</p><span className="rounded-full bg-secondary px-2 py-0.5 text-xs capitalize">{t.status.replace("_", " ")}</span></div>
          <div className="mt-3 space-y-2">{t.messages.map((m, i) => (
            <div key={i} className={`rounded-md p-2 text-sm ${m.staff ? "bg-accent" : "bg-secondary"}`}><p className="text-xs text-muted-foreground">{m.by}{m.staff ? " (NERM team)" : ""} · {fmtDate(m.at, true)}</p><p className="whitespace-pre-line">{m.text}</p></div>))}</div>
          {t.status !== "closed" && <div className="mt-3 flex gap-2"><Input placeholder="Reply…" value={reply[t.id] || ""} onChange={(e) => setReply({ ...reply, [t.id]: e.target.value })} />
            <Button variant="outline" disabled={!reply[t.id] || busy} onClick={() => send(t.id)}>Send</Button></div>}
        </div>
      ))}
    </div>
  );
}

export default function SupportPanel({ user }) {
  const [contacts, setContacts] = useState([]);
  const [cErr, setCErr] = useState("");
  const [club, setClub] = useState(null);
  const loadContacts = useCallback(() => api.get("/support/contacts").then((r) => { setContacts(r.data); setCErr(""); }).catch((e) => setCErr(errMsg(e))), []);
  useEffect(() => {
    loadContacts();
    if (user.club_id) api.get(`/clubs/${user.club_id}`).then((r) => setClub(r.data)).catch(() => {});
  }, [user.club_id, loadContacts]);
  const web = contacts.filter((c) => c.kind === "webmaster" || c.kind === "whatsapp");
  const mine = contacts.filter((c) => (c.kind === "zone" && c.state_id === user.state_id) || (c.kind === "club" && c.club_id === user.club_id));
  const zones = contacts.filter((c) => c.kind === "zone" && c.state_id !== user.state_id);
  return (
    <div className="space-y-6">
      {cErr && <div className="flex items-center gap-3 rounded-md border border-[#f6cccc] bg-[#fef2f2] p-3 text-sm text-[#991b1b]" data-testid="contacts-error">Couldn't load support contacts: {cErr}<Button size="sm" variant="outline" onClick={loadContacts}>Try again</Button></div>}
      <section><p className="mb-2 flex items-center gap-2 font-semibold"><Headset className="h-4 w-4 text-primary" />Web master & WhatsApp support</p>
        <div className="grid gap-3 sm:grid-cols-2">{web.map((c) => <ContactCard key={c.id} c={c} highlight />)}</div></section>
      <section><p className="mb-2 flex items-center gap-2 font-semibold"><LifeBuoy className="h-4 w-4 text-primary" />Your zone & club</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {mine.map((c) => <ContactCard key={c.id} c={c} />)}
          {club && (club.contact_phone || club.whatsapp) && <ContactCard c={{ id: "club", title: `${club.name} support`, name: club.contact_name, phone: club.contact_phone, whatsapp: club.whatsapp }} />}
          {!mine.length && !club && <p className="text-sm text-muted-foreground">Set your state and join a club to see your zone and club support.</p>}
        </div></section>
      {zones.length > 0 && <details><summary className="cursor-pointer font-semibold">Other zones</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{zones.map((c) => <ContactCard key={c.id} c={c} />)}</div></details>}
      <section><p className="mb-2 font-semibold">Support tickets</p><Tickets user={user} /></section>
    </div>
  );
}

export function TransferButton({ reg }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ to_rider_code: "", reason: "" });
  const [pending, setPending] = useState(null);
  const [target, setTarget] = useState(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get("/me/transfers").then((r) => setPending(r.data.find((t) => t.registration_id === reg.id && t.status === "pending"))).catch(() => {}); }, [reg.id, open]);
  const lookup = async () => {
    setChecking(true); setTarget(null);
    try { setTarget((await api.get(`/rider-lookup/${encodeURIComponent(f.to_rider_code.trim())}`)).data); } catch (e) { toast.error(errMsg(e)); } finally { setChecking(false); }
  };
  const submit = async () => {
    setBusy(true);
    try { await api.post(`/registrations/${reg.id}/transfer`, f); toast.success("Transfer request sent to the NERM team"); setOpen(false); setTarget(null); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  if (pending) return <span className="self-center text-xs text-[#854d0e]" data-testid="transfer-pending">Transfer to {pending.to_name} awaiting approval
    <button className="ml-2 underline" onClick={async () => { await api.post(`/me/transfers/${pending.id}/cancel`); setPending(null); }}>Cancel</button></span>;
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} data-testid={`transfer-open-${reg.id}`}><Repeat className="mr-1 h-4 w-4" />Transfer slot</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Transfer / swap your slot</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Give your confirmed slot to another rider from any club. They need a complete profile and approved club membership. The NERM team approves the transfer and a new pass is issued; your pass stops working.</p>
          <Field label="Rider ID of the new rider"><div className="flex gap-2"><Input value={f.to_rider_code} onChange={(e) => { setF({ ...f, to_rider_code: e.target.value.toUpperCase() }); setTarget(null); }} placeholder="NERM-000123" data-testid="transfer-code" />
            <Button type="button" variant="outline" onClick={lookup} disabled={!f.to_rider_code || checking} data-testid="transfer-lookup">{checking ? "Checking…" : "Find rider"}</Button></div></Field>
          {target && (
            <div className={`rounded-md border p-3 text-sm ${target.approved_member ? "border-[#cfe5cf] bg-[#edf7ed]" : "border-[#f6cccc] bg-[#fef2f2]"}`} data-testid="transfer-target">
              <p className="font-semibold">{target.name} <span className="tnum text-xs text-muted-foreground">{target.rider_code}</span></p>
              <p>{target.approved_member ? `Approved member of ${target.club}` : "Not an approved club member yet – they must join a club first"}</p>
            </div>
          )}
          <Field label="Reason"><Textarea value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} data-testid="transfer-reason" /></Field>
          <Button onClick={submit} disabled={!target?.approved_member || f.reason.length < 3 || busy} data-testid="transfer-submit">{target ? `Request transfer to ${target.name}` : "Find the rider first"}</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
