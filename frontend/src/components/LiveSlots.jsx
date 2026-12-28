import { useEffect, useState } from "react";
import { api } from "@/lib/api";

const Stat = ({ label, value, tone, testId }) => (
  <div className={`rounded-lg px-2 py-2 text-center ${tone}`} data-testid={testId}>
    <p className="tnum text-xl font-bold">{value ?? "—"}</p><p className="text-[11px] font-medium opacity-80">{label}</p>
  </div>
);

export function LiveSlots({ eventId }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    if (!eventId) return undefined;
    const load = () => api.get(`/events/${eventId}/live-slots`).then((r) => setD(r.data)).catch(() => {});
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [eventId]);
  if (!d) return null;
  return (
    <div className="rounded-xl border bg-card p-4" data-testid="live-slots">
      <div className="flex items-center justify-between"><p className="font-display text-lg font-bold text-[var(--chocolate)]">Live registration board</p>
        <span className="flex items-center gap-1 text-xs text-[#1e4620]"><span className="h-2 w-2 animate-pulse rounded-full bg-[#16a34a]" />Live</span></div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Stat label="Slots sold" value={d.total.sold} tone="bg-[#edf7ed] text-[#1e4620]" testId="live-sold" />
        <Stat label="Awaiting payment" value={d.total.awaiting_payment} tone="bg-[#fffbeb] text-[#854d0e]" testId="live-awaiting" />
        <Stat label="Slots available" value={d.total.sold_out ? "Sold out" : d.total.available ?? "Open"} tone={d.total.sold_out ? "bg-[#fef2f2] text-[#991b1b]" : "bg-secondary"} testId="live-available" />
      </div>
      {d.phases.length > 0 && (
        <div className="mt-4 space-y-2" data-testid="live-phases">
          {d.phases.map((p) => (
            <div key={p.id} className="rounded-lg border p-3 text-sm" data-testid={`live-phase-${p.id}`}>
              <div className="flex items-start justify-between gap-2"><p className="min-w-0 font-semibold">{p.name}</p>
                {p.sold_out ? <span className="shrink-0 rounded-full bg-[#991b1b] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-white" data-testid={`live-phase-soldout-${p.id}`}>Sold out</span>
                  : p.active && <span className="shrink-0 rounded-full bg-primary/10 px-2 text-xs text-primary">Open</span>}</div>
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs leading-5 text-muted-foreground">
                <span>Sold {p.sold}</span>
                <span>Awaiting payment {p.awaiting_payment}</span>
                <span>In review {p.in_review}</span>
                <span>Available {p.sold_out ? 0 : p.available ?? "no limit"}</span>
              </div>
              {p.capacity ? <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full bg-primary" style={{ width: `${Math.min(100, ((p.sold + p.awaiting_payment + p.in_review) / p.capacity) * 100)}%` }} /></div> : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
