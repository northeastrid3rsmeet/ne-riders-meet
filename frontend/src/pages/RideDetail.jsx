import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, CalendarDays, Clock, ExternalLink, Flag, ListChecks, MapPin, Route as RouteIcon, ShieldCheck, Users } from "lucide-react";
import { api, errMsg, fmtDate, hasRole, publicFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Avatar, Empty, Spinner } from "@/components/common";
import { Button } from "@/components/ui/button";
import { NewRide } from "@/pages/Rides";

const mapLink = (r) => r.map_url || `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(r.start_point)}&destination=${encodeURIComponent(r.destination)}&travelmode=driving`;

const Block = ({ icon: Icon, title, children, testId }) => (
  <div className="rounded-2xl border bg-card p-5" data-testid={testId}>
    <p className="mb-2 flex items-center gap-2 font-semibold"><Icon className="h-4 w-4 text-primary" />{title}</p>{children}
  </div>
);

function Riders({ r, user }) {
  if (!r.participants.length) return <p className="text-sm text-muted-foreground">{r.joined_count ? `${r.joined_count} riders joined. ${user ? `Only ${r.club_name} members can see who's riding.` : "Log in as a club member to see who's riding."}` : "No riders have joined yet."}</p>;
  return (
    <div className="grid gap-2 sm:grid-cols-2" data-testid="ride-detail-riders">
      {r.participants.map((p) => (
        <div key={p.id} className="flex items-center gap-3 rounded-lg bg-secondary/60 p-2">
          <Avatar path={p.photo_path} name={p.name} className="h-9 w-9 text-xs" />
          <div className="min-w-0"><p className="truncate text-sm font-medium">{p.name}</p><p className="tnum text-xs text-muted-foreground">{p.rider_code}</p></div>
        </div>))}
    </div>
  );
}

export default function RideDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [r, setR] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  const load = useCallback(() => api.get(`/rides/${id}`).then((x) => setR(x.data)).catch((e) => setErr(errMsg(e))), [id]);
  useEffect(() => { load(); }, [load, user?.id]);
  const act = async (path, msg) => {
    setBusy(true);
    try { await api.post(`/rides/${id}/${path}`); toast.success(msg); load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  if (err) return <div className="px-4 py-12"><Empty title="Ride not found" text={err} action={<Button asChild variant="outline"><Link to="/rides">Back to rides</Link></Button>} /></div>;
  if (!r) return <Spinner />;
  const past = r.ride_date < new Date().toISOString().slice(0, 10);
  return (
    <div className="space-y-4 px-4 py-6" data-testid="ride-detail">
      <Link to="/rides" className="inline-flex items-center gap-1 text-sm text-primary" data-testid="ride-detail-back"><ArrowLeft className="h-4 w-4" />All rides</Link>
      <div className="overflow-hidden rounded-3xl bg-[var(--chocolate)] text-[#f8eddc] shadow-lg">
        <div className="flex items-center gap-3 px-5 pt-5">
          {r.club_logo && <img src={publicFile(r.club_logo)} alt="" className="h-12 w-12 rounded-full bg-white object-contain p-0.5" />}
          <div><p className="font-semibold">{r.club_name}</p><p className="text-xs uppercase tracking-wider text-[var(--mustard)]">{r.zone}</p></div>
          <span className="ml-auto rounded-full bg-white/15 px-3 py-0.5 text-xs" data-testid="ride-detail-status">{r.status === "cancelled" ? "Cancelled" : past ? "Completed" : r.is_full ? "Full" : r.public ? "Open ride" : "Club only"}</span>
        </div>
        <div className="px-5 pb-6 pt-4">
          <h1 className="font-display text-3xl font-bold leading-tight sm:text-4xl" data-testid="ride-detail-title">{r.title}</h1>
          <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-[var(--mustard)]" />{fmtDate(r.ride_date)}{r.meet_time && <><Clock className="ml-2 h-4 w-4 text-[var(--mustard)]" />{r.meet_time}</>}</p>
            <p className="flex items-center gap-2"><Flag className="h-4 w-4 text-[var(--mustard)]" />{r.distance_km ? `${r.distance_km} km` : "Distance not set"}</p>
            <p className="flex items-center gap-2 sm:col-span-2"><MapPin className="h-4 w-4 shrink-0 text-[var(--mustard)]" />{r.start_point} → {r.destination}</p>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button asChild className="bg-[var(--mustard)] font-semibold text-[var(--chocolate)] hover:opacity-90" data-testid="ride-detail-map"><a href={mapLink(r)} target="_blank" rel="noreferrer"><ExternalLink className="mr-2 h-4 w-4" />Open map</a></Button>
            {!past && r.status === "scheduled" && (!user ? <Button asChild variant="outline" className="border-white/40 bg-transparent text-[#f8eddc] hover:bg-white/10 hover:text-white" data-testid="ride-detail-login"><Link to="/login" state={{ from: `/rides/${id}` }}>Log in to join</Link></Button>
              : r.joined ? <Button variant="outline" disabled={busy} className="border-white/40 bg-transparent text-[#f8eddc] hover:bg-white/10 hover:text-white" onClick={() => act("leave", "You left the ride")} data-testid="ride-detail-leave">Leave ride</Button>
              : r.can_join ? <Button disabled={busy} onClick={() => act("join", "You joined the ride")} data-testid="ride-detail-join">Join ride</Button>
              : !r.is_full && <span className="self-center text-xs opacity-80">Only approved {r.club_name} members can join</span>)}
            {r.can_manage && r.status === "scheduled" && <Button variant="outline" className="border-white/40 bg-transparent text-[#f8eddc] hover:bg-white/10 hover:text-white" onClick={() => setEdit(true)} data-testid="ride-detail-edit">Edit ride</Button>}
          </div>
        </div>
      </div>
      {r.description && <Block icon={ListChecks} title="About this ride" testId="ride-detail-about"><p className="whitespace-pre-line text-sm">{r.description}</p></Block>}
      <Block icon={RouteIcon} title="Full route" testId="ride-detail-route"><p className="whitespace-pre-line text-sm">{r.route || `${r.start_point} → ${r.destination}`}</p></Block>
      <Block icon={ShieldCheck} title="Ride rules" testId="ride-detail-rules"><p className="whitespace-pre-line text-sm">{r.rules || "Follow your ride captain, wear full riding gear and keep to the speed limits."}</p></Block>
      <Block icon={Users} title={`Joined riders · ${r.joined_count}${r.max_riders ? ` / ${r.max_riders}` : ""}`} testId="ride-detail-joined"><Riders r={r} user={user} /></Block>
      {edit && <NewRide open setOpen={(v) => !v && setEdit(false)} clubs={[]} onDone={load} ride={r} />}
      {user && hasRole(user, "registration_admin") && <p className="text-xs text-muted-foreground">Created by {r.created_by_name}</p>}
    </div>
  );
}
