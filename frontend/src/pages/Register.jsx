import { LiveSlots } from "@/components/LiveSlots";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Ban, IndianRupee, Loader2, Plus, Search, Ticket, Trash2, Truck, User, Users, UsersRound, UtensilsCrossed } from "lucide-react";
import { api, errMsg, hasRole, inr } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Empty, Field, PageHeader, Spinner } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const feeNum = (v) => { const n = Number(String(v ?? "").replace(/[^0-9.]/g, "")); return Number.isFinite(n) ? n : 0; };
const feeOn = (v, fallback = true) => (v === undefined || v === null || v === "" ? fallback : v === true || v === "true" || v === 1 || v === "1");
const fmtFee = (n) => `₹${n.toLocaleString("en-IN")}`;

function FeeBreakdown({ site }) {
  const s = site || {};
  if (!feeOn(s.register_fee_show)) return null;
  const regOn = feeOn(s.register_fee_reg_show);
  const couponOn = feeOn(s.register_fee_coupon_show);
  if (!regOn && !couponOn) return null;
  const regAmt = feeNum(s.register_fee_reg_amount ?? "5,500");
  const couponAmt = feeNum(s.register_fee_coupon_amount ?? "1,500");
  const total = (regOn ? regAmt : 0) + (couponOn ? couponAmt : 0);
  const eyebrow = s.register_fee_eyebrow ?? "Registration fee";
  const title = String(s.register_fee_title ?? "What your {total} covers").replace("{total}", fmtFee(total));
  const badge = s.register_fee_badge ?? "Per rider · 3 days";
  const note = s.register_fee_note ?? "Food & Beverages QR band will be shipped to your club address in advance.";
  const cards = (regOn ? 1 : 0) + (couponOn ? 1 : 0) + 1;
  return (
    <section className="mb-6 overflow-hidden rounded-2xl border border-[var(--mustard)]/40 bg-card shadow-sm" data-testid="fee-breakdown">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--chocolate)] px-5 py-4 text-[#f4e7d3] sm:px-6">
        <div>
          {eyebrow && <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--mustard)]">{eyebrow}</p>}
          {title && <p className="font-display text-xl font-bold">{title}</p>}
        </div>
        {badge && <span className="rounded-full bg-[var(--mustard)]/15 px-3 py-1 text-xs font-semibold text-[var(--mustard)]">{badge}</span>}
      </div>
      <div className={`grid gap-3 p-5 sm:p-6 ${cards === 3 ? "sm:grid-cols-3" : cards === 2 ? "sm:grid-cols-2" : ""}`}>
        {regOn && (
          <div className="rounded-xl border bg-secondary/60 p-4" data-testid="fee-registration">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><Ticket className="h-4 w-4 text-primary" aria-hidden="true" />{s.register_fee_reg_label ?? "Registration"}</div>
            <p className="mt-2 font-display text-2xl font-bold text-foreground">{fmtFee(regAmt)}</p>
            {(s.register_fee_reg_desc ?? "Event registration fee per rider.") && <p className="mt-1 text-sm text-muted-foreground">{s.register_fee_reg_desc ?? "Event registration fee per rider."}</p>}
          </div>
        )}
        {couponOn && (
          <div className="rounded-xl border bg-secondary/60 p-4" data-testid="fee-coupon">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><UtensilsCrossed className="h-4 w-4 text-primary" aria-hidden="true" />{s.register_fee_coupon_label ?? "Food & Beverages coupon"}</div>
            <p className="mt-2 font-display text-2xl font-bold text-foreground">{fmtFee(couponAmt)}</p>
            {(s.register_fee_coupon_desc ?? "Redeemable on Food & Beverages for 3 days.") && <p className="mt-1 text-sm text-muted-foreground">{s.register_fee_coupon_desc ?? "Redeemable on Food & Beverages for 3 days."}</p>}
          </div>
        )}
        <div className="rounded-xl border border-[var(--terracotta)]/50 bg-[var(--terracotta)]/5 p-4" data-testid="fee-total">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--terracotta)]"><IndianRupee className="h-4 w-4" aria-hidden="true" />{s.register_fee_total_label ?? "Total"}</div>
          <p className="mt-2 font-display text-2xl font-bold text-[var(--terracotta)]">{fmtFee(total)} <span className="text-sm font-semibold">INR</span></p>
          {(s.register_fee_total_desc ?? "Registration + F&B coupon.") && <p className="mt-1 text-sm text-muted-foreground">{s.register_fee_total_desc ?? "Registration + F&B coupon."}</p>}
        </div>
      </div>
      {note && (
        <div className="flex items-start gap-3 border-t bg-[var(--mustard)]/10 px-5 py-3 text-sm text-foreground sm:px-6" data-testid="fee-note">
          <Truck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <p>{note}</p>
        </div>
      )}
    </section>
  );
}

