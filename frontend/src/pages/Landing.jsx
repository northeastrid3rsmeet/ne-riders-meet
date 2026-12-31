import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flag,
  IdCard,
  MapPin,
  Pause,
  Play,
  QrCode,
  Quote,
  ShieldCheck,
  Ticket,
  Users,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { api, fmtDate, inr, publicFile } from "@/lib/api";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { HomeVideo } from "@/components/HomeVideo";
import { HeroRoad } from "@/components/EnfieldRider";
import { LiveSlots } from "@/components/LiveSlots";
import { QuickActions, ZoneCard } from "@/components/RiderTools";
import "./landing-editorial.css";

const PAGES = { register: "/register", signup: "/signup", help: "/help", gallery: "/gallery" };
const STEP_ICONS = [IdCard, Users, ShieldCheck, Wallet, QrCode];
const DEFAULT_STEPS = [
  ["Create your permanent profile", "One NERM Rider ID for life – your details, bikes, club and emergency contacts."],
  ["Register every year", "Book for yourself, with friends, or as a club block in a few taps."],
  ["Club verification", "Your club moderator or state SPOC vouches for you."],
  ["Pay by UPI / bank", "Submit your UTR and screenshot – the team verifies it."],
  ["Get your QR pass", "Show it at the gate. One scan, one entry."],
];

const DEFAULT_ABOUT =
  "Edition by edition the pack has grown. Bring your club, your bike and your patience for mountain weather — registration, club approval and your digital rider ID all live in one place.";

function stepsFrom(s) {
  const lines = (s.steps_text || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [title, ...rest] = l.split("|");
      return [title.trim(), rest.join("|").trim() || DEFAULT_STEPS.find(([t]) => t === title.trim())?.[1] || ""];
    });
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
  } catch (e) {
    /* fall back to defaults */
  }
  return s.identity_brands === "" ? [] : DEFAULT_BRANDS;
}

function splitTail(text = "", words = 2) {
  const parts = String(text).trim().split(/\s+/).filter(Boolean);
  if (parts.length <= words) return [String(text).trim(), ""];
  return [parts.slice(0, -words).join(" "), parts.slice(-words).join(" ")];
}

function headlineLines(text = "") {
  const clean = String(text).replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length > 1) return sentences;
  const words = clean.split(" ");
  if (words.length > 3) return [words.slice(0, -2).join(" "), words.slice(-2).join(" ")];
  return [clean];
}

function ordinal(n) {
  const value = Number(n);
  if (!Number.isFinite(value) || value <= 0) return "";
  const mod100 = value % 100;
  const suffix = ["th", "st", "nd", "rd"][(mod100 - 20) % 10] || ["th", "st", "nd", "rd"][mod100] || "th";
  return `${value}${suffix}`;
}

function initials(name = "") {
  return String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function minPackagePrice(packages) {
  const prices = (Array.isArray(packages) ? packages : [])
    .map((p) => Number(p?.price))
    .filter((n) => Number.isFinite(n) && n > 0);
  return prices.length ? Math.min(...prices) : null;
}

function eventDateLine(ev) {
  if (!ev) return "";
  const start = ev.start_date ? new Date(ev.start_date) : null;
  const end = ev.end_date ? new Date(ev.end_date) : null;
  const hasStart = start && !Number.isNaN(start.getTime());
  const hasEnd = end && !Number.isNaN(end.getTime());
  if (hasStart && hasEnd && end > start) return `${fmtDate(ev.start_date)} – ${fmtDate(ev.end_date)}`;
  if (hasStart) return fmtDate(ev.start_date);
  if (hasEnd) return fmtDate(ev.end_date);
  return "";
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    onChange();
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", onChange);
      else mq.removeListener(onChange);
    };
  }, []);
  return reduced;
}

