import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { MapPin, Search, Shield, Users } from "lucide-react";
import { api, errMsg, publicFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Avatar, Empty, Field, PageHeader, Spinner, StatusPill } from "@/components/common";
import { ZoneCard } from "@/components/RiderTools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const AffBadge = ({ type }) => (
  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${type === "NEAR" ? "bg-[var(--terracotta)] text-white" : "bg-[var(--olive)] text-white"}`} data-testid="affiliation-badge">
    <Shield className="h-3 w-3" />{type === "NEAR" ? "NEAR" : "Non-NEAR"}
  </span>
);

const ClubLogo = ({ c, className = "h-14 w-14" }) => c.logo_path
  ? <img src={publicFile(c.logo_path)} alt="" className={`${className} rounded-full border-2 border-white bg-white object-cover`} />
  : <div className={`${className} flex items-center justify-center rounded-full border-2 border-white bg-[var(--chocolate)] font-display font-bold text-[var(--mustard)]`}>{c.name.replace(/\[.*?\]\s*/, "").slice(0, 2).toUpperCase()}</div>;

const Cover = ({ c, className }) => (c.cover_path
  ? <img src={publicFile(c.cover_path)} alt="" className={`${className} w-full object-cover`} />
  : <div className={`${className} tribal-pattern w-full`} />);

function JoinDialog({ club, open, setOpen, done }) {
  const [f, setF] = useState({ membership_ref: "", message: "" });
  const send = async () => { try { await api.post(`/clubs/${club.id}/join`, f); toast.success("Join request sent to the club moderators"); setOpen(false); done(); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader><DialogTitle>Join {club.name}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Club moderators approve join requests. You can register for NERM once you are an approved member.</p>
        <Field label="Club membership number (optional)"><Input value={f.membership_ref} onChange={(e) => setF({ ...f, membership_ref: e.target.value })} data-testid="join-membership" /></Field>
        <Field label="Message to moderators (optional)"><Input value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} data-testid="join-message" /></Field>
        <Button onClick={send} data-testid="join-submit">Send join request</Button>
      </DialogContent>
    </Dialog>
  );
}

function JoinButton({ club, done }) {
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  if (user?.club_id === club.id && ["pending", "verified"].includes(user.club_status)) return <StatusPill status={user.club_status} testId={`my-club-status-${club.id}`} />;
  return (
    <>
      <Button size="sm" onClick={(e) => { e.preventDefault(); user ? setOpen(true) : nav("/login"); }} data-testid={`join-club-${club.id}`}>Request to join</Button>
      <JoinDialog club={club} open={open} setOpen={setOpen} done={() => { refresh(); done?.(); }} />
    </>
  );
}

function OnlineNow() {
  const [d, setD] = useState(null);
  useEffect(() => { const load = () => api.get("/members/online").then((r) => setD(r.data)).catch(() => {}); load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, []);
  if (!d) return null;
  return (
    <div className="mb-6 rounded-lg border bg-card p-4" data-testid="online-members">
      <p className="mb-3 flex items-center gap-2 text-sm font-semibold"><span className="h-2.5 w-2.5 rounded-full bg-[#3b9b4a]" />{d.count} riders online now</p>
      <div className="flex flex-wrap gap-3">
        {d.items.slice(0, 30).map((m) => (
          <div key={m.id} className="flex items-center gap-2 rounded-full border bg-secondary/50 py-1 pl-1 pr-3 text-xs" title={m.club_name || ""}>
            <Avatar path={m.photo_path} name={m.name} className="h-7 w-7 text-[10px]" /><span><b>{m.name}</b>{m.club_name && <span className="text-muted-foreground"> · {m.club_name}</span>}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Clubs() {
  const { user } = useAuth();
  const [clubs, setClubs] = useState(null);
  const [states, setStates] = useState([]);
  const [q, setQ] = useState("");
  const [zone, setZone] = useState("");
  const [tab, setTab] = useState("explore");
  const load = useCallback(() => { api.get("/clubs").then((r) => setClubs(r.data)); api.get("/states").then((r) => setStates(r.data)); }, []);
  useEffect(() => { load(); }, [load]);
  if (!clubs) return <Spinner />;
  const stateName = (id) => states.find((s) => s.id === id)?.name || "—";
  const shown = clubs.filter((c) => (!zone || c.state_id === zone) && (tab === "explore" || c.id === user?.club_id)
    && (c.name + stateName(c.state_id) + (c.city || "")).toLowerCase().includes(q.toLowerCase()));
  const count = (id) => clubs.filter((c) => c.state_id === id).length;
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <PageHeader title="Club discovery" sub="Explore NEAR and North East clubs by zone, join your club and get approved by its moderators." />
      <div className="mb-4"><ZoneCard onZone={setZone} /></div>
      {user && <OnlineNow />}
      <div className="mb-4 flex gap-2">
        {[["explore", "Explore"], ...(user ? [["mine", "My club"]] : [])].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-md px-4 py-2 text-sm font-medium ${tab === k ? "bg-accent text-accent-foreground" : "bg-secondary"}`} data-testid={`clubs-tab-${k}`}>{l}</button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-2" data-testid="zone-filters">
        <button onClick={() => setZone("")} className={`rounded-full border px-3 py-1 text-sm ${!zone ? "border-primary bg-accent" : "bg-card"}`}>All zones ({clubs.length})</button>
        {states.map((s) => (
          <button key={s.id} onClick={() => setZone(s.id)} data-testid={`zone-${s.code}`} className={`rounded-full border px-3 py-1 text-sm ${zone === s.id ? "border-primary bg-accent" : "bg-card"}`}>{s.name} ({count(s.id)})</button>
        ))}
      </div>
      <div className="relative mb-6 max-w-md"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by club, zone or city" className="pl-9" data-testid="clubs-search" /></div>
      {!shown.length ? <Empty title={tab === "mine" ? "You haven't joined a club yet" : "No clubs found"} text={tab === "mine" ? "Pick your club in Explore and send a join request." : ""} /> : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((c) => (
            <Link key={c.id} to={`/clubs/${c.id}`} className="overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md" data-testid={`club-card-${c.id}`}>
              <Cover c={c} className="h-28" />
              <div className="relative px-5 pb-5">
                <div className="-mt-7 flex items-end justify-between"><ClubLogo c={c} /><AffBadge type={c.club_type} /></div>
                <p className="mt-3 font-semibold">{c.name}</p>
                <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{[c.city, stateName(c.state_id)].filter(Boolean).join(", ")} · Zone: {stateName(c.state_id)}</p>
                <div className="mt-4 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Users className="h-3.5 w-3.5" />{c.member_count} members</span>
                  <JoinButton club={c} done={load} />
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function ClubDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [c, setC] = useState(null);
  const load = useCallback(() => api.get(`/clubs/${id}`).then((r) => setC(r.data)).catch((e) => toast.error(errMsg(e))), [id]);
  useEffect(() => { load(); }, [load]);
  if (!user) return <div className="mx-auto max-w-3xl px-4 py-12"><Empty title="Log in to view club members" action={<Button asChild><Link to="/login">Log in</Link></Button>} /></div>;
  if (!c) return <Spinner />;
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="overflow-hidden rounded-xl border bg-card">
        <Cover c={c} className="h-48" />
        <div className="flex flex-col gap-4 px-6 pb-6 sm:flex-row sm:items-end">
          <div className="-mt-12"><ClubLogo c={c} className="h-24 w-24 text-2xl" /></div>
          <div className="flex-1"><h1 className="font-display text-2xl font-bold" data-testid="club-detail-name">{c.name}</h1>
            <p className="text-sm text-muted-foreground">Zone: {c.zone || "—"}{c.city ? ` · ${c.city}` : ""}</p></div>
          <div className="flex items-center gap-3"><AffBadge type={c.club_type} /><JoinButton club={c} done={load} /></div>
        </div>
        {c.description && <p className="border-t px-6 py-4 text-sm">{c.description}</p>}
      </div>
      <div className="mt-6 grid gap-6 md:grid-cols-[1fr_2fr]">
        <div className="rounded-lg border bg-card p-4"><p className="mb-3 font-semibold">Moderators</p>
          {!c.moderators.length && <p className="text-sm text-muted-foreground">No moderator assigned yet</p>}
          {c.moderators.map((m) => <div key={m.rider_code} className="mb-2 flex items-center gap-2 text-sm"><Avatar path={m.photo_path} name={m.name} className="h-8 w-8 text-xs" />{m.name}</div>)}
          {(c.contact_phone || c.whatsapp) && <p className="mt-3 text-sm">Contact: {c.contact_name} {c.contact_phone}{c.whatsapp && <a className="ml-2 text-primary underline" href={`https://wa.me/${c.whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">WhatsApp</a>}</p>}
        </div>
        <div className="rounded-lg border bg-card p-4" data-testid="club-member-list"><p className="mb-3 font-semibold">Members ({c.members.length}) · {c.members.filter((m) => m.online).length} online</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {c.members.map((m) => (
              <div key={m.id} className="flex items-center gap-3 rounded-md border px-3 py-2 text-sm">
                <div className="relative"><Avatar path={m.photo_path} name={m.name} className="h-9 w-9 text-xs" />
                  {m.online && <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#3b9b4a]" />}</div>
                <span><b>{m.name}</b><span className="block text-xs text-muted-foreground">{m.rider_code}</span></span>
              </div>
            ))}
          </div>
          {!c.members.length && <p className="text-sm text-muted-foreground">No approved members yet</p>}
        </div>
      </div>
    </div>
  );
}
