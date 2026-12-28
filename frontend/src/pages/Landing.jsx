import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, IdCard, MapPin, QrCode, ShieldCheck, Ticket, Users, Wallet } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { api, fmtDate, inr, publicFile } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { QuickActions, ZoneCard } from "@/components/RiderTools";
import { HomeVideo } from "@/components/HomeVideo";
import { LiveSlots } from "@/components/LiveSlots";

const STEP_ICONS = [IdCard, Users, ShieldCheck, Wallet, QrCode];
const DEFAULT_STEPS = [
  ["Create your permanent profile", "One NERM Rider ID for life – your details, bikes, club and emergency contacts."],
  ["Register every year", "Book for yourself, with friends, or as a club block in a few taps."],
  ["Club verification", "Your club moderator or state SPOC vouches for you."],
  ["Pay by UPI / bank", "Submit your UTR and screenshot – the team verifies it."],
  ["Get your QR pass", "Show it at the gate. One scan, one entry."],
];

function stepsFrom(s) {
  const lines = (s.steps_text || "").split("\n").map((l) => l.trim()).filter(Boolean)
    .map((l) => { const [title, ...rest] = l.split("|"); return [title.trim(), rest.join("|").trim() || DEFAULT_STEPS.find(([t]) => t === title.trim())?.[1] || ""]; });
  return lines.length ? lines : DEFAULT_STEPS;
}

const DEFAULT_BRANDS = [
  { name: "North East Riders Meet", role: "Event identity", description: "The annual gathering of riders and clubs from across the North East.", logo: "" },
  { name: "NEAR", role: "Wider alliance vision", description: "The alliance of riding clubs across the North Eastern states.", logo: "" },
  { name: "Host Club", role: "Rooted in rider culture", description: "The host club that brings the meet to life every year.", logo: "" },
];

function brandsFrom(s) {
  try {
    const parsed = typeof s.identity_brands === "string" ? JSON.parse(s.identity_brands || "[]") : s.identity_brands;
    if (Array.isArray(parsed)) return parsed.filter((b) => b && b.name);
  } catch (e) { /* fall back to defaults */ }
  return s.identity_brands === "" ? [] : DEFAULT_BRANDS;
}

const PAGES = { register: "/register", signup: "/signup", help: "/help" };
const CONTAINER = "mx-auto w-full px-4 sm:px-6 lg:px-10 xl:px-16";

function SectionHead({ eyebrow, title, text, dark = false, center = false }) {
  return (
    <div className={`${center ? "mx-auto max-w-3xl text-center" : "max-w-3xl"}`}>
      {eyebrow && (
        <span className={`inline-flex rounded-full border px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.28em] ${dark ? "border-[var(--mustard)]/35 bg-[var(--mustard)]/10 text-[var(--mustard)]" : "border-primary/20 bg-primary/[0.06] text-primary"}`}>
          {eyebrow}
        </span>
      )}
      {title && (
        <h2 className={`font-display mt-4 text-3xl font-bold leading-tight sm:text-4xl ${dark ? "text-white" : "text-[var(--chocolate)]"}`}>
          {title}
        </h2>
      )}
      {text && (
        <p className={`mt-4 whitespace-pre-line text-base leading-relaxed ${dark ? "text-white/70" : "text-muted-foreground"}`}>{text}</p>
      )}
    </div>
  );
}