function MotoMark() {
  return (
    <svg className="h-ribbon__moto" width="46" height="26" viewBox="0 0 58 32" fill="none" aria-hidden="true">
      <circle cx="13" cy="22" r="7.5" stroke="currentColor" strokeWidth="2" />
      <circle cx="46" cy="22" r="7.5" stroke="currentColor" strokeWidth="2" />
      <path d="M20 22h9l5-9h8l4 9h-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M29 13h14l3 5" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M40 13l4-5h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M33 8h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function SectionIntro({ eyebrow, title, text, center = false, words = 2, children }) {
  const [head, tail] = splitTail(title, words);
  return (
    <header className={`h-section-intro${center ? " h-section-intro--center" : ""}`}>
      {eyebrow ? <p className="h-eyebrow">{eyebrow}</p> : null}
      {title ? (
        <h2 className="h-display h-h2">
          {head}
          {tail ? (
            <>
              {" "}
              <em>{tail}</em>
            </>
          ) : null}
        </h2>
      ) : null}
      {text ? <p className="h-body">{text}</p> : null}
      {children}
    </header>
  );
}

function HeroShowroom({ views, editionLabel, logoUrl, logoAlt }) {
  const [scene, setScene] = useState({ active: 0, prev: null });
  const [auto, setAuto] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [inView, setInView] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);
  const rootRef = useRef(null);
  const windowRef = useRef(null);
  const dragRef = useRef(null);
  const tabRefs = useRef([]);
  const reduced = usePrefersReducedMotion();
  const total = views.length;
  const active = views[scene.active] || views[0];
  const engaged = hovered || focused;

  useEffect(() => {
    if (reduced) setAuto(false);
  }, [reduced]);

  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      (entries) => setInView(Boolean(entries[0]?.isIntersecting)),
      { threshold: 0.2 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onVisibility = () => setPageVisible(!document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (!auto || engaged || !inView || !pageVisible || reduced || total < 2) return undefined;
    const timer = window.setInterval(() => {
      setScene((current) => ({ active: (current.active + 1) % total, prev: current.active }));
    }, 5600);
    return () => window.clearInterval(timer);
  }, [auto, engaged, inView, pageVisible, reduced, total]);

  const goTo = useCallback(
    (index, options = {}) => {
      if (!total) return;
      const next = ((index % total) + total) % total;
      setScene((current) => (current.active === next ? current : { active: next, prev: current.active }));
      if (options.manual) setAuto(false);
    },
    [total]
  );

  const focusTab = (index) => {
    const next = ((index % total) + total) % total;
    goTo(next, { manual: true });
    window.requestAnimationFrame(() => tabRefs.current[next]?.focus());
  };

  const onTabKeyDown = (event) => {
    const current = scene.active;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      focusTab(current + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusTab(current - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusTab(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusTab(total - 1);
    }
  };

  const onPointerDown = (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = { x: event.clientX, y: event.clientY };
  };

  const onPointerUp = (event) => {
    const start = dragRef.current;
    dragRef.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      goTo(scene.active + (dx < 0 ? 1 : -1), { manual: true });
    }
  };

  return (
    <div
      className="h-showroom"
      ref={rootRef}
      role="region"
      aria-roledescription="carousel"
      aria-label="NERM edition showroom"
      data-testid="hero-showroom"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <div className="h-showroom__panel" id="showroom-panel" role="tabpanel" aria-labelledby={`showroom-tab-${active.id}`}>
        <figure className="h-showroom__frame">
        <div
          className="h-showroom__window"
          ref={windowRef}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            dragRef.current = null;
          }}
        >
          {views.map((view, index) => {
            const isActive = index === scene.active;
            const isPrev = index === scene.prev && !isActive;
            return (
              <div
                key={view.id}
                className={`h-scene${isActive ? " h-scene--active" : ""}${isPrev ? " h-scene--prev" : ""}`}
                aria-hidden={!isActive}
              >
                <img
                  src={view.img}
                  alt={isActive ? view.alt : ""}
                  width={view.width}
                  height={view.height}
                  loading={index === 0 ? "eager" : "lazy"}
                  decoding="async"
                  draggable={false}
                  style={{ objectPosition: view.position }}
                />
              </div>
            );
          })}
          <div className="h-showroom__badges">
            <span className="h-showroom__badge" data-testid="showroom-edition-label">
              <Flag size={12} aria-hidden="true" />
              {editionLabel}
            </span>
            <span className="h-showroom__logo" data-testid="app-event-logo">
              <img src={logoUrl || "/nerm-logo.png"} alt={logoAlt} width={44} height={44} />
            </span>
          </div>
        </div>

        <figcaption className="h-showroom__caption">
          <span className="h-showroom__caption-index" aria-hidden="true">
            {String(scene.active + 1).padStart(2, "0")}
          </span>
          <div>
            <p className="h-showroom__caption-title">{active.caption}</p>
            <p className="h-showroom__caption-text">{active.text}</p>
          </div>
        </figcaption>
        </figure>
      </div>

      <div className="h-showroom__controls">
        <div className="h-showroom__tabs" role="tablist" aria-label="Edition showroom views" onKeyDown={onTabKeyDown}>
          {views.map((view, index) => (
            <button
              key={view.id}
              type="button"
              role="tab"
              id={`showroom-tab-${view.id}`}
              aria-selected={index === scene.active}
              aria-controls="showroom-panel"
              tabIndex={index === scene.active ? 0 : -1}
              className="h-tab"
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              onClick={() => goTo(index, { manual: true })}
            >
              {view.label}
              <sup aria-hidden="true">0{index + 1}</sup>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="h-tab-pause"
          onClick={() => setAuto((value) => !value)}
          aria-label={auto ? "Pause showroom rotation" : "Play showroom rotation"}
          aria-pressed={!auto}
          data-testid="showroom-pause"
        >
          {auto ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
          <span className="h-tab-pause__label">{auto ? "Pause" : "Play"}</span>
        </button>
      </div>

      <p className="h-showroom__hint">
        <ChevronLeft size={14} aria-hidden="true" />
        Drag the photo or tap a view
        <ChevronRight size={14} aria-hidden="true" />
      </p>
    </div>
  );
}

function EventTicket({ ev, s, loading }) {
  const { user } = useAuth();
  const openLabel = (s.event_badge_open || "").trim() || "Registration open";
  const closedLabel = (s.event_badge_closed || "").trim() || "Registration closed";
  const ctaMember = (s.event_cta_member || "").trim() || "Register now";
  const ctaGuest = (s.event_cta_guest || "").trim() || "Create profile & register";
  const buttonsOpen = s.register_buttons_open !== false;

  if (loading && !ev) {
    return (
      <div className="h-ticket" aria-busy="true" aria-label="Loading 2027 edition details">
        <div className="h-ticket__head">
          <div className="h-skeleton h-skeleton--pill" />
          <div className="h-skeleton h-skeleton--ticket-title" />
          <div className="h-skeleton h-skeleton--line" />
        </div>
        <div className="h-ticket__rows">
          <div className="h-ticket__row">
            <div className="h-skeleton h-skeleton--line" style={{ width: "55%" }} />
            <div className="h-skeleton h-skeleton--line" style={{ width: "18%" }} />
          </div>
          <div className="h-ticket__row">
            <div className="h-skeleton h-skeleton--line" style={{ width: "48%" }} />
            <div className="h-skeleton h-skeleton--line" style={{ width: "18%" }} />
          </div>
        </div>
        <div className="h-ticket__foot">
          <div className="h-skeleton h-skeleton--button" />
        </div>
      </div>
    );
  }

  if (!ev) {
    return (
      <div className="h-state" data-testid="event-card">
        <p className="h-state__title">
          The next edition is being <em>planned.</em>
        </p>
        <p className="h-state__text">
          Dates and packages for the next meet will appear here as soon as they are confirmed. Until then, the rider guide covers
          what to expect.
        </p>
        <div className="h-state__actions">
          <Link to={PAGES.help} className="h-btn h-btn--ghost h-btn--sm">
            Read the rider guide
          </Link>
        </div>
      </div>
    );
  }

  const open = ev.status === "open";
  const dateLine = eventDateLine(ev);
  const packages = Array.isArray(ev.packages) ? ev.packages : [];
  const registerPath = user ? PAGES.register : PAGES.signup;
  const ctaLabel = user ? ctaMember : ctaGuest;
  const ctaContent = (
    <>
      {ctaLabel}
      <ArrowUpRight size={17} aria-hidden="true" />
    </>
  );

  return (
    <article className="h-ticket" data-testid="event-card">
      <header className="h-ticket__head">
        <div className="h-ticket__status-row">
          <span className={`h-ticket__status${open ? "" : " h-ticket__status--closed"}`} data-testid="event-status">
            <span className="h-ticket__status-dot" aria-hidden="true" />
            {open ? openLabel : closedLabel}
          </span>
          <span className="h-ticket__code">NERM / {ev.edition_year || "2027"}</span>
        </div>
        <h3 className="h-ticket__title" data-testid="event-title">
          {ev.title}
        </h3>
        <ul className="h-ticket__meta">
          {dateLine ? (
            <li>
              <CalendarDays size={15} aria-hidden="true" />
              {dateLine}
            </li>
          ) : null}
          {ev.venue ? (
            <li>
              <MapPin size={15} aria-hidden="true" />
              {ev.venue}
            </li>
          ) : null}
          {ev.host_club ? (
            <li>
              <Users size={15} aria-hidden="true" />
              Hosted by {ev.host_club}
            </li>
          ) : null}
        </ul>
      </header>

      <div className="h-ticket__rows">
        {packages.length > 0 ? (
          packages.map((p) => (
            <div key={p.id} className="h-ticket__row" data-testid={`package-${p.id}`}>
              <span className="h-ticket__row-name">
                <strong>{p.name}</strong>
                <span>{p.left != null ? `${p.left} slots left` : "Limited slots"}</span>
              </span>
              <span className="h-ticket__price">{inr(p.price)}</span>
            </div>
          ))
        ) : (
          <div className="h-ticket__row">
            <span className="h-ticket__row-name">
              <strong>Rider packages</strong>
              <span>Package details will be published here soon.</span>
            </span>
          </div>
        )}
      </div>

      <footer className="h-ticket__foot">
        {buttonsOpen ? (
          open ? (
            <Link to={registerPath} className="h-btn h-btn--primary h-btn--block" data-testid="event-register-btn">
              {ctaContent}
            </Link>
          ) : (
            <span className="h-btn h-btn--primary h-btn--block h-btn--disabled" aria-disabled="true" data-testid="event-register-btn">
              {ctaContent}
            </span>
          )
        ) : (
          <p className="h-ticket__closed">
            Registrations are closed for now. <Link to={PAGES.help}>Read the guide</Link> for what happens next.
          </p>
        )}
        <p className="h-ticket__fine">Complete your rider profile and get club approval before you register.</p>
      </footer>
    </article>
  );
}

function RiderDesk({ ev, user, s }) {
  return (
    <aside className="h-desk" aria-label="Rider desk">
      {ev ? <LiveSlots eventId={ev.id} /> : null}
      <ZoneCard />
      {user ? (
        <QuickActions />
      ) : (
        <div className="h-desk__join" data-testid="home-join-card">
          <p className="h-desk__join-title">{s.join_card_title || "Ride with your club"}</p>
          <p className="h-desk__join-text">
            {s.join_card_text || "Sign in to join club rides, see who's online and send an SOS if you're in trouble on the road."}
          </p>
          <Link to={PAGES.signup} className="h-btn h-btn--ghost" data-testid="home-join-signup">
            Create your rider profile
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      )}
    </aside>
  );
}

function EditionsRail({ state, onRetry, title, year }) {
  const railRef = useRef(null);
  const reduced = usePrefersReducedMotion();
  const [edges, setEdges] = useState({ start: true, end: true });
  const items = [...state.items].sort((a, b) => Number(b.year) - Number(a.year));
  const hasItems = state.status === "ready" && items.length > 0;

  const updateEdges = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    setEdges({
      start: el.scrollLeft <= 4,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    updateEdges();
    const el = railRef.current;
    if (!el) return undefined;
    el.addEventListener("scroll", updateEdges, { passive: true });
    window.addEventListener("resize", updateEdges);
    return () => {
      el.removeEventListener("scroll", updateEdges);
      window.removeEventListener("resize", updateEdges);
    };
  }, [updateEdges, state.status, state.items.length]);

  const scrollByCard = (direction) => {
    const el = railRef.current;
    if (!el) return;
    const card = el.querySelector(".h-edition-card, .h-skeleton-card");
    const amount = card ? card.getBoundingClientRect().width + 20 : el.clientWidth * 0.8;
    el.scrollBy({ left: direction * amount, behavior: reduced ? "auto" : "smooth" });
  };

  return (
    <div className="h-container">
      <div className="h-editions__head">
        <SectionIntro
          eyebrow="The archive"
          title={title || "Edition by edition, the story grew"}
          text={
            hasItems
              ? `${items.length} editions on the record, from the first gathering to the latest mountain chapter. Scroll the spine to follow the road.`
              : "Every edition adds another chapter, another club and another reason to ride. Scroll the spine to follow the road."
          }
          words={3}
        />
        {hasItems ? (
          <div className="h-editions__tools">
            <button
              type="button"
              className="h-arrow-btn"
              onClick={() => scrollByCard(-1)}
              disabled={edges.start}
              aria-label="Previous editions"
              data-testid="editions-prev"
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="h-arrow-btn"
              onClick={() => scrollByCard(1)}
              disabled={edges.end}
              aria-label="Next editions"
              data-testid="editions-next"
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {state.status === "loading" ? (
        <div className="h-editions__rail" aria-busy="true" aria-label="Loading editions">
          <span className="h-sr-only">Loading editions…</span>
          {[0, 1, 2, 3].map((item) => (
            <div className="h-skeleton-card" key={item} aria-hidden="true">
              <div className="h-skeleton h-skeleton--year" />
              <div className="h-skeleton h-skeleton--avatar" />
              <div className="h-skeleton h-skeleton--line" />
              <div className="h-skeleton h-skeleton--line h-skeleton--line-short" />
            </div>
          ))}
        </div>
      ) : null}

      {state.status === "error" ? (
        <div className="h-state h-state--error" role="alert" data-testid="editions-error" style={{ marginTop: "1.75rem" }}>
          <p className="h-state__title">The archive didn&apos;t load.</p>
          <p className="h-state__text">The edition history could not be reached just now. Try again, or browse the photo gallery in the meantime.</p>
          <div className="h-state__actions">
            <button type="button" className="h-btn h-btn--dark h-btn--sm" onClick={onRetry} data-testid="editions-retry">
              Try again
              <ArrowRight size={15} aria-hidden="true" />
            </button>
            <Link to={PAGES.gallery} className="h-link">
              See photos from past editions
            </Link>
          </div>
        </div>
      ) : null}

      {state.status === "ready" && items.length === 0 ? (
        <div className="h-state" data-testid="editions-empty" style={{ marginTop: "1.75rem" }}>
          <p className="h-state__title">
            The archive is being <em>bound.</em>
          </p>
          <p className="h-state__text">
            Past editions will appear here as the chapters are written up. In the meantime, the {year} edition is open for
            registration.
          </p>
          <div className="h-state__actions">
            <Link to={PAGES.gallery} className="h-link">
              See photos from past editions
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link to={PAGES.register} className="h-btn h-btn--ghost h-btn--sm">
              Register for {year}
            </Link>
          </div>
        </div>
      ) : null}

      {hasItems ? (
        <div
          className="h-editions__rail"
          ref={railRef}
          tabIndex={0}
          role="region"
          aria-label="Editions timeline, scroll horizontally"
          data-testid="editions-rail"
        >
          {items.map((e, index) => {
            const logo = e.host_logo_path ? publicFile(e.host_logo_path) : "";
            const story = (e.story || "").trim();
            const notes = (e.notes || "").trim();
            return (
              <article
                key={e.id || e.year}
                className={`h-edition-card${index === 0 ? " h-edition-card--featured" : ""}`}
                data-testid={`edition-${e.year}`}
              >
                <div className="h-edition-card__top">
                  <p className="h-edition-card__year">{e.year}</p>
                  <span className="h-edition-card__tag">{index === 0 ? "Latest chapter" : `Edition ${e.edition || "—"}`}</span>
                </div>
                <div className="h-edition-card__meta">
                  {logo ? (
                    <span className="h-edition-card__logo">
                      <img
                        src={logo}
                        alt={`${e.host_club || e.venue} club logo`}
                        width={64}
                        height={64}
                        loading="lazy"
                        data-testid={`edition-logo-${e.year}`}
                      />
                    </span>
                  ) : (
                    <span className="h-edition-card__logo" data-testid={`edition-logo-${e.year}`}>
                      {initials(e.host_club || e.venue) || "NERM"}
                    </span>
                  )}
                  <div>
                    <p className="h-edition-card__club">{e.host_club || "Host club to be announced"}</p>
                    <p className="h-edition-card__venue">{e.venue || "Venue to be announced"}</p>
                  </div>
                </div>
                {notes ? <p className="h-edition-card__story">{notes}</p> : null}
                <p
                  className={`h-edition-card__story${story ? "" : " h-edition-card__story--empty"}`}
                  data-testid={`edition-story-${e.year}`}
                >
                  {story || "Story of this edition coming soon."}
                </p>
                <span className="h-edition-card__rule" aria-hidden="true" />
              </article>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function FaqSection({ state, onRetry, title, intro }) {
  const items = state.items;
  return (
    <div className="h-container">
      <div className="h-faq__grid">
        <div className="h-faq__intro">
          <p className="h-eyebrow">Field notes</p>
          <h2 className="h-display h-h2">{title || "Common questions"}</h2>
          <p className="h-body">{intro || "Quick answers before you register. Open any question to read the full guide."}</p>
          <Link to={PAGES.help} className="h-link">
            Visit the help centre
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>

        <div className="h-faq__list" data-testid="faq-list">
          {state.status === "loading" ? (
            <div aria-busy="true" aria-label="Loading frequently asked questions">
              <span className="h-sr-only">Loading frequently asked questions…</span>
              {[0, 1, 2, 3].map((row) => (
                <div className="h-skeleton-row" key={row} aria-hidden="true">
                  <div className="h-skeleton" />
                </div>
              ))}
            </div>
          ) : null}

          {state.status === "error" ? (
            <div className="h-state h-state--error" role="alert" data-testid="faq-error" style={{ marginTop: "1.25rem" }}>
              <p className="h-state__title">Questions didn&apos;t load.</p>
              <p className="h-state__text">We couldn&apos;t reach the help articles just now. Try again, or open the help centre directly.</p>
              <div className="h-state__actions">
                <button type="button" className="h-btn h-btn--dark h-btn--sm" onClick={onRetry} data-testid="faq-retry">
                  Try again
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
                <Link to={PAGES.help} className="h-link">
                  Open the help centre
                </Link>
              </div>
            </div>
          ) : null}

          {state.status === "ready" && items.length === 0 ? (
            <div className="h-state" data-testid="faq-empty" style={{ marginTop: "1.25rem" }}>
              <p className="h-state__title">
                No questions published <em>yet.</em>
              </p>
              <p className="h-state__text">The rider guide is the best place to start while the FAQ is being written up.</p>
              <div className="h-state__actions">
                <Link to={PAGES.help} className="h-link">
                  Read the rider guide
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </div>
            </div>
          ) : null}

          {state.status === "ready" && items.length > 0 ? (
            <Accordion type="single" collapsible>
              {items.map((f, index) => (
                <AccordionItem key={f.id || f.slug} value={f.id || f.slug} className="h-faq-item">
                  <AccordionTrigger className="h-faq-trigger" data-testid={`faq-${f.slug}`}>
                    <span className="h-faq__label">
                      <span className="h-faq__no" aria-hidden="true">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span>{f.title}</span>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="h-faq-content">
                    {f.summary ? <p>{f.summary}</p> : null}
                    <Link to={`${PAGES.help}/${f.slug}`}>
                      Read the full guide
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </Link>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function Landing() {
  const { site, user, siteLoaded } = useAuth();
  const s = site.settings || {};
  const ev = site.event;
  const [faqState, setFaqState] = useState({ status: "loading", items: [] });
  const [editionState, setEditionState] = useState({ status: "loading", items: [] });

  const loadFaqs = useCallback(() => {
    let alive = true;
    setFaqState((current) => ({ ...current, status: "loading" }));
    api
      .get("/help")
      .then((response) => {
        if (!alive) return;
        const list = Array.isArray(response.data) ? response.data.filter((item) => item && item.is_faq && item.slug) : [];
        setFaqState({ status: "ready", items: list });
      })
      .catch(() => {
        if (alive) setFaqState({ status: "error", items: [] });
      });
    return () => {
      alive = false;
    };
  }, []);

  const loadEditions = useCallback(() => {
    let alive = true;
    setEditionState((current) => ({ ...current, status: "loading" }));
    api
      .get("/editions")
      .then((response) => {
        if (!alive) return;
        setEditionState({ status: "ready", items: Array.isArray(response.data) ? response.data : [] });
      })
      .catch(() => {
        if (alive) setEditionState({ status: "error", items: [] });
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => loadFaqs(), [loadFaqs]);
  useEffect(() => loadEditions(), [loadEditions]);

  const stats = (s.stats_text || "")
    .split("\n")
    .map((line) => line.split("|").map((part) => part.trim()))
    .filter((parts) => parts[0] && parts[1]);

  const year = ev?.edition_year || 2027;
  const latestEdition = editionState.items.reduce((max, item) => Math.max(max, Number(item.edition) || 0), 0);
  const shownEditionNo = Number(ev?.edition) || (latestEdition ? latestEdition + 1 : 17);
  const shownEditionLabel = `${ordinal(shownEditionNo)} edition · ${year}`;

  const assetUrl = (raw) => {
    const v = (raw || "").trim();
    if (!v) return "";
    return /^(https?:|\/)/.test(v) ? v : publicFile(v);
  };
  const heroImage = assetUrl(s.hero_image_url) || "/hero.jpg";
  const heroLogo = s.hero_logo_url || (ev?.host_logo_path ? publicFile(ev.host_logo_path) : s.logo_url);
  const heroEyebrow = (s.hero_eyebrow || "").trim() || (ev?.status === "open" ? "Registrations are open" : "Registrations opening soon");
  const heroCtaPrimary = user
    ? ((s.hero_cta_primary_member || "").trim() || "Register for NERM {year}")
        .replace("{year}", ev?.edition_year || "")
        .replace(/\s{2,}/g, " ")
        .trim()
    : (s.hero_cta_primary_guest || "").trim() || "Register Now";
  const heroCtaSecondary = (s.hero_cta_secondary || "").trim() || "Registration details";
  const heroEventLine = (s.hero_event_line || "").trim() || `${ev?.title || ""}${ev?.host_club ? ` · Hosted by ${ev.host_club}` : ""}`;
  const heroTitleRaw = (s.hero_title || "").trim() || (siteLoaded ? "One rider. One identity. One brotherhood." : "");
  const titleLines = headlineLines(heroTitleRaw);
  const heroLede = (s.hero_subtitle || "").trim();
  const dateLine = eventDateLine(ev);
  const fromPrice = minPackagePrice(ev?.packages);
  const buttonsOpen = s.register_buttons_open !== false;
  const statusOpen = ev ? ev.status === "open" : true;
  const registerPath = user ? PAGES.register : PAGES.signup;

  const views = [
    {
      id: "meet",
      label: "The Meet",
      caption: "Where the Northeast arrives",
      text: "Four days of rides, music, food and reunion on the edge of Agartala — one ground, every club.",
      img: heroImage,
      alt: "Riders travelling together on an open highway beneath the hills",
      position: "center 52%",
      width: 1800,
      height: 971,
    },
    {
      id: "ride",
      label: "The Ride",
      caption: "The road is the host",
      text: "Ride in with your club or join a convoy from your state. Every route ends at the same ground.",
      img: assetUrl(s.showroom_ride_image) || "/hero2.jpg",
      alt: "A lone rider on a road cut into a tall rock face",
      position: "center 46%",
      width: 1200,
      height: 1600,
    },
    {
      id: "pack",
      label: "The Pack",
      caption: "No one rides alone",
      text: "Clubs from across the North East, old friends and first-timers — one pack for the weekend.",
      img: assetUrl(s.showroom_pack_image) || "/gallery/8b7892f68fb54e9cbdfec6f17fda0d02.jpg",
      alt: "A group of riders on motorcycles following a trail through green hills",
      position: "center 56%",
      width: 1100,
      height: 710,
    },
    {
      id: "pass",
      label: "The Pass",
      caption: "From profile to gate",
      text: "Finish your rider profile, get approved by your club and carry your QR pass to NERM.",
      img: assetUrl(s.showroom_pass_image) || "/gallery/13397fd9811f4fff9c35ada123c21a78.jpg",
      alt: "Riders at the meet raising their hands together under a canopy of trees",
      position: "center 36%",
      width: 1407,
      height: 939,
    },
  ];

  const brands = brandsFrom(s);
  const identityTitle = s.identity_title ?? "The brands behind the movement";
  const [identityHead, identityTail] = splitTail(identityTitle, 2);
  const showIdentity = Boolean(identityTitle || brands.length || s.identity_text);
  const aboutTitle = s.about_title || "A legacy of roads, riders and brotherhood";
  const aboutText = (s.about_text || "").trim() || DEFAULT_ABOUT;
  const rawAboutImage = s.about_image_path;
  const aboutImage = rawAboutImage
    ? /^(https?:|\/)/.test(rawAboutImage)
      ? rawAboutImage
      : publicFile(rawAboutImage)
    : ev?.banner_path
      ? publicFile(ev.banner_path)
      : "/hero2.jpg";
  const steps = stepsFrom(s);
  const stepsTitle = s.steps_title || "From profile to gate in five steps";
  const stepsText = "Five clear checkpoints stand between you and the gate. Here is the whole route, start to finish.";

  return (
    <div className="nerm-home" data-testid="home-page">
      {s.announcement ? (
        <div className="h-announce" data-testid="announcement">
          {s.announcement}
        </div>
      ) : null}

      <div className="h-ribbon" role="note" aria-label="Edition at a glance">
        <div className="h-container h-ribbon__inner">
          <span className="h-ribbon__tag">{ordinal(shownEditionNo)} edition</span>
          <span className="h-ribbon__paper">
            <span>NERM {year}</span>
            <i aria-hidden="true">·</i>
            <b>{ev?.venue || "Agartala, Tripura"}</b>
          </span>
          <span className="h-ribbon__date">
            {dateLine || "North East Riders Meet"}
            <MotoMark />
          </span>
        </div>
      </div>

      <section className="h-hero" aria-labelledby="hero-title" data-testid="app-event-card">
        <HeroRoad
          year={year}
          venue={ev?.venue || "Agartala, Tripura"}
          editionLabel={shownEditionNo ? `${ordinal(shownEditionNo)} edition · North East Riders Meet` : "North East Riders Meet"}
        />
        <div className="h-container h-hero__grid">
          <div className="h-hero__copy">
            <p className={`h-status h-status--${statusOpen ? "open" : "closed"}`} data-testid="hero-eyebrow">
              <span className="h-status__dot" aria-hidden="true" />
              {heroEyebrow}
            </p>
            {titleLines.length > 0 ? (
              <h1 className="h-hero__title" id="hero-title" data-testid="hero-title">
                {titleLines.map((line, index) =>
                  index === titleLines.length - 1 && titleLines.length > 1 ? (
                    <span key={`${line}-${index}`}>
                      <em>{line}</em>
                    </span>
                  ) : (
                    <span key={`${line}-${index}`}>{line}</span>
                  )
                )}
              </h1>
            ) : (
              <div className="h-hero__title-skeleton" aria-hidden="true" data-testid="hero-title-loading">
                <div className="h-skeleton" />
                <div className="h-skeleton" />
                <div className="h-skeleton" />
              </div>
            )}
            {heroLede ? (
              <p className="h-hero__lede" data-testid="hero-subtitle">
                {heroLede}
              </p>
            ) : null}
          </div>

          <HeroShowroom
            views={views}
            editionLabel={shownEditionLabel}
            logoUrl={heroLogo}
            logoAlt={ev?.title || "North East Riders Meet"}
          />

          <div className="h-hero__actions">
            <div className="h-hero__cta-row">
              {buttonsOpen ? (
                <Link to={registerPath} className="h-btn h-btn--primary" data-testid="app-register-now">
                  <Ticket size={18} aria-hidden="true" />
                  {heroCtaPrimary}
                  <ArrowUpRight size={17} aria-hidden="true" />
                </Link>
              ) : (
                <p className="h-closed-note">
                  Registrations are closed for now. <Link to={PAGES.help}>Read the guide</Link> for what happens next.
                </p>
              )}
              <Link to={PAGES.help} className="h-link" data-testid="app-reg-details">
                {heroCtaSecondary}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>

            <div className="h-hero__price-row">
              <span className="h-hero__price">
                {fromPrice ? (
                  <>
                    <strong>{inr(fromPrice)}</strong> rider pass
                  </>
                ) : (
                  "Rider pass"
                )}
              </span>
              <span className="h-hero__price-note">Profile + club approval needed before you register.</span>
            </div>

            {heroEventLine ? (
              <p className="h-hero__event-line" data-testid="hero-event-line">
                {heroEventLine}
              </p>
            ) : null}
          </div>
        </div>

        <Link to={buttonsOpen ? registerPath : PAGES.help} className="h-hero__strip" data-testid="hero-strip">
          <span className="h-container h-hero__strip-inner">
            <span className="h-hero__strip-label">{dateLine || ev?.venue || "NERM 2027"}</span>
            <strong>{buttonsOpen ? "Reserve your spot at NERM" : "Read the rider guide"}</strong>
            <span className="h-hero__strip-cta">
              {buttonsOpen ? "Register now" : "Open the guide"}
              {buttonsOpen ? <ArrowDown size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
            </span>
          </span>
        </Link>
      </section>

      <section className="h-ticket-section h-section" aria-label={`${year} edition pass and packages`} data-testid="home-ticket-section">
        <div className="h-container h-ticket-grid">
          <div className="h-ticket-col">
            <div className="h-route__head">
              <p className="h-eyebrow">The {year} edition</p>
              <SectionIntro
                title="Lock in your ride."
                text="Your pass, your package and your place at the meet. Pick a package, complete the profile checks and the gate is one scan away."
                words={2}
              />
            </div>
            <EventTicket ev={ev} s={s} loading={!siteLoaded} />
          </div>
          <RiderDesk ev={ev} user={user} s={s} />
        </div>
      </section>

      <HomeVideo s={s} />

      <section className="h-stats" data-testid="home-stats-section" aria-label="NERM in numbers">
        <div className="h-container">
          <div className="h-stats__head">
            <p className="h-eyebrow">The road so far</p>
            <p className="h-stats__note">A movement built one ride at a time.</p>
          </div>
          {stats.length > 0 ? (
            <dl className="h-stats__grid" data-testid="home-stats">
              {stats.map(([value, label]) => (
                <div className="h-stat" key={`${value}-${label}`}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <div className="h-state" style={{ marginTop: "1.5rem" }}>
              <p className="h-state__title">
                The tally is still being <em>written.</em>
              </p>
              <p className="h-state__text">Numbers from the road will appear here soon. The story below is already worth a read.</p>
              <div className="h-state__actions">
                <a href="#nerstory" className="h-link">
                  Read the NERM story
                  <ArrowDown size={15} aria-hidden="true" />
                </a>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="h-about h-section" id="nerstory" data-testid="home-about">
        <div className="h-container h-about__grid">
          <figure className="h-about__media">
            <span className="h-about__tag">Field notes · NERM</span>
            <img
              src={aboutImage}
              alt="Riders and friends gathered in front of a stage at a NERM edition"
              width={1200}
              height={900}
              loading="lazy"
              decoding="async"
              data-testid="about-image"
            />
            <figcaption className="h-about__quote">
              <Quote size={20} aria-hidden="true" />
              <span>{s.tagline || "When we meet, we Grow"}</span>
            </figcaption>
          </figure>

          <div className="h-about__copy">
            <p className="h-eyebrow">The movement</p>
            <SectionIntro title={aboutTitle} words={3} />
            <p className="h-body h-about__text h-about__text--lead" data-testid="about-text">
              {aboutText}
            </p>
            {ev?.description ? <p className="h-body h-about__text">{ev.description}</p> : null}
            <p className="h-about__signoff">— The NERM family</p>
            <div className="h-about__links">
              <Link to={PAGES.gallery} className="h-link">
                See the meets in pictures
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link to={PAGES.help} className="h-link">
                How NERM works
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="h-editions h-section" data-testid="home-editions" aria-label="Editions timeline">
        <EditionsRail state={editionState} onRetry={loadEditions} title={s.timeline_title || "Edition by edition, the story grew"} year={year} />
      </section>

      <section className="h-route h-section" aria-labelledby="route-title">
        <div className="h-container">
          <div className="h-route__head">
            <p className="h-eyebrow">How it works</p>
            <SectionIntro title={stepsTitle} text={stepsText} words={3} />
          </div>
          <ol className="h-route__list">
            {steps.map(([title, text], index) => {
              const Icon = STEP_ICONS[index % STEP_ICONS.length];
              return (
                <li key={`${title}-${index}`} className="h-route__row" data-testid={`step-${index}`}>
                  <span className="h-route__no" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className="h-route__title">
                    <span className="h-route__icon" aria-hidden="true">
                      <Icon size={15} />
                    </span>
                    {title}
                  </h3>
                  <p className="h-route__text">{text}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {showIdentity ? (
        <section className="h-identity h-section" data-testid="home-identity" aria-labelledby="identity-title">
          <div className="h-container">
            <div className="h-section-intro h-section-intro--center">
              <span className="h-identity__badge" data-testid="identity-badge">
                {s.identity_badge || "Who we are"}
              </span>
              <h2 className="h-display h-h2" id="identity-title" data-testid="identity-title">
                {identityHead}
                {identityTail ? (
                  <>
                    {" "}
                    <em>{identityTail}</em>
                  </>
                ) : null}
              </h2>
              {s.identity_text ? (
                <p className="h-body" data-testid="identity-text">
                  {s.identity_text}
                </p>
              ) : null}
            </div>

            {brands.length > 0 ? (
              <div className="h-identity__grid" data-testid="identity-brands">
                {brands.map((brand, index) => {
                  const logo =
                    brand.logo ||
                    (index === 0 ? s.logo_url : "") ||
                    (brand.name.toLowerCase().includes("host") && ev?.host_logo_path ? publicFile(ev.host_logo_path) : "");
                  return (
                    <article className="h-brand" key={`${brand.name}-${index}`} data-testid={`identity-brand-${index}`}>
                      <div className="h-brand__top">
                        <span className="h-brand__logo">
                          {logo ? (
                            <img src={logo} alt={`${brand.name} logo`} loading="lazy" width={88} height={88} />
                          ) : (
                            <span aria-hidden="true">{initials(brand.name) || "N"}</span>
                          )}
                        </span>
                      </div>
                      {brand.role ? <p className="h-brand__role">{brand.role}</p> : null}
                      <h3 className="h-brand__name">{brand.name}</h3>
                      {brand.description ? <p className="h-brand__text">{brand.description}</p> : null}
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="h-state h-state--dark" style={{ marginTop: "2rem" }}>
                <p className="h-state__title">
                  The family is <em>growing.</em>
                </p>
                <p className="h-state__text">Club and partner logos are being added here. Want your club featured? Get in touch with the NERM team.</p>
                <div className="h-state__actions">
                  {s.contact_email ? (
                    <a className="h-link" href={`mailto:${s.contact_email}`}>
                      Write to {s.contact_email}
                    </a>
                  ) : (
                    <Link className="h-link" to={PAGES.help}>
                      Contact the NERM team
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      ) : null}

      <section className="h-faq h-section" aria-label="Frequently asked questions">
        <FaqSection state={faqState} onRetry={loadFaqs} title={s.faq_title || "Common questions"} intro={s.faq_intro} />
      </section>
    </div>
  );
}
