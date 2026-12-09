import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { CalendarDays, Clock, Flag, MapPin, Plus, Users } from "lucide-react";
import { api, errMsg, fmtDate, hasRole } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Empty, Field, PageHeader, Spinner } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const BLANK = { club_id: "", title: "", ride_date: "", meet_time: "", start_point: "", destination: "", distance_km: "", max_riders: "", description: "" };

function NewRide({ open, setOpen, clubs, onDone, ride }) {
  const [f, setF] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (ride) setF({ ...BLANK, ...Object.fromEntries(Object.keys(BLANK).map((k) => [k, ride[k] ?? ""])) });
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
          <div className="sm:col-span-2"><Field label="Details, route & rules"><Textarea value={f.description} onChange={set("description")} data-testid="ride-description" /></Field></div>
          <Button type="submit" disabled={busy || !f.club_id} data-testid="ride-submit">{busy ? "Saving…" : ride ? "Save changes" : "Create ride"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RideCard({ r, reload, onEdit }) {
  const [busy, setBusy] = useState(false);
  const act = async (path, msg) => {
    if (busy) return;
    setBusy(true);
    try { await api.post(`/rides/${r.id}/${path}`); toast.success(msg); reload(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className={`tribal-frame rounded-lg border bg-card p-5 pt-7 ${r.status === "cancelled" ? "opacity-60" : ""}`} data-testid={`ride-${r.id}`}>
      <div className="flex items-start justify-between gap-2">
        <div><p className="text-xs font-medium text-primary">{r.club_name}</p><p className="text-lg font-semibold">{r.title}</p></div>
        {r.status === "cancelled" ? <span className="rounded-full bg-[#fef2f2] px-2 py-0.5 text-xs text-[#991b1b]">Cancelled</span>
          : r.is_full ? <span className="rounded-full bg-secondary px-2 py-0.5 text-xs">Full</span> : null}
      </div>
      <div className="mt-3 space-y-1.5 text-sm">
        <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-primary" />{fmtDate(r.ride_date)}{r.meet_time && <><Clock className="ml-2 h-4 w-4 text-primary" />{r.meet_time}</>}</p>
        <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-primary" />{r.start_point}</p>
        <p className="flex items-center gap-2"><Flag className="h-4 w-4 text-primary" />{r.destination}{r.distance_km ? ` · ${r.distance_km} km` : ""}</p>
        <p className="flex items-center gap-2"><Users className="h-4 w-4 text-primary" />{r.joined_count}{r.max_riders ? ` / ${r.max_riders}` : ""} riders joined</p>
      </div>
      {r.description && <p className="mt-3 whitespace-pre-line text-sm text-muted-foreground">{r.description}</p>}
      {r.participants.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Riding: {r.participants.map((p) => p.name).join(", ")}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {r.joined ? <Button size="sm" variant="outline" onClick={() => act("leave", "You left the ride")} data-testid={`ride-leave-${r.id}`}>Leave ride</Button>
          : r.can_join ? <Button size="sm" onClick={() => act("join", "You joined the ride")} data-testid={`ride-join-${r.id}`}>Join ride</Button>
          : r.status === "scheduled" && !r.is_full && <span className="text-xs text-muted-foreground">Only approved {r.club_name} members can join</span>}
        {r.can_manage && r.status === "scheduled" && <Button size="sm" variant="outline" onClick={() => onEdit(r)} data-testid={`ride-edit-${r.id}`}>Edit</Button>}
        {r.can_manage && r.status === "scheduled" && <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => window.confirm("Cancel this ride?") && act("cancel", "Ride cancelled")} data-testid={`ride-cancel-${r.id}`}>Cancel ride</Button>}
      </div>
    </div>
  );
}

export default function Rides() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [rides, setRides] = useState(null);
  const [err, setErr] = useState(false);
  const [clubs, setClubs] = useState([]);
  const [tab, setTab] = useState("mine");
  const [editing, setEditing] = useState(null);
  const load = useCallback(() => { setErr(false); api.get("/rides").then((r) => setRides(r.data)).catch(() => setErr(true)); }, []);
  const canCreate = hasRole(user, "registration_admin") || (user.roles || []).includes("club_moderator");
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!canCreate) return;
    api.get("/clubs").then((r) => setClubs(hasRole(user, "registration_admin") ? r.data : r.data.filter((c) => (user.club_scope || []).includes(c.id))));
  }, [canCreate, user]);
  const open = params.get("new") === "1" && canCreate;
  const setOpen = (v) => setParams(v ? { new: "1" } : {});
  if (err) return <div className="mx-auto max-w-3xl px-4 py-12"><Empty title="Couldn't load club rides" action={<Button onClick={load}>Try again</Button>} /></div>;
  if (!rides) return <Spinner />;
  const shown = rides.filter((r) => tab === "all" || r.club_id === user.club_id || r.can_manage);
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <PageHeader title="Club rides" sub="Rides created by club moderators. Approved members of the club can join.">
        {canCreate && <Button onClick={() => setOpen(true)} data-testid="ride-new-btn"><Plus className="mr-1 h-4 w-4" />Start a club ride</Button>}
      </PageHeader>
      <div className="mb-4 flex gap-2">
        {[["mine", "My club"], ["all", "All clubs"]].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-md px-4 py-2 text-sm font-medium ${tab === k ? "bg-accent text-accent-foreground" : "bg-secondary"}`} data-testid={`rides-tab-${k}`}>{l}</button>))}
      </div>
      {!shown.length ? <Empty title="No club rides yet" text={user.club_status === "verified" ? "Your club moderators will post rides here." : "Join a club to see and join its rides."} />
        : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{shown.map((r) => <RideCard key={r.id} r={r} reload={load} onEdit={setEditing} />)}</div>}
      {canCreate && <NewRide open={open} setOpen={setOpen} clubs={clubs} onDone={load} />}
      {editing && <NewRide open setOpen={(v) => !v && setEditing(null)} clubs={clubs} onDone={load} ride={editing} />}
    </div>
  );
}
