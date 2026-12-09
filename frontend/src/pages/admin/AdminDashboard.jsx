import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, inr, STATUS } from "@/lib/api";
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

export default function AdminDashboard() {
  const { eventId, event } = useAdmin();
  const [d, setD] = useState(null);
  useEffect(() => { if (eventId) { setD(null); api.get("/admin/dashboard", { params: { event_id: eventId } }).then((r) => setD(r.data)).catch(() => setD("denied")); } }, [eventId]);
  if (!eventId) return <Empty title="No event yet" text="Create the first NERM event in Events & pricing." />;
  if (d === "denied") return <Empty title="Nothing to show here yet" text="Your role has no club or state assigned, or the dashboard is not part of your role. Use the menu on the left." />;
  if (!d) return <Spinner />;
  const s = d.by_status;
  const confirmed = (s.CONFIRMED || 0) + (s.CHECKED_IN || 0);
  const collected = d.bookings.confirmed?.amount || 0;
  return (
    <div>
      <PageHeader title="Dashboard" sub={event?.title} />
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
      <div className="mt-4 flex flex-wrap gap-2 text-sm">
        <Link to="/admin/verification" className="rounded-md border bg-card px-3 py-2 hover:bg-secondary">Open verification queue →</Link>
        <Link to="/admin/payments" className="rounded-md border bg-card px-3 py-2 hover:bg-secondary">Review payments →</Link>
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
