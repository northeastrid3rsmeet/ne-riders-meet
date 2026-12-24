import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, IdCard, MapPin, QrCode, ShieldCheck, Users, Wallet } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { api, fmtDate, inr, publicFile } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { QuickActions, ZoneCard } from "@/components/RiderTools";
import { HomeVideo } from "@/components/HomeVideo";
import { LiveSlots } from "@/components/LiveSlots";

const STEPS = [
  { icon: IdCard, title: "Create your permanent profile", text: "One NERM Rider ID for life – your details, bikes, club and emergency contacts." },
  { icon: Users, title: "Register every year", text: "Book for yourself, with friends, or as a club block in a few taps." },
  { icon: ShieldCheck, title: "Club verification", text: "Your club moderator or state SPOC vouches for you." },
  { icon: Wallet, title: "Pay by UPI / bank", text: "Submit your UTR and screenshot – the team verifies it." },
  { icon: QrCode, title: "Get your QR pass", text: "Show it at the gate. One scan, one entry." },
];

function EventCard({ ev }) {
  const { user } = useAuth();
  return (
    <div className="tribal-frame rise rise-2 overflow-hidden rounded-xl border bg-card shadow-sm" data-testid="event-card">
      <div className="p-6 pt-8">
        <div className="flex items-center gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ev.status === "open" ? "bg-[#edf7ed] text-[#1e4620]" : "bg-secondary text-muted-foreground"}`} data-testid="event-status">
            {ev.status === "open" ? "Registration open" : "Registration closed"}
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
        <div className="mt-5 divide-y rounded-lg border">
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
        <Button asChild className="mt-5 w-full" size="lg" disabled={ev.status !== "open"} data-testid="event-register-btn">
          <Link to={user ? "/register" : "/signup"}>{user ? "Register now" : "Create profile & register"}<ArrowRight className="ml-2 h-4 w-4" /></Link>
        </Button>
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
  return (
    <div>
      {s.announcement && <div className="bg-[var(--mustard)] px-4 py-2 text-center text-sm font-medium text-[var(--chocolate)]" data-testid="announcement">{s.announcement}</div>}
      {ev && (
        <section className="bg-[var(--chocolate)] px-4 pb-8 pt-6 text-center" data-testid="app-event-card">
          <div className="mx-auto flex h-40 max-w-md items-center justify-center rounded-2xl bg-white p-4 shadow-lg">
            <img src={ev.host_logo_path ? publicFile(ev.host_logo_path) : s.logo_url} alt={ev.title} className="max-h-full w-auto object-contain" data-testid="app-event-logo" />
          </div>
          <p className="mt-5 text-sm font-bold uppercase tracking-[0.25em] text-[var(--mustard)]">{ev.status === "open" ? "Registrations are open" : "Registrations opening soon"}</p>
          <div className="mx-auto mt-4 flex max-w-xs flex-col gap-3">
            <Button asChild size="lg" className="bg-[var(--mustard)] text-base font-bold text-[var(--chocolate)] hover:bg-[#f0b93a]" data-testid="app-register-now"><Link to="/register">Register Now</Link></Button>
            <Button asChild size="lg" variant="outline" className="border-[var(--mustard)] bg-transparent text-[var(--mustard)] hover:bg-white/10 hover:text-[var(--mustard)]" data-testid="app-reg-details"><Link to="/help">Registration details</Link></Button>
          </div>
          <p className="mt-4 text-xs uppercase tracking-[0.2em] text-[#f4e7d3]/70">{ev.title}{ev.host_club ? ` · Hosted by ${ev.host_club}` : ""}</p>
        </section>
      )}
      {ev && <div className="px-4 pt-6"><LiveSlots eventId={ev.id} /></div>}
      <section className="relative overflow-hidden">
        <img src={hero} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-[#2b1a0e]/75" />
        <div className="relative mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.2fr_1fr] lg:py-24">
          <div className="text-[#f8eddc]">
            <div className="rise inline-flex rounded-2xl bg-white p-3 shadow-lg"><img src={s.logo_url} alt="NERM" className="h-24 w-auto sm:h-28" /></div>
            <h1 className="font-display rise rise-1 mt-8 text-4xl font-bold leading-tight sm:text-5xl lg:text-6xl" data-testid="hero-title">{s.hero_title}</h1>
            <p className="rise rise-2 mt-5 max-w-xl text-base text-[#f8eddc]/85 md:text-lg">{s.hero_subtitle}</p>
            <div className="rise rise-3 mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg" className="bg-[var(--mustard)] text-[var(--chocolate)] hover:bg-[#f0b93a]" data-testid="hero-cta-register">
                <Link to="/register">Register for {ev?.edition_year ? `NERM ${ev.edition_year}` : "NERM"}</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="border-[#f8eddc]/50 bg-transparent text-[#f8eddc] hover:bg-white/10 hover:text-white" data-testid="hero-cta-help">
                <Link to="/help">How it works</Link>
              </Button>
            </div>
            {(ev?.host_logo_path || ev?.host_club) && (
              <div className="rise rise-3 mt-6 flex items-center gap-3" data-testid="hero-host">
                {ev.host_logo_path && <img src={publicFile(ev.host_logo_path)} alt={ev.host_club || "Host club"} className="h-16 w-16 rounded-full border-2 border-[var(--mustard)] bg-white object-contain p-1" data-testid="hero-host-logo" />}
                <div><p className="text-xs uppercase tracking-[0.2em] text-[var(--mustard)]">Hosted by</p><p className="font-semibold">{ev.host_club || "Host club"}</p></div>
              </div>
            )}
          </div>
          {ev && <EventCard ev={ev} />}
        </div>
        <div className="tribal-band relative" />
      </section>
      <HomeVideo s={s} />

      {stats.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-14 sm:px-6">
          <div className="grid grid-cols-2 divide-x divide-y rounded-xl border bg-card sm:grid-cols-4 sm:divide-y-0" data-testid="home-stats">
            {stats.map(([v, l]) => <div key={l} className="px-5 py-6"><p className="font-display tnum text-3xl font-bold text-primary">{v}</p><p className="mt-1 text-sm text-muted-foreground">{l}</p></div>)}
          </div>
        </section>
      )}

      <section className="mx-auto grid max-w-7xl gap-4 px-4 pt-10 sm:px-6 md:grid-cols-2">
        <ZoneCard />
        {user ? <QuickActions /> : (
          <div className="flex flex-col justify-center rounded-xl border bg-card p-5" data-testid="home-join-card">
            <p className="font-display text-xl font-bold text-[var(--chocolate)]">Ride with your club</p>
            <p className="mt-1 text-sm text-muted-foreground">Sign in to join club rides, see who's online and send an SOS if you're in trouble on the road.</p>
            <Button asChild className="mt-4 w-fit" data-testid="home-join-signup"><Link to="/signup">Create your rider profile</Link></Button>
          </div>
        )}
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <h2 className="font-display text-2xl font-bold text-[var(--chocolate)] sm:text-3xl">From profile to gate in five steps</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {STEPS.map((st, i) => (
            <div key={st.title} className="rounded-lg border bg-card p-5 transition-colors hover:border-primary/40" data-testid={`step-${i}`}>
              <div className="flex h-10 w-10 items-center justify-center rounded-md bg-accent"><st.icon className="h-5 w-5 text-primary" /></div>
              <p className="mt-4 font-semibold">{st.title}</p>
              <p className="mt-1 text-sm text-muted-foreground">{st.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-[var(--chocolate)] text-[#f4e7d3]">
        <div className="tribal-zigzag" />
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-16 sm:px-6 md:grid-cols-2">
          <img src={ev?.banner_path ? publicFile(ev.banner_path) : "/hero2.jpg"} alt="" className="h-80 w-full rounded-lg object-cover" />
          <div>
            <h2 className="font-display text-2xl font-bold text-[var(--mustard)] sm:text-3xl">{s.about_title || "About NERM"}</h2>
            <p className="mt-4 whitespace-pre-line leading-relaxed opacity-90" data-testid="about-text">{s.about_text}</p>
            {ev?.description && <p className="mt-4 whitespace-pre-line text-sm opacity-80">{ev.description}</p>}
          </div>
        </div>
      </section>

      {editions.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6" data-testid="home-editions">
          <h2 className="font-display text-2xl font-bold text-[var(--chocolate)] sm:text-3xl">{s.timeline_title || "Edition by edition, the story grew"}</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[...editions].sort((a, b) => a.year - b.year).map((e, i) => (
              <div key={e.id} className="tribal-frame flex flex-col rounded-lg border bg-card p-5 pt-7" data-testid={`edition-${e.year}`}>
                <div className="flex items-start justify-between gap-3">
                  <div><p className="font-display tnum text-2xl font-bold text-primary">{e.year}</p><p className="text-xs text-muted-foreground">Edition {e.edition || i + 1}</p></div>
                  {e.host_logo_path ? <img src={publicFile(e.host_logo_path)} alt={e.host_club} className="h-14 w-14 rounded-full border bg-white object-contain p-1" data-testid={`edition-logo-${e.year}`} />
                    : <div className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-dashed text-[10px] text-muted-foreground" data-testid={`edition-logo-${e.year}`}>Club logo</div>}
                </div>
                <p className="mt-2 font-semibold">{e.venue}</p>
                <p className="text-sm text-muted-foreground">Hosted by {e.host_club || "—"}</p>
                {e.notes && <p className="mt-2 text-sm">{e.notes}</p>}
                <p className={`mt-3 border-t pt-3 text-sm ${e.story ? "" : "italic text-muted-foreground"}`} data-testid={`edition-story-${e.year}`}>{e.story || "[Story of this edition coming soon]"}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {faqs.length > 0 && (
        <section className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
          <h2 className="font-display text-2xl font-bold text-[var(--chocolate)] sm:text-3xl">Common questions</h2>
          <Accordion type="single" collapsible className="mt-6 rounded-lg border bg-card px-4">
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
        </section>
      )}
    </div>
  );
}