function PkgSelect({ packages, value, onChange, testId }) {
  return (
    <Select value={value || ""} onValueChange={onChange}>
      <SelectTrigger className="w-full sm:w-72" data-testid={testId}><SelectValue placeholder="Choose accommodation" /></SelectTrigger>
      <SelectContent>
        {packages.map((p) => (
          <SelectItem key={p.id} value={p.id} disabled={p.left === 0}>{p.name} · {inr(p.price)}{p.left !== null ? ` · ${p.left} left` : ""}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function RiderRow({ r, packages, onPkg, onRemove, i }) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-3 sm:flex-row sm:items-center" data-testid={`booking-rider-${i}`}>
      <div className="flex-1">
        <p className="font-medium">{r.name}</p>
        <p className="text-xs text-muted-foreground">{r.rider_code} · {r.club || "Independent"}</p>
        {r.profile_missing?.length > 0 && <p className="mt-1 text-xs text-destructive">Profile incomplete: {r.profile_missing.join(", ")}</p>}
      </div>
      <PkgSelect packages={packages} value={r.package_id} onChange={onPkg} testId={`booking-rider-${i}-package`} />
      {onRemove && <Button variant="ghost" size="icon" onClick={onRemove} aria-label="Remove rider" data-testid={`booking-rider-${i}-remove`}><Trash2 className="h-4 w-4 text-destructive" /></Button>}
    </div>
  );
}

function FriendAdder({ onAdd }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!code.trim()) return;
    setBusy(true);
    try { onAdd((await api.get("/riders/lookup", { params: { code } })).data); setCode(""); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex gap-2">
      <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Friend's Rider ID e.g. NERM-000123" data-testid="friend-code-input"
        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} />
      <Button type="button" variant="outline" onClick={add} disabled={busy} data-testid="friend-add-button">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}<span className="ml-1">Add</span>
      </Button>
    </div>
  );
}