function EventCard({ ev, s = {} }) {
  const { user } = useAuth();
  const openLabel = (s.event_badge_open || "").trim() || "Registration open";
  const closedLabel = (s.event_badge_closed || "").trim() || "Registration closed";
  const ctaMember = (s.event_cta_member || "").trim() || "Register now";
  const ctaGuest = (s.event_cta_guest || "").trim() || "Create profile & register";
  return (
    <div className="tribal-frame flex h-full flex-col overflow-hidden rounded-2xl border bg-card shadow-sm" data-testid="event-card">
      <div className="flex flex-1 flex-col p-6 pt-8">
        <div className="flex items-center gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ev.status === "open" ? "bg-[#edf7ed] text-[#1e4620]" : "bg-secondary text-muted-foreground"}`} data-testid="event-status">
            {ev.status === "open" ? openLabel : closedLabel}
          </span>
          <span className="text-xs text-muted-foreground">{ev.code}</span>
        </div>
        <h3 className="font-display mt-3 text-2xl font-bold text-[var(--chocolate)]" data-testid="event-title">{ev.title}</h3>
        {ev.tagline && <p className="text-sm italic text-muted-foreground">{ev.tagline}</p>}
        <div className="mt-4 space-y-2 text-sm">
          <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-primary" />{ev.venue || "Venue to be announced"}</p>
          <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-primary" />
            {ev.start_date ? `${fmtDate(ev.start_date)} – ${fmtDate(ev.end_date)}` : "Dates to be announced"}</p>
        </div>
        <div className="mt-5 divide-y rounded-xl border">
          {ev.packages.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3" data-testid={`package-${p.id}`}>
              <div className="min-w-0">
                <p className="text-sm font-medium">{p.name}</p>
                {p.left !== null && <p className="text-xs text-muted-foreground">{p.left} slots left</p>}
              </div>
              <p className="tnum font-semibold text-primary">{inr(p.price)}</p>
            </div>
          ))}
        </div>
        {s.register_buttons_open !== false && (
          <div className="mt-auto pt-5">
            <Button asChild className="w-full" size="lg" disabled={ev.status !== "open"} data-testid="event-register-btn">
              <Link to={user ? PAGES.register : PAGES.signup}>{user ? ctaMember : ctaGuest}<ArrowRight className="ml-2 h-4 w-4" /></Link>
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Landing() {
  const { site, user } = useAuth();
  const s = site.settings || {};
  const ev = site.event;
  const [faqs, setFaqs] = useState([]);
  const [editions, setEditions] = useState([]);
  useEffect(() => { api.get("/help").then((r) => setFaqs(r.data.filter((a) => a.is_faq))); api.get("/editions").then((r) => setEditions(r.data)); }, []);
  const stats = (s.stats_text || "").split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((x) => x[0]);
  const hero = s.hero_image_url || "/hero.jpg";
  const heroLogo = s.hero_logo_url || (ev?.host_logo_path ? publicFile(ev.host_logo_path) : s.logo_url);
  const heroEyebrow = (s.hero_eyebrow || "").trim() || (ev?.status === "open" ? "Registrations are open" : "Registrations opening soon");
  const heroCtaPrimary = user
    ? ((s.hero_cta_primary_member || "").trim() || "Register for NERM {year}").replace("{year}", ev?.edition_year || "").replace(/\s{2,}/g, " ").trim()
    : ((s.hero_cta_primary_guest || "").trim() || "Register Now");
  const heroCtaSecondary = (s.hero_cta_secondary || "").trim() || "Registration details";
  const heroEventLine = (s.hero_event_line || "").trim() || `${ev?.title || ""}${ev?.host_club ? ` · Hosted by ${ev.host_club}` : ""}`;
  const brands = brandsFrom(s);
  const identityTitle = s.identity_title ?? "The brands behind the movement";
  const identityWords = identityTitle.trim().split(/\s+/).filter(Boolean);
  const identityHead = identityWords.length > 2 ? identityWords.slice(0, -2).join(" ") : identityTitle;
  const identityTail = identityWords.length > 2 ? identityWords.slice(-2).join(" ") : "";
  const showIdentity = Boolean(identityTitle || brands.length || s.identity_text);

  return (
    <div className="overflow-x-hidden">
      {s.announcement && <div className="bg-[var(--mustard)] px-4 py-2 text-center text-sm font-medium text-[var(--chocolate)]" data-testid="announcement">{s.announcement}</div>}

      <section className="relative overflow-hidden bg-[#2b1a0e]" data-testid="app-event-card">
        <img src={hero} alt="" className="absolute inset-0 h-full w-full object-cover opacity-25" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#2b1a0e]/80 via-[#2b1a0e]/90 to-[#2b1a0e]" />
        <div className={`relative ${CONTAINER} py-12 lg:py-16`}>
          {ev && (
            <div className="mx-auto mb-10 flex max-w-3xl flex-col items-center text-center">
              <div className="flex h-28 w-full max-w-xs items-center justify-center rounded-2xl bg-white p-3 shadow-lg">
                <img src={heroLogo} alt={ev.title} className="max-h-full w-auto object-contain" data-testid="app-event-logo" />
              </div>
              <p className="mt-5 text-xs font-bold uppercase tracking-[0.28em] text-[var(--mustard)] sm:text-sm" data-testid="hero-eyebrow">{heroEyebrow}</p>
              <h1 className="font-display mt-3 text-3xl font-bold leading-tight text-white sm:text-4xl lg:text-5xl" data-testid="hero-title">{s.hero_title}</h1>
              <p className="mt-4 max-w-2xl text-base text-[#f8eddc]/85 md:text-lg" data-testid="hero-subtitle">{s.hero_subtitle}</p>
              <div className="mt-7 flex w-full max-w-md flex-col justify-center gap-3 sm:flex-row">
                {s.register_buttons_open !== false && (
                  <Button asChild size="lg" className="flex-1 bg-[var(--terracotta)] text-base font-bold text-white shadow-lg shadow-black/30 hover:bg-[#9d4526]" data-testid="app-register-now">
                    <Link to={user ? PAGES.register : PAGES.signup}><Ticket className="mr-2 h-5 w-5" aria-hidden="true" />{heroCtaPrimary}</Link>
                  </Button>
                )}
                <Button asChild size="lg" className="flex-1 bg-[var(--terracotta)] text-base font-bold text-white shadow-lg shadow-black/30 hover:bg-[#9d4526]" data-testid="app-reg-details"><Link to={PAGES.help}><ArrowRight className="mr-2 h-5 w-5" aria-hidden="true" />{heroCtaSecondary}</Link></Button>
              </div>
              {heroEventLine && <p className="mt-5 text-xs uppercase tracking-[0.2em] text-[#f4e7d3]/70" data-testid="hero-event-line">{heroEventLine}</p>}
            </div>
          )}
          {ev && (
            <div className="grid items-stretch gap-6 lg:grid-cols-2">
              <EventCard ev={ev} s={s} />
              <div className="flex flex-col justify-center [&>div]:rounded-2xl"><LiveSlots eventId={ev.id} /></div>
            </div>
          )}
        </div>
        <div className="tribal-band relative" />
      </section>

      <HomeVideo s={s} />

      <section className="border-b border-white/10 bg-[#2b1a0e] py-16 text-[#f4e7d3] lg:py-20" data-testid="home-stats-section">
          <div className="tribal-zigzag -mt-16 mb-12 lg:-mt-20 lg:mb-16" />
          <div className={CONTAINER}>
            {stats.length > 0 && (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4" data-testid="home-stats">
                {stats.map(([v, l]) => (
                  <div key={l} className="rounded-2xl border bg-card px-5 py-6 text-center">
                    <p className="font-display tnum text-3xl font-bold text-primary">{v}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{l}</p>
                  </div>
                ))}
              </div>
            )}
            <div className={`grid items-stretch gap-4 md:grid-cols-2 ${stats.length > 0 ? "mt-6" : ""}`}>
              <div className="text-foreground [&>div]:h-full [&>div]:rounded-2xl"><ZoneCard /></div>
              {user ? <QuickActions /> : (
                <div className="flex h-full flex-col justify-center rounded-2xl border bg-card p-6" data-testid="home-join-card">
                  <p className="font-display text-xl font-bold text-[var(--chocolate)]">{s.join_card_title || "Ride with your club"}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{s.join_card_text || "Sign in to join club rides, see who's online and send an SOS if you're in trouble on the road."}</p>
                  <Button asChild className="mt-4 w-fit" data-testid="home-join-signup"><Link to={PAGES.signup}>Create your rider profile</Link></Button>
                </div>
              )}
            </div>
          </div>
      </section>

      <section className="bg-[#2b1a0e] py-16 text-[#f4e7d3] lg:py-20">
        <div className={CONTAINER}>
          <SectionHead dark eyebrow="How it works" title={s.steps_title || "From profile to gate in five steps"} center />
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {stepsFrom(s).map(([title, text], i) => {
              const Icon = STEP_ICONS[i % STEP_ICONS.length];
              return (
                <div key={title} className="flex h-full flex-col rounded-2xl border bg-card p-5 transition-colors hover:border-primary/40" data-testid={`step-${i}`}>
                  <div className="flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent"><Icon className="h-5 w-5 text-primary" /></div>
                    <span className="font-display tnum text-sm font-bold text-muted-foreground">0{i + 1}</span>
                  </div>
                  <p className="mt-4 font-semibold text-[var(--chocolate)]">{title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{text}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-[#2b1a0e] text-[#f4e7d3]">
        <div className="tribal-zigzag" />
        <div className={`${CONTAINER} grid items-center gap-10 py-16 lg:grid-cols-2 lg:py-20`}>
          <img src={s.about_image_path ? (/^(https?:|\/)/.test(s.about_image_path) ? s.about_image_path : publicFile(s.about_image_path)) : (ev?.banner_path ? publicFile(ev.banner_path) : "/hero2.jpg")} alt="" className="aspect-[4/3] h-full w-full rounded-2xl object-cover shadow-xl" data-testid="about-image" />
          <div>
            <SectionHead dark eyebrow="About" title={s.about_title || "About NERM"} />
            <p className="mt-5 whitespace-pre-line text-base leading-relaxed text-[#f4e7d3]/85" data-testid="about-text">{s.about_text}</p>
            {ev?.description && <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-[#f4e7d3]/70">{ev.description}</p>}
          </div>
        </div>
      </section>

      {showIdentity && (
        <section className="bg-[#2b1a0e] text-[#f4e7d3]" data-testid="home-identity">
          <div className="tribal-zigzag" />
          <div className={`${CONTAINER} py-16 lg:py-20`}>
            <div className="mx-auto max-w-3xl text-center">
              {s.identity_badge && (
                <span className="inline-flex rounded-full border border-[var(--mustard)]/35 bg-[var(--mustard)]/10 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.28em] text-[var(--mustard)]" data-testid="identity-badge">
                  {s.identity_badge}
                </span>
              )}
              {identityTitle && (
                <h2 className="font-display mt-4 text-3xl font-bold uppercase leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl" data-testid="identity-title">
                  <span>{identityHead}</span>{identityTail && <> <span className="text-[var(--mustard)]">{identityTail}</span></>}
                </h2>
              )}
              {s.identity_text && <p className="mx-auto mt-4 max-w-2xl whitespace-pre-line text-base leading-relaxed text-[#f4e7d3]/85" data-testid="identity-text">{s.identity_text}</p>}
            </div>
            {brands.length > 0 && (
              <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3" data-testid="identity-brands">
                {brands.map((b, i) => {
                  const logo = b.logo || (i === 0 ? s.logo_url : "") || (b.name.toLowerCase().includes("host") && ev?.host_logo_path ? publicFile(ev.host_logo_path) : "");
                  return (
                    <article key={`${b.name}-${i}`} className="flex h-full flex-col rounded-2xl border border-white/10 bg-white/[0.05] p-4" data-testid={`identity-brand-${i}`}>
                      <div className="flex aspect-[4/3] items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] p-6">
                        {logo ? <img src={logo} alt={b.name} className="h-24 w-24 object-contain sm:h-28 sm:w-28" /> : <span className="font-display text-lg font-bold uppercase tracking-widest text-[#f4e7d3]/40">{b.name}</span>}
                      </div>
                      <div className="flex flex-1 flex-col px-1 pb-1 pt-5">
                        {b.role && <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-[var(--mustard)]">{b.role}</p>}
                        <h3 className="font-display mt-2 text-xl font-bold uppercase leading-tight tracking-tight text-white sm:text-2xl">{b.name}</h3>
                        {b.description && <p className="mt-2 text-sm leading-relaxed text-[#f4e7d3]/75">{b.description}</p>}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {editions.length > 0 && (
        <section className="bg-[#2b1a0e] text-[#f4e7d3]" data-testid="home-editions">
          <div className="tribal-zigzag" />
          <div className={CONTAINER}>
            <SectionHead dark eyebrow="Editions" title={s.timeline_title || "Edition by edition, the story grew"} center />
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[...editions].sort((a, b) => a.year - b.year).map((e, i) => (
                <div key={e.id} className="tribal-frame flex h-full flex-col rounded-2xl border border-white/10 bg-white/[0.05] p-5 pt-7" data-testid={`edition-${e.year}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div><p className="font-display tnum text-2xl font-bold text-[var(--mustard)]">{e.year}</p><p className="text-xs text-[#f4e7d3]/60">Edition {e.edition || i + 1}</p></div>
                    {e.host_logo_path ? <img src={publicFile(e.host_logo_path)} alt={e.host_club} className="h-14 w-14 rounded-full border border-white/20 bg-white object-contain p-1" data-testid={`edition-logo-${e.year}`} />
                      : <div className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-dashed border-white/25 text-[10px] text-[#f4e7d3]/50" data-testid={`edition-logo-${e.year}`}>Club logo</div>}
                  </div>
                  <p className="mt-2 font-semibold text-white">{e.venue}</p>
                  <p className="text-sm text-[#f4e7d3]/70">Hosted by {e.host_club || "—"}</p>
                  {e.notes && <p className="mt-2 text-sm text-[#f4e7d3]/85">{e.notes}</p>}
                  <p className={`mt-3 border-t border-white/10 pt-3 text-sm ${e.story ? "text-[#f4e7d3]/85" : "italic text-[#f4e7d3]/55"}`} data-testid={`edition-story-${e.year}`}>{e.story || "[Story of this edition coming soon]"}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {faqs.length > 0 && (
        <section className="border-t border-white/10 bg-[#2b1a0e] py-16 text-[#f4e7d3] lg:py-20">
          <div className={CONTAINER}>
            <SectionHead dark eyebrow="FAQ" title={s.faq_title || "Common questions"} text="Quick answers before you register. Open any question to read the full guide." center />
            <Accordion type="single" collapsible className="mx-auto mt-8 max-w-3xl rounded-2xl border bg-card px-4 text-foreground">
              {faqs.map((f) => (
                <AccordionItem key={f.id} value={f.id}>
                  <AccordionTrigger data-testid={`faq-${f.slug}`}>{f.title}</AccordionTrigger>
                  <AccordionContent>
                    <p className="text-muted-foreground">{f.summary}</p>
                    <Link to={`/help/${f.slug}`} className="mt-2 inline-block text-sm font-medium text-primary hover:underline">Read the full guide</Link>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </section>
      )}
    </div>
  );
}
