import { Link } from "react-router-dom";
import { Check, HelpCircle, Ticket } from "lucide-react";
import { inr } from "@/lib/api";
import { CONFIRMED_DEFAULTS, withDefaults } from "@/lib/templateDefaults";
import { StatusPill } from "@/components/common";
import { Button } from "@/components/ui/button";

const STRIPE_COLOURS = ["var(--terracotta)", "var(--mustard)", "var(--forest)", "var(--chocolate)"];

export default function PaymentConfirmedView({ settings, booking, preview = false }) {
  const c = withDefaults(settings, CONFIRMED_DEFAULTS);
  const pay = booking.payment || {};
  const amount = pay.amount != null ? ` (${inr(pay.amount)})` : "";
  const steps = String(c.confirmed_steps).split("\n").map((x) => x.trim()).filter(Boolean);
  const riders = booking.registrations || [];

  return (
    <div
      className={`mx-auto w-full max-w-3xl ${preview ? "px-2 py-4 sm:px-4" : "px-4 py-8 sm:px-6 sm:py-12"}`}
      data-testid={preview ? "confirmed-template-preview" : "registration-confirmed"}
    >
      <article className="relative overflow-hidden rounded-[26px] border border-[#eadfce] bg-card shadow-[0_28px_60px_-34px_rgba(58,35,18,0.5)]">
        <div className="grid h-1.5 grid-cols-4" aria-hidden="true">
          {STRIPE_COLOURS.map((colour) => <span key={colour} style={{ background: colour }} />)}
        </div>

        <header className="relative overflow-hidden bg-[radial-gradient(120%_90%_at_50%_0%,#fff6e6_0%,#ffffff_70%)] px-5 pb-8 pt-9 text-center sm:px-10 sm:pt-11">
          <span aria-hidden="true" className="pointer-events-none absolute -left-16 top-6 h-40 w-40 rounded-full bg-[var(--mustard)]/15 blur-2xl" />
          <span aria-hidden="true" className="pointer-events-none absolute -right-16 bottom-0 h-44 w-44 rounded-full bg-[var(--terracotta)]/10 blur-2xl" />

          <div className="relative mx-auto mb-5 grid h-20 w-20 place-items-center rounded-full border border-[var(--forest)]/20 bg-[var(--forest)]/10 motion-safe:animate-[confirmPop_.55s_cubic-bezier(.2,.8,.2,1)_both]">
            <div className="grid h-14 w-14 place-items-center rounded-full bg-[var(--forest)] text-white shadow-[0_10px_24px_-10px_rgba(59,110,68,0.9)]">
              <Check className="h-7 w-7" strokeWidth={3} aria-hidden="true" />
            </div>
          </div>

          <p className="relative text-[11px] font-bold uppercase tracking-[0.24em] text-[var(--terracotta)]">{c.confirmed_eyebrow}</p>
          <h1 className="font-display relative mt-2 text-3xl font-bold tracking-tight text-[var(--chocolate)] sm:text-[2.5rem] sm:leading-tight">{c.confirmed_title}</h1>
          <p className="relative mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
            {c.confirmed_subtitle.replace("{amount}", amount)}
          </p>

          <div className="relative mt-5 inline-flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-[#eadfce] bg-white/85 px-4 py-2 text-xs text-[var(--chocolate)] sm:text-sm">
            <span className="inline-flex items-center gap-1.5 font-medium"><Ticket className="h-4 w-4 text-[var(--terracotta)]" aria-hidden="true" />Receipt</span>
            <span className="tnum font-bold">{booking.receipt_no}</span>
            {pay.utr && <><span aria-hidden="true" className="text-muted-foreground/60">·</span><span className="text-muted-foreground">Ref <span className="tnum font-semibold text-[var(--chocolate)]">{pay.utr}</span></span></>}
          </div>
        </header>

        <div className="relative border-t border-dashed border-[#e2d5c2]" aria-hidden="true">
          <span className="absolute -left-3 -top-3 h-6 w-6 rounded-full border border-[#eadfce] bg-background" />
          <span className="absolute -right-3 -top-3 h-6 w-6 rounded-full border border-[#eadfce] bg-background" />
        </div>

        <div className="grid grid-cols-3 divide-x divide-[#f0e6d8] bg-[#fbf6ee] text-center">
          <div className="px-2 py-4 sm:py-5">
            <p className="tnum font-display text-xl font-bold text-[var(--chocolate)] sm:text-2xl">{riders.length}</p>
            <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground sm:text-[11px]">{riders.length === 1 ? "Rider" : "Riders"}</p>
          </div>
          <div className="px-2 py-4 sm:py-5">
            <p className="truncate px-1 text-base font-bold text-[var(--chocolate)] sm:text-lg">Confirmed</p>
            <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground sm:text-[11px]">Status</p>
          </div>
          <div className="px-2 py-4 sm:py-5">
            <p className="tnum font-display text-xl font-bold text-[var(--chocolate)] sm:text-2xl">{pay.amount != null ? inr(pay.amount) : "—"}</p>
            <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground sm:text-[11px]">Paid</p>
          </div>
        </div>

        <div className="space-y-8 px-5 py-8 sm:px-10 sm:py-10">
          <section aria-labelledby="confirmed-next-heading">
            <h2 id="confirmed-next-heading" className="text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--terracotta)]">What happens next</h2>
            <ol className="mt-4 grid gap-3 sm:grid-cols-3">
              {steps.map((step, i) => (
                <li key={step} className="relative rounded-2xl border border-[#efe4d4] bg-[#fdfaf5] p-4">
                  <span className="tnum font-display text-lg font-bold text-[var(--terracotta)]">{String(i + 1).padStart(2, "0")}</span>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--chocolate)]">{step}</p>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="confirmed-riders-heading" className="overflow-hidden rounded-2xl border border-[#efe4d4]">
            <h2 id="confirmed-riders-heading" className="border-b border-[#efe4d4] bg-[#fbf6ee] px-4 py-3 text-sm font-bold text-[var(--chocolate)]">
              Riders <span className="tnum text-muted-foreground">({riders.length})</span>
            </h2>
            <ul className="divide-y divide-[#f3ece1]">
              {riders.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--terracotta)]/12 text-sm font-bold text-[var(--terracotta)]" aria-hidden="true">
                      {String(r.rider_name || "?").trim().charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--chocolate)]">
                        {r.rider_name} <span className="tnum ml-1 text-xs font-normal text-muted-foreground">{r.rider_code}</span>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{r.code} · {r.package_name}</p>
                    </div>
                  </div>
                  <StatusPill status={r.status} />
                </li>
              ))}
            </ul>
          </section>

          <p className="flex items-start justify-center gap-2 rounded-2xl border border-dashed border-[#e2d5c2] bg-[#fbf6ee] px-4 py-3 text-center text-sm text-muted-foreground">
            <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--terracotta)]" aria-hidden="true" />
            <span>{c.confirmed_help_text}</span>
          </p>

          <div className="flex flex-wrap justify-center gap-3">
            {preview ? (
              <>
                <Button type="button" size="lg">{c.confirmed_primary_cta}</Button>
                <Button type="button" size="lg" variant="outline">{c.confirmed_secondary_cta}</Button>
              </>
            ) : (
              <>
                <Button asChild size="lg"><Link to="/profile">{c.confirmed_primary_cta}</Link></Button>
                <Button asChild size="lg" variant="outline"><Link to={`/bookings/${booking.id}`}>{c.confirmed_secondary_cta}</Link></Button>
              </>
            )}
          </div>
        </div>

        <footer className="border-t border-[#efe4d4] bg-[#fbf6ee] px-5 py-4 text-center text-xs tracking-wide text-muted-foreground">
          {c.confirmed_footer}
        </footer>

        <div className="grid h-1.5 grid-cols-4" aria-hidden="true">
          {STRIPE_COLOURS.map((colour) => <span key={colour} style={{ background: colour }} />)}
        </div>
      </article>
    </div>
  );
}