function ClubPicker({ user, packages, riders, setRiders, clubId, setClubId }) {
  const [clubs, setClubs] = useState([]);
  const [members, setMembers] = useState([]);
  useEffect(() => { api.get("/admin/clubs/all").then((r) => setClubs(r.data.filter((c) => hasRole(user, "registration_admin") || user.club_scope?.includes(c.id)))); }, [user]);
  useEffect(() => { if (clubId) api.get(`/admin/clubs/${clubId}/members`).then((r) => setMembers(r.data.filter((m) => m.club_status === "verified"))); }, [clubId]);
  const toggle = (m, on) => setRiders(on ? [...riders, { id: m.id, rider_code: m.rider_code, name: m.name, club: clubs.find((c) => c.id === clubId)?.name, package_id: packages[0]?.id }] : riders.filter((r) => r.id !== m.id));
  return (
    <div className="space-y-4">
      <Field label="Club">
        <Select value={clubId || ""} onValueChange={(v) => { setClubId(v); setRiders([]); }}>
          <SelectTrigger data-testid="club-booking-select"><SelectValue placeholder="Select your club" /></SelectTrigger>
          <SelectContent>{clubs.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      {clubId && (members.length ? (
        <div className="grid max-h-72 gap-2 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
          {members.map((m) => (
            <label key={m.id} className="flex items-center gap-3 rounded-md p-2 hover:bg-secondary" data-testid={`club-member-${m.rider_code}`}>
              <Checkbox checked={riders.some((r) => r.id === m.id)} onCheckedChange={(v) => toggle(m, !!v)} />
              <span className="text-sm"><b>{m.name}</b> <span className="text-muted-foreground">{m.rider_code}</span></span>
            </label>
          ))}
        </div>
      ) : <p className="text-sm text-muted-foreground">No verified members in this club yet. Verify members from Admin → Clubs.</p>)}
    </div>
  );
}

export default function Register() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [events, setEvents] = useState(null);
  const [ev, setEv] = useState(null);
  const [params] = useSearchParams();
  const [mode, setMode] = useState(params.get("type") === "club" && (hasRole(user, "registration_admin") || user.roles?.includes("club_moderator")) ? "club" : "self");
  const [riders, setRiders] = useState([]);
  const [clubId, setClubId] = useState("");
  const [agree, setAgree] = useState({ rules: false, privacy: false });
  const [busy, setBusy] = useState(false);
  const [site, setSite] = useState({});
  const isMod = hasRole(user, "registration_admin") || (user.roles?.includes("club_moderator") && user.club_scope?.length);

  useEffect(() => {
    api.get("/events").then((r) => setEvents(r.data.filter((e) => e.status === "open")));
    api.get("/public/site").then((r) => setSite(r.data.settings));
  }, []);
  useEffect(() => { if (events?.length && !ev) api.get(`/events/${events[0].id}`).then((r) => setEv(r.data)); }, [events, ev]);
  const me = useMemo(() => ({ id: user.id, rider_code: user.rider_code, name: user.name, club: null, profile_missing: user.profile_missing }), [user]);
  useEffect(() => {
    if (!ev) return;
    setRiders(mode === "club" ? [] : [{ ...me, package_id: ev.packages.find((p) => p.left !== 0)?.id }]);
    setClubId("");
  }, [mode, ev, me]);

  if (!events) return <Spinner />;
  if (!events.length) return <div className="mx-auto max-w-3xl px-4 py-12"><Empty title="Registration is not open right now" text="Check back soon – the NERM team will open registration for the next edition here." /></div>;
  if (!ev) return <Spinner />;

  const eventYear = Number(ev.edition_year || ev.year || String(ev.start_date || "").slice(0, 4)) || new Date().getFullYear();
  const banYears = (user.ban_years || []).map(Number);
  const bannedForEvent = banYears.includes(eventYear);
  const missing = user.profile_missing || [];
  const subline = `${ev.venue || "Venue TBA"} · Slots are held for ${ev.hold_hours || 48} hours once your payment window opens.`;
  const eventPicker = events.length > 1 && (
    <Select value={ev.id} onValueChange={(v) => api.get(`/events/${v}`).then((r) => setEv(r.data))}>
      <SelectTrigger className="w-64" data-testid="register-event-select"><SelectValue /></SelectTrigger>
      <SelectContent>{events.map((e) => <SelectItem key={e.id} value={e.id}>{e.title}</SelectItem>)}</SelectContent>
    </Select>
  );

  if (bannedForEvent) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <PageHeader title={`Register · ${ev.title}`} sub={subline}>{eventPicker}</PageHeader>
        <section className="rounded-2xl border border-destructive/30 bg-card p-6 sm:p-8" data-testid="register-banned">
          <div className="flex items-start gap-4">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-destructive/10 text-destructive"><Ban className="h-6 w-6" /></span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-destructive">Registration blocked</p>
              <h2 className="mt-1 font-display text-2xl font-bold">You are banned for NERM {eventYear}</h2>
              <p className="mt-2 text-muted-foreground">Your account cannot register for this edition. {user.ban_reason ? <>Reason: <b className="text-foreground">{user.ban_reason}</b>.</> : "Contact your club moderator or the NERM team for reinstatement."}</p>
              <p className="mt-3 text-sm text-muted-foreground">Banned year(s): <span className="font-medium text-foreground">{banYears.join(", ")}</span></p>
              <p className="mt-4 text-sm text-muted-foreground">Once your ban is reinstated, this page will unlock automatically.</p>
            </div>
          </div>
        </section>
      </div>
    );
  }
  if (missing.length > 0) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <PageHeader title={`Register · ${ev.title}`} sub={subline}>{eventPicker}</PageHeader>
        <section className="rounded-2xl border border-[var(--mustard)]/50 bg-card p-6 sm:p-8" data-testid="register-profile-gate">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Profile setup required</p>
          <h2 className="mt-1 font-display text-2xl font-bold">Complete your profile before registering</h2>
          <p className="mt-2 text-muted-foreground">These details are still missing: <b className="text-foreground">{missing.join(", ")}</b>.</p>
          <Button className="mt-5" onClick={() => nav("/profile?edit=1")} data-testid="register-complete-profile">Complete profile setup</Button>
        </section>
      </div>
    );
  }
  if (user.club_status !== "verified") {
    const clubMessage = user.club_status === "pending"
      ? "Your club join request is waiting for moderator approval. You can register once a club moderator approves you."
      : user.club_status === "rejected"
        ? "Your last club join request was rejected. Join a club again and wait for moderator approval."
        : "You need to join a club and get approved by its moderator before you can register.";
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <PageHeader title={`Register · ${ev.title}`} sub={subline}>{eventPicker}</PageHeader>
        <section className="rounded-2xl border border-[var(--mustard)]/50 bg-card p-6 sm:p-8" data-testid="register-club-gate">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Club membership required</p>
          <h2 className="mt-1 font-display text-2xl font-bold">{user.club_status === "pending" ? "Waiting for your club moderator" : "Join a club first"}</h2>
          <p className="mt-2 text-muted-foreground">{clubMessage}</p>
          <Button className="mt-5" onClick={() => nav("/clubs")} data-testid="register-join-club">{user.club_status === "pending" ? "View clubs" : "Join a club"}</Button>
        </section>
      </div>
    );
  }

  const pkgById = Object.fromEntries(ev.packages.map((p) => [p.id, p]));
  const total = riders.reduce((s, r) => s + Number(pkgById[r.package_id]?.price || 0), 0);
  const setPkg = (i) => (v) => setRiders(riders.map((r, j) => (j === i ? { ...r, package_id: v } : r)));
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/events/${ev.id}/bookings`, {
        booking_type: mode, club_id: mode === "club" ? clubId : null,
        items: riders.map((x) => ({ rider_code: x.rider_code, package_id: x.package_id })),
        rules_accepted: agree.rules, privacy_accepted: agree.privacy,
      });
      toast.success(`Booking ${r.data.ref} submitted`);
      nav(`/bookings/${r.data.id}`);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const modes = [["self", "For myself", User], ["friends", "With friends", UsersRound], ...(isMod ? [["club", "Club booking (bulk)", Users]] : [])];
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <PageHeader title={`Register · ${ev.title}`} sub={`${ev.venue || "Venue TBA"} · Slots are held for ${ev.hold_hours || 48} hours once your payment window opens.`}>
        {eventPicker}
      </PageHeader>
      <FeeBreakdown site={site} />
      <div className="mb-6"><LiveSlots eventId={ev.id} /></div>
      <div className="grid gap-2 sm:grid-cols-3">
        {modes.map(([k, label, Icon]) => (
          <button key={k} onClick={() => setMode(k)} data-testid={`booking-mode-${k}`}
            className={`flex items-center gap-3 rounded-lg border p-4 text-left transition-colors ${mode === k ? "border-primary bg-accent" : "bg-card hover:bg-secondary"}`}>
            <Icon className="h-5 w-5 text-primary" /><span className="font-medium">{label}</span>
          </button>
        ))}
      </div>
      <section className="mt-6 space-y-3 rounded-lg border bg-card p-4 sm:p-6">
        <p className="font-semibold">Riders & accommodation</p>
        {mode === "club" && <ClubPicker user={user} packages={ev.packages} riders={riders} setRiders={setRiders} clubId={clubId} setClubId={setClubId} />}
        {riders.map((r, i) => (
          <RiderRow key={r.rider_code} r={r} i={i} packages={ev.packages} onPkg={setPkg(i)}
            onRemove={mode === "friends" ? () => setRiders(riders.filter((_, j) => j !== i)) : null} />
        ))}
        {mode === "friends" && (
          <FriendAdder onAdd={(f) => riders.some((r) => r.rider_code === f.rider_code) ? toast.error("Already added") : setRiders([...riders, { ...f, package_id: ev.packages[0]?.id }])} />
        )}
        {mode === "friends" && <p className="text-xs text-muted-foreground">Up to {ev.max_riders_per_booking || 5} riders per booking. Every friend needs their own NERM profile.</p>}
      </section>
      <section className="mt-6 space-y-4 rounded-lg border bg-card p-4 sm:p-6">
        <p className="font-semibold">Review & declarations</p>
        <div className="flex items-center justify-between rounded-md bg-secondary p-4">
          <span className="text-sm">{riders.length} rider(s)</span>
          <span className="tnum text-xl font-semibold text-primary" data-testid="booking-total">{inr(total)}</span>
        </div>
        {ev.rules_text && <details className="rounded-md border p-3 text-sm"><summary className="cursor-pointer font-medium">Event rules</summary><p className="mt-2 whitespace-pre-line text-muted-foreground">{ev.rules_text}</p></details>}
        <label className="flex items-start gap-3 text-sm"><Checkbox checked={agree.rules} onCheckedChange={(v) => setAgree({ ...agree, rules: !!v })} data-testid="agree-rules" />I accept the event rules and the refund policy.</label>
        <label className="flex items-start gap-3 text-sm"><Checkbox checked={agree.privacy} onCheckedChange={(v) => setAgree({ ...agree, privacy: !!v })} data-testid="agree-privacy" />
          <span>{ev.privacy_notice || site.privacy_notice || "I agree to the privacy notice."}</span></label>
        <div className="flex justify-end">
          <Button size="lg" onClick={submit} disabled={busy || !riders.length || !agree.rules || !agree.privacy || riders.some((r) => !r.package_id)} data-testid="booking-submit-button">
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Submit registration
          </Button>
        </div>
      </section>
    </div>
  );
}
