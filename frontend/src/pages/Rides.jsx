import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { CalendarDays, Clock, Compass, Flag, History, LogIn, MapPin, Plus, Search, Sparkles, Users } from "lucide-react";
import { api, errMsg, fmtDate, hasRole, publicFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Empty, Field, Spinner } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const BLANK = { club_id: "", title: "", ride_date: "", meet_time: "", start_point: "", destination: "", distance_km: "", max_riders: "", description: "", route: "", rules: "", map_url: "", public: true };
const SEL = "h-10 w-full rounded-md border bg-background px-3 text-sm";

export function NewRide({ open, setOpen, clubs, onDone, ride }) {
  const [f, setF] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (ride) setF({ ...BLANK, ...Object.fromEntries(Object.keys(BLANK).map((k) => [k, ride[k] ?? BLANK[k]])) });
    else setF(clubs.length === 1 ? { ...BLANK, club_id: clubs[0].id } : BLANK);
  }, [clubs, ride, open]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const body = { ...f, distance_km: f.distance_km === "" ? null : Number(f.distance_km), max_riders: f.max_riders === "" ? null : Number(f.max_riders) };
      if (ride) { await api.put(`/rides/${ride.id}`, body); toast.success("Ride updated – joined riders were notified"); }
      else { await api.post("/rides", body); toast.success("Club ride created – your members were notified"); }
      setOpen(false); setF(BLANK); onDone();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto" data-testid="ride-form-dialog">
        <DialogHeader><DialogTitle>{ride ? "Edit club ride" : "Start a club ride"}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Club"><Select value={f.club_id} onValueChange={(v) => setF({ ...f, club_id: v })} disabled={!!ride}>
            <SelectTrigger data-testid="ride-club"><SelectValue placeholder="Select club" /></SelectTrigger>
            <SelectContent>{(ride ? [{ id: ride.club_id, name: ride.club_name }] : clubs).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></Field></div>
          <div className="sm:col-span-2"><Field label="Ride title"><Input value={f.title} onChange={set("title")} required minLength={3} data-testid="ride-title" /></Field></div>
          <Field label="Date"><Input type="date" value={f.ride_date} onChange={set("ride_date")} required data-testid="ride-date" /></Field>
          <Field label="Meeting time"><Input type="time" value={f.meet_time} onChange={set("meet_time")} data-testid="ride-time" /></Field>
          <Field label="Start point"><Input value={f.start_point} onChange={set("start_point")} required data-testid="ride-start" /></Field>
          <Field label="Destination"><Input value={f.destination} onChange={set("destination")} required data-testid="ride-destination" /></Field>
          <Field label="Distance (km)"><Input type="number" value={f.distance_km} onChange={set("distance_km")} data-testid="ride-distance" /></Field>
          <Field label="Max riders (empty = no limit)"><Input type="number" min={1} value={f.max_riders} onChange={set("max_riders")} data-testid="ride-max" /></Field>
          <div className="sm:col-span-2"><Field label="About this ride"><Textarea value={f.description} onChange={set("description")} data-testid="ride-description" /></Field></div>
          <div className="sm:col-span-2"><Field label="Full route (stops, fuel, breaks)"><Textarea value={f.route} onChange={set("route")} data-testid="ride-route" /></Field></div>
          <div className="sm:col-span-2"><Field label="Ride rules"><Textarea value={f.rules} onChange={set("rules")} data-testid="ride-rules" /></Field></div>
          <div className="sm:col-span-2"><Field label="Map link (Google Maps, optional)"><Input type="url" value={f.map_url} onChange={set("map_url")} placeholder="https://maps.app.goo.gl/..." data-testid="ride-map-url" /></Field></div>
          <label className="flex items-center gap-3 text-sm sm:col-span-2"><Switch checked={f.public !== false} onCheckedChange={(v) => setF({ ...f, public: v })} data-testid="ride-public" />
            Show this ride to everyone (only approved club members can join)</label>
          <Button type="submit" disabled={busy || !f.club_id} data-testid="ride-submit">{busy ? "Saving…" : ride ? "Save changes" : "Create ride"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RideCard({ r, reload, onEdit, user }) {
  const [busy, setBusy] = useState(false);
  const act = async (path, msg) => {
    if (busy) return;
    setBusy(true);
    try { await api.post(`/rides/${r.id}/${path}`); toast.success(msg); reload(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const past = r.ride_date < new Date().toISOString().slice(0, 10);
  return (
    <div className={`overflow-hidden rounded-2xl border bg-card shadow-sm transition-transform hover:-translate-y-0.5 ${r.status === "cancelled" ? "opacity-60" : ""}`} data-testid={`ride-${r.id}`}>
      <div className="flex items-center gap-3 bg-[var(--chocolate)] px-4 py-3 text-[#f8eddc]">
        {r.club_logo ? <img src={publicFile(r.club_logo)} alt="" className="h-10 w-10 rounded-full bg-white object-contain p-0.5" /> : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10"><Users className="h-5 w-5" /></span>}
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{r.club_name}</p><p className="text-[11px] uppercase tracking-wider text-[var(--mustard)]">{r.zone}</p></div>
        {r.status === "cancelled" ? <span className="rounded-full bg-[#fef2f2] px-2 py-0.5 text-xs text-[#991b1b]">Cancelled</span>
          : past ? <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs">Completed</span>
          : r.is_full ? <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs">Full</span>
          : !r.public && <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs">Club only</span>}
      </div>
      <div className="p-4">
        <Link to={`/rides/${r.id}`} className="text-lg font-semibold leading-snug hover:text-primary hover:underline" data-testid={`ride-open-${r.id}`}>{r.title}</Link>
        <div className="mt-2 space-y-1.5 text-sm">
          <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-primary" />{fmtDate(r.ride_date)}{r.meet_time && <><Clock className="ml-2 h-4 w-4 text-primary" />{r.meet_time}</>}</p>
          <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-primary" />{r.start_point}<span className="text-muted-foreground">→</span>{r.destination}</p>
          <p className="flex items-center gap-2"><Flag className="h-4 w-4 text-primary" />{r.distance_km ? `${r.distance_km} km` : "Distance not set"} · {r.joined_count}{r.max_riders ? ` / ${r.max_riders}` : ""} riders</p>
        </div>
        {r.description && <p className="mt-3 line-clamp-3 whitespace-pre-line text-sm text-muted-foreground">{r.description}</p>}
        {r.participants.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Riding: {r.participants.map((p) => p.name).join(", ")}</p>}
        {!past && <div className="mt-4 flex flex-wrap gap-2">
          <Button asChild size="sm" variant="secondary" data-testid={`ride-view-${r.id}`}><Link to={`/rides/${r.id}`}>View ride</Link></Button>
          {!user ? <Button asChild size="sm" variant="outline" data-testid={`ride-login-${r.id}`}><Link to="/login" state={{ from: `/rides/${r.id}` }}>Log in to join</Link></Button>
            : r.joined ? <Button size="sm" variant="outline" onClick={() => act("leave", "You left the ride")} data-testid={`ride-leave-${r.id}`}>Leave ride</Button>
            : r.can_join ? <Button size="sm" onClick={() => act("join", "You joined the ride")} data-testid={`ride-join-${r.id}`}>Join ride</Button>
            : r.status === "scheduled" && !r.is_full && <span className="text-xs text-muted-foreground">Only approved {r.club_name} members can join</span>}
          {r.can_manage && r.status === "scheduled" && <Button size="sm" variant="outline" onClick={() => onEdit(r)} data-testid={`ride-edit-${r.id}`}>Edit</Button>}
          {r.can_manage && r.status === "scheduled" && <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => window.confirm("Cancel this ride?") && act("cancel", "Ride cancelled")} data-testid={`ride-cancel-${r.id}`}>Cancel ride</Button>}
        </div>}
      </div>
    </div>
  );
}

const Section = ({ icon: Icon, title, sub, action, children, testId }) => (
  <section className="mt-8" data-testid={testId}>
    <div className="mb-3 flex items-end justify-between gap-3">
      <div><h2 className="font-display flex items-center gap-2 text-2xl font-bold text-[var(--chocolate)]"><Icon className="h-5 w-5 text-primary" />{title}</h2>
        {sub && <p className="mt-1 text-sm text-muted-foreground">{sub}</p>}</div>{action}
    </div>
    {children}
  </section>
);

function Hero({ counts, canCreate, onNew, ev }) {
  return (
    <div className="rounded-3xl bg-[var(--chocolate)] p-6 text-[#f8eddc] shadow-lg sm:p-8" data-testid="rides-hero">
      <div className="flex gap-2"><span className="rounded-full bg-[var(--mustard)] px-3 py-0.5 text-xs font-bold text-[var(--chocolate)]">Now live</span><span className="rounded-full border border-white/30 px-3 py-0.5 text-xs">Rides</span></div>
      <h1 className="font-display mt-4 text-4xl font-bold leading-tight sm:text-5xl">Every club ride, one place.</h1>
      <p className="mt-3 max-w-xl text-sm text-[#f8eddc]/80 sm:text-base">Follow NERM events, discover club rides across the North East zones and jump into the next ride with your club.</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {ev && <Button asChild className="bg-[var(--mustard)] font-semibold text-[var(--chocolate)] hover:opacity-90" data-testid="rides-explore-event"><Link to="/register">Explore {ev.title}</Link></Button>}
        {canCreate && <Button variant="outline" className="border-white/40 bg-transparent text-[#f8eddc] hover:bg-white/10 hover:text-white" onClick={onNew} data-testid="ride-new-btn"><Plus className="mr-1 h-4 w-4" />Start a club ride</Button>}
        <Button asChild variant="outline" className="border-white/40 bg-transparent text-[#f8eddc] hover:bg-white/10 hover:text-white" data-testid="rides-find-club"><Link to="/clubs">Find your club</Link></Button>
      </div>
      <div className="mt-6 grid grid-cols-3 gap-2">
        {[["Events", counts.events, "rides-stat-events"], ["Upcoming rides", counts.upcoming, "rides-stat-upcoming"], ["Clubs riding", counts.clubs, "rides-stat-clubs"]].map(([l, v, id]) => (
          <div key={l} className="rounded-xl border border-white/10 bg-white/5 px-2 py-3 text-center" data-testid={id}><p className="tnum text-2xl font-bold">{v}</p><p className="text-[10px] uppercase tracking-widest opacity-70">{l}</p></div>))}
      </div>
    </div>
  );
}

function OlderRides({ user, onEdit }) {
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => { setBusy(true); api.get("/rides", { params: { when: "past" } }).then((r) => setItems(r.data)).catch((e) => toast.error(errMsg(e))).finally(() => setBusy(false)); };
  return (
    <Section icon={History} title="Older rides" sub="Club rides from the last 30 days, with the club name and kilometres ridden." testId="rides-older">
      {items === null ? <div className="rounded-2xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground">No older rides loaded yet.
        <div className="mt-3"><Button variant="outline" onClick={load} disabled={busy} data-testid="rides-load-older">{busy ? "Loading…" : "Load last 30 days"}</Button></div></div>
        : !items.length ? <Empty title="No rides in the last 30 days" />
        : <div className="grid gap-4 sm:grid-cols-2">{items.map((r) => <RideCard key={r.id} r={r} reload={load} onEdit={onEdit} user={user} />)}</div>}
    </Section>
  );
}

export default function Rides() {
  const { user, site } = useAuth();
  const [params, setParams] = useSearchParams();
  const [rides, setRides] = useState(null);
  const [err, setErr] = useState(false);
  const [clubs, setClubs] = useState([]);
  const [states, setStates] = useState([]);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [zone, setZone] = useState("");
  const [mine, setMine] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [editing, setEditing] = useState(null);
  const ev = site?.event;
  const load = useCallback(() => { setErr(false); api.get("/rides").then((r) => setRides(r.data)).catch(() => setErr(true)); }, []);
  const canCreate = !!user && (hasRole(user, "registration_admin") || (user.roles || []).includes("club_moderator"));
  useEffect(() => { load(); api.get("/states").then((r) => setStates(r.data)).catch(() => {}); }, [load, user?.id]);
  useEffect(() => {
    if (!canCreate) return;
    api.get("/clubs").then((r) => setClubs(hasRole(user, "registration_admin") ? r.data : r.data.filter((c) => (user.club_scope || []).includes(c.id))));
  }, [canCreate, user]);
  const shown = useMemo(() => (rides || []).filter((r) => (!zone || r.state_id === zone) && (!openOnly || r.public)
    && (!mine || r.is_member || r.can_manage) && `${r.title} ${r.club_name} ${r.start_point} ${r.destination}`.toLowerCase().includes(q.toLowerCase())), [rides, zone, openOnly, mine, q]);
  const zones = useMemo(() => [...new Set(shown.map((r) => r.zone))].sort(), [shown]);
  const open = params.get("new") === "1" && canCreate;
  const setOpen = (v) => setParams(v ? { new: "1" } : {});
  if (err) return <div className="px-4 py-12"><Empty title="Couldn't load rides" action={<Button onClick={load}>Try again</Button>} /></div>;
  if (!rides) return <Spinner />;
  const showEvents = kind !== "rides" && ev && (!q || ev.title.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="px-4 py-6" data-testid="rides-page">
      <Hero counts={{ events: ev ? 1 : 0, upcoming: rides.length, clubs: new Set(rides.map((r) => r.club_id)).size }} canCreate={canCreate} onNew={() => setOpen(true)} ev={ev} />
      <div className="mt-6 space-y-3 rounded-2xl border bg-card p-4" data-testid="rides-browse">
        <p className="flex items-center gap-2 font-semibold"><Search className="h-4 w-4 text-primary" />Browse rides & events</p>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rides, clubs or places" data-testid="rides-search" />
        <div className="grid gap-2 sm:grid-cols-2">
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={SEL} data-testid="rides-kind"><option value="all">Everything</option><option value="events">Events</option><option value="rides">Rides</option></select>
          <select value={zone} onChange={(e) => setZone(e.target.value)} className={SEL} data-testid="rides-zone"><option value="">All zones</option>{states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </div>
        {user && <label className="flex items-center gap-3 text-sm"><Switch checked={mine} onCheckedChange={setMine} data-testid="rides-my-club" />Only my club's rides</label>}
      </div>
      {!user && <div className="mt-4 rounded-2xl border border-[var(--mustard)] bg-[var(--mustard)]/10 p-4" data-testid="rides-login-card">
        <p className="font-semibold text-[var(--chocolate)]">Sign in for your club's rides</p>
        <p className="mt-1 text-sm text-muted-foreground">You're seeing rides open to everyone. Log in to see club-only rides and join rides with your club.</p>
        <Button asChild className="mt-3 w-full" data-testid="rides-login-btn"><Link to="/login"><LogIn className="mr-2 h-4 w-4" />Log in to personalise</Link></Button>
      </div>}
      {kind !== "rides" && <Section icon={Sparkles} title="Current events" sub="The North East Riders Meet and what's next on the calendar." testId="rides-events">
        {showEvents ? <Link to="/register" className="block overflow-hidden rounded-2xl border bg-card shadow-sm transition-transform hover:-translate-y-0.5" data-testid="rides-event-card">
          {ev.banner_path && <img src={publicFile(ev.banner_path)} alt="" className="h-40 w-full object-cover" />}
          <div className="p-4"><p className="text-lg font-semibold">{ev.title}</p>
            <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground"><CalendarDays className="h-4 w-4 text-primary" />{fmtDate(ev.start_date)}{ev.end_date ? ` – ${fmtDate(ev.end_date)}` : ""}{ev.venue ? ` · ${ev.venue}` : ""}</p>
            {ev.host_club && <p className="mt-1 text-sm">Hosted by <b>{ev.host_club}</b></p>}</div>
        </Link> : <Empty title="No event cards match the current filters." />}
      </Section>}
      {kind !== "events" && <Section icon={Compass} title="Rides by zone" sub="Rides from clubs across the North East, grouped by zone with the club up front." testId="rides-by-zone"
        action={<label className="flex shrink-0 items-center gap-2 text-xs"><Switch checked={openOnly} onCheckedChange={setOpenOnly} data-testid="rides-open-only" />Open to everyone</label>}>
        {!shown.length ? <Empty title="No rides match the current filters." text={user?.club_status === "verified" ? "Your club moderators will post rides here." : "Join a club to see and join its rides."}
          action={(q || zone || openOnly || mine) && <Button variant="outline" onClick={() => { setQ(""); setZone(""); setOpenOnly(false); setMine(false); }} data-testid="rides-clear">Clear filters</Button>} />
          : zones.map((z) => (
            <div key={z} className="mb-5" data-testid={`rides-zone-${z.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary"><MapPin className="h-4 w-4" />{z}<span className="rounded-full bg-secondary px-2 text-xs text-muted-foreground">{shown.filter((r) => r.zone === z).length}</span></p>
              <div className="grid gap-4 sm:grid-cols-2">{shown.filter((r) => r.zone === z).map((r) => <RideCard key={r.id} r={r} reload={load} onEdit={setEditing} user={user} />)}</div>
            </div>))}
      </Section>}
      {kind !== "events" && <OlderRides user={user} onEdit={setEditing} />}
      {canCreate && <NewRide open={open} setOpen={setOpen} clubs={clubs} onDone={load} />}
      {editing && <NewRide open setOpen={(v) => !v && setEditing(null)} clubs={clubs} onDone={load} ride={editing} />}
    </div>
  );
}
