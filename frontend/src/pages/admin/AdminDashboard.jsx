import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BadgeCheck, Bike, ChevronRight, ClipboardCheck, LifeBuoy, ListChecks, Repeat, Siren, UserPlus, Users, Wallet } from "lucide-react";
import { api, hasRole, inr, publicFile, STATUS } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Empty, PageHeader, Spinner, Stat } from "@/components/common";
import { useAdmin } from "./AdminLayout";

const Breakdown = ({ title, data, testId }) => {
  const rows = Object.entries(data || {}).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="rounded-lg border bg-card p-4" data-testid={testId}>
      <p className="mb-3 font-semibold">{title}</p>
      {!rows.length && <p className="text-sm text-muted-foreground">No data yet</p>}
      <div className="space-y-2">
        {rows.slice(0, 12).map(([k, v]) => (
          <div key={k} className="text-sm">
            <div className="flex justify-between gap-2"><span className="truncate">{STATUS[k]?.[0] || k}</span><span className="tnum font-medium">{v}</span></div>
            <div className="mt-1 h-1.5 rounded bg-secondary"><div className="h-1.5 rounded bg-primary" style={{ width: `${(v / max) * 100}%` }} /></div>
          </div>
        ))}
      </div>
    </div>
  );
};

const TODOS = [
  ["verification", "Riders to verify", "/admin/verification", ClipboardCheck],
  ["payments", "Payments to check", "/admin/payments", Wallet],
  ["held", "Failed payments on hold", "/admin/payments", Wallet],
  ["join_requests", "Club join requests", "/admin/clubs", UserPlus],
  ["club_approvals", "New clubs to approve", "/club-approvals", BadgeCheck],
  ["tickets", "Open support tickets", "/admin/support", LifeBuoy],
  ["transfers", "Slot transfers", "/admin/transfers", Repeat],
  ["sos", "Active SOS alerts", "/sos-monitor", Siren],
];

function Todos({ eventId }) {
  const [t, setT] = useState(null);
  useEffect(() => {
    const load = () => api.get("/admin/todos", { params: { event_id: eventId } }).then((r) => setT(r.data)).catch(() => setT((x) => x || {}));
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [eventId]);
  if (!t) return null;
  const items = TODOS.filter(([k]) => k in t);
  if (!items.length) return null;
  return (
    <div className="mb-6" data-testid="admin-todos">
      <p className="mb-2 text-sm font-semibold">Your to-do list</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {items.map(([k, label, to, Icon]) => (
          <Link key={k} to={to} data-testid={`todo-${k}`}
            className={`group flex items-center gap-3 rounded-xl border p-4 transition-transform hover:-translate-y-0.5 ${t[k] ? (k === "sos" ? "border-[#b91c1c] bg-[#fef2f2]" : "border-primary/40 bg-accent") : "bg-card"}`}>
            <Icon className={`h-6 w-6 shrink-0 ${t[k] ? (k === "sos" ? "text-[#b91c1c]" : "text-primary") : "text-muted-foreground"}`} />
            <div className="min-w-0"><p className="tnum text-2xl font-bold leading-none">{t[k]}</p><p className="mt-1 text-xs text-muted-foreground">{label}</p></div>
            <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Link>))}
      </div>
    </div>
  );
}

const QUICK = [
  ["Members & join requests", "/admin/clubs", UserPlus],
  ["Bulk register members", "/register?type=club", Users],
  ["Start a club ride", "/rides?new=1", Bike],
  ["Club registrations", "/admin/registrations", ListChecks],
];

function ModeratorHome({ user }) {
  const [clubs, setClubs] = useState([]);
  useEffect(() => { api.get("/clubs").then((r) => setClubs(r.data.filter((c) => (user.club_scope || []).includes(c.id)))).catch(() => {}); }, [user]);
  return (
    <div className="mb-6 space-y-4" data-testid="moderator-home">
      <div className="flex items-center gap-4 rounded-2xl bg-[var(--chocolate)] p-5 text-[#f8eddc]">
        {clubs[0]?.logo_path && <img src={publicFile(clubs[0].logo_path)} alt="" className="h-14 w-14 rounded-full bg-white object-contain p-1" />}
        <div><p className="text-xs uppercase tracking-widest text-[var(--mustard)]">Club admin</p>
          <p className="font-display text-2xl font-bold" data-testid="moderator-club-name">{clubs.map((c) => c.name).join(" · ") || "Your club"}</p>
          <p className="text-sm opacity-80">Hi {user.name.split(" ")[0]} – here's what needs you today.</p></div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {QUICK.map(([l, to, Icon]) => (
          <Link key={to} to={to} className="flex flex-col items-start gap-2 rounded-xl border bg-card p-4 text-sm font-medium transition-colors hover:bg-secondary" data-testid={`quick-${l.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
            <Icon className="h-5 w-5 text-primary" />{l}</Link>))}
      </div>
    </div>
  );
}

export default function AdminDashboard() {
  const { user } = useAuth();
  const { eventId, event } = useAdmin();
  const [d, setD] = useState(null);
  const modOnly = (user.roles || []).includes("club_moderator") && !hasRole(user, "registration_admin", "finance_admin", "auditor");
  useEffect(() => { if (eventId) { setD(null); api.get("/admin/dashboard", { params: { event_id: eventId } }).then((r) => setD(r.data)).catch(() => setD("denied")); } }, [eventId]);
  if (!eventId) return <Empty title="No event yet" text="Create the first NERM event in Events & pricing." />;
  const top = <>{modOnly && <ModeratorHome user={user} />}<Todos eventId={eventId} /></>;
  if (d === "denied") return <div>{top}<Empty title="Nothing more to show here yet" text="Your role has no club or state assigned yet. Use the admin menu." /></div>;
  if (!d) return <Spinner />;
  const s = d.by_status;
  const confirmed = (s.CONFIRMED || 0) + (s.CHECKED_IN || 0);
  const collected = d.bookings.confirmed?.amount || 0;
  return (
    <div>
      <PageHeader title={modOnly ? "Club dashboard" : "Dashboard"} sub={event?.title} />
      {top}
      <div className="grid grid-cols-2 divide-x divide-y rounded-lg border bg-card sm:grid-cols-4 sm:divide-y-0">
        <Stat label="Confirmed riders" value={confirmed} testId="stat-confirmed" />
        <Stat label="Awaiting verification" value={d.pending_verification} testId="stat-pending-verification" />
        <Stat label="Payments to review" value={d.scoped ? "—" : d.payment_review} testId="stat-payment-review" />
        <Stat label="Collected (verified)" value={d.scoped ? "—" : inr(collected)} testId="stat-collected" />
      </div>
      <div className="mt-3 grid grid-cols-2 divide-x rounded-lg border bg-card sm:grid-cols-4">
        <Stat label="Checked in" value={s.CHECKED_IN || 0} testId="stat-checked-in" />
        <Stat label="Awaiting payment" value={s.PAYMENT_PENDING || 0} />
        <Stat label="Rejected / cancelled" value={(s.REJECTED || 0) + (s.CANCELLED || 0)} />
        <Stat label={d.scoped ? "Registrations in your scope" : "Rider profiles"} value={d.riders_total} />
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Breakdown title="By status" data={d.by_status} testId="breakdown-status" />
        <Breakdown title="By state" data={d.by_state} testId="breakdown-state" />
        <Breakdown title="By club" data={d.by_club} testId="breakdown-club" />
        <Breakdown title="By accommodation" data={d.by_package} testId="breakdown-package" />
      </div>
    </div>
  );
}
