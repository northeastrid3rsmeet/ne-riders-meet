import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Award, BarChart3, Building2, CheckCircle2, Handshake, Heart, MapPin, Megaphone, Send, Users } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";
import { SPONSOR_DEFAULTS } from "@/lib/sponsorDefaults";

const CONTAINER = "mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-10";

const lines = (v) => String(v || "").split("\n").map((l) => l.trim()).filter(Boolean);
const cells = (v) => lines(v).map((l) => l.split("|").map((c) => c.trim()));

const CAT_STYLES = [
  { tone: "border-[var(--mustard)]/60 bg-[linear-gradient(180deg,#fff8e8,#ffffff)]", badge: "bg-[var(--mustard)] text-[#5a0d10]" },
  { tone: "border-[var(--terracotta)]/35 bg-card", badge: "bg-[var(--terracotta)] text-white" },
  { tone: "border-border bg-card", badge: "bg-[var(--chocolate)] text-white" },
];
const WHY_ICONS = [Users, Award, Megaphone, Building2, BarChart3];
const EXTRA_ICONS = [Heart, Megaphone, Handshake];

function SectionTitle({ eyebrow, title, text, center = false, dark = false }) {
  return (
    <div className={center ? "mx-auto max-w-3xl text-center" : "max-w-3xl"}>
      {eyebrow && <p className={`text-[11px] font-bold uppercase tracking-[0.28em] ${dark ? "text-[var(--mustard)]" : "text-primary"}`}>{eyebrow}</p>}
      {title && <h2 className={`font-display mt-3 text-3xl font-bold leading-tight sm:text-4xl ${dark ? "text-white" : "text-[var(--chocolate)]"}`}>{title}</h2>}
      {text && <p className={`mt-4 text-base leading-relaxed ${dark ? "text-white/75" : "text-muted-foreground"}`}>{text}</p>}
    </div>
  );
}

export default function Sponsors() {
  const { site } = useAuth();
  const sett = site?.settings || {};
  const s = Object.fromEntries(Object.entries(SPONSOR_DEFAULTS).map(([k, d]) => [k, String(sett[k] ?? "").trim() ? sett[k] : d]));
  const interests = lines(s.sponsor_interests);
  const why = cells(s.sponsor_why);
  const extras = cells(s.sponsor_extras);
  const categories = lines(s.sponsor_categories).map((l) => { const [name, positions, ...points] = l.split("|").map((x) => x.trim()); return { name, positions, points }; });
  const [form, setForm] = useState({
    company_name: "", contact_person: "", email: "", phone: "", interest: "", website: "", message: "", honeypot: "",
  });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    try {
      await api.post("/sponsor-enquiry", form);
      setSent(true);
      setForm({ company_name: "", contact_person: "", email: "", phone: "", interest: "", website: "", message: "", honeypot: "" });
    } catch (err) {
      toast.error(errMsg(err) || "Could not send your enquiry");
    } finally {
      setSending(false);
    }
  };

  const inputCls = "w-full rounded-md border bg-white px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring";

  return (
    <div data-testid="sponsors-page">
      <section className="relative overflow-hidden bg-[#5a0d10] text-white">
        <img src="/sponsors/hero.jpg" alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover opacity-35" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#1a0f08]/95 via-[#5a0d10]/85 to-[#5a0d10]/60" />
        <div className={`${CONTAINER} relative py-16 text-center lg:py-24`}>
          <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-[var(--mustard)]">{s.sponsor_hero_eyebrow}</p>
          <h1 className="font-display mx-auto mt-4 max-w-4xl text-4xl font-bold leading-tight sm:text-5xl lg:text-6xl">
            {s.sponsor_hero_title.split("|").filter(Boolean).map((part, i, arr) => (
              i === 0 ? <span key={i}>{part}{arr.length > 1 && <span className="block">{arr[1]}</span>}</span> : null
            ))}
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base text-white/80 sm:text-lg">
            {s.sponsor_hero_subtitle}
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <a href="#enquiry" className="inline-flex items-center gap-2 rounded-md bg-[var(--terracotta)] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-black/30 transition hover:bg-[#8c0f15]">
              {s.sponsor_cta_primary} <ArrowRight className="h-4 w-4" />
            </a>
            <a href="#categories" className="inline-flex items-center gap-2 rounded-md border border-white/30 px-6 py-3 text-sm font-semibold text-white transition hover:bg-white/10">
              {s.sponsor_cta_secondary}
            </a>
          </div>
          <div className="mx-auto mt-10 grid max-w-3xl grid-cols-2 gap-3 sm:grid-cols-4">
            {cells(s.sponsor_hero_stats).map(([n, l]) => (
              <div key={l} className="rounded-xl border border-white/15 bg-white/5 px-3 py-4">
                <p className="tnum font-display text-2xl font-bold text-[var(--mustard)]">{n}</p>
                <p className="mt-1 text-xs uppercase tracking-wider text-white/70">{l}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={`${CONTAINER} bg-background py-14 lg:py-20`}>
        <SectionTitle eyebrow={s.sponsor_effect_eyebrow} title={s.sponsor_effect_title} text={s.sponsor_effect_text} />
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {cells(s.sponsor_effect_stats).map(([n, l]) => (
            <div key={l} className="rounded-2xl border bg-card p-5">
              <p className="tnum font-display text-3xl font-bold text-primary">{n}</p>
              <p className="mt-1 text-sm text-muted-foreground">{l}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y bg-secondary/50 py-14 lg:py-20">
        <div className={CONTAINER}>
          <SectionTitle eyebrow={s.sponsor_cards_eyebrow} title={s.sponsor_cards_title} center />
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {cells(s.sponsor_cards).map(([t, d]) => (
              <div key={t} className="rounded-2xl border bg-card p-6">
                <h3 className="font-display text-xl font-bold text-[var(--chocolate)]">{t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={`${CONTAINER} bg-background py-14 lg:py-20`}>
        <SectionTitle eyebrow={s.sponsor_why_eyebrow} title={s.sponsor_why_title} />
        <div className="mt-8 grid gap-5 md:grid-cols-2">
          {why.map(([t, d], i) => {
            const Icon = WHY_ICONS[i % WHY_ICONS.length];
            return (
            <div key={t} className="flex gap-4 rounded-2xl border bg-card p-6">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>
              <div>
                <h3 className="font-display text-lg font-bold text-[var(--chocolate)]">{t}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{d}</p>
              </div>
            </div>
            );
          })}
        </div>
      </section>

      <section id="categories" className="border-y bg-[#5a0d10] py-14 text-white lg:py-20">
        <div className={CONTAINER}>
          <SectionTitle eyebrow={s.sponsor_cat_eyebrow} title={s.sponsor_cat_title} center dark />
          <div className="mt-10 grid gap-5 lg:grid-cols-3">
            {categories.map((c, idx) => {
              const st = CAT_STYLES[idx % CAT_STYLES.length];
              return (
              <div key={c.name} className={`rounded-2xl border p-6 ${st.tone}`}>
                <span className={`inline-flex rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${st.badge}`}>{c.positions}</span>
                <h3 className="font-display mt-3 text-2xl font-bold text-[var(--chocolate)]">{c.name}</h3>
                <ul className="mt-4 space-y-2.5 text-sm text-[#4a3a2c]">
                  {c.points.map((p) => (
                    <li key={p} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{p}</li>
                  ))}
                </ul>
              </div>
              );
            })}
          </div>

          <div className="mt-12">
            <h3 className="font-display text-center text-2xl font-bold text-white">{s.sponsor_extra_title}</h3>
            <div className="mt-6 grid gap-4 md:grid-cols-3">
              {extras.map(([t, d], i) => {
                const Icon = EXTRA_ICONS[i % EXTRA_ICONS.length];
                return (
                <div key={t} className="rounded-2xl border border-white/15 bg-white/5 p-5">
                  <Icon className="h-5 w-5 text-[var(--mustard)]" />
                  <h4 className="font-display mt-3 text-lg font-bold text-white">{t}</h4>
                  <p className="mt-1.5 text-sm text-white/75">{d}</p>
                </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section className={`${CONTAINER} bg-background py-14 lg:py-20`}>
        <SectionTitle eyebrow={s.sponsor_reach_eyebrow} title={s.sponsor_reach_title} />
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {cells(s.sponsor_reach).map(([t, ...items]) => (
            <div key={t} className="rounded-2xl border bg-card p-6">
              <h3 className="font-display text-lg font-bold text-[var(--chocolate)]">{t}</h3>
              <div className="mt-3 flex flex-wrap gap-2">
                {items.map((i) => <span key={i} className="rounded-full bg-secondary px-3 py-1 text-xs font-medium text-foreground">{i}</span>)}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-10 rounded-2xl border bg-card p-6">
          <h3 className="font-display text-xl font-bold text-[var(--chocolate)]">{s.sponsor_brandfit_title}</h3>
          <div className="mt-4 flex flex-wrap gap-2">
            {lines(s.sponsor_brand_fit).map((b) => <span key={b} className="rounded-full border border-primary/20 bg-primary/[0.06] px-3.5 py-1.5 text-sm font-medium text-primary">{b}</span>)}
          </div>
        </div>
      </section>

      <section id="enquiry" className="border-t bg-background py-14 lg:py-20">
        <div className={`${CONTAINER} grid gap-10 lg:grid-cols-[1fr_1.1fr]`}>
          <div>
            <SectionTitle
              eyebrow={s.sponsor_enquiry_eyebrow}
              title={s.sponsor_enquiry_title}
              text={s.sponsor_enquiry_text}
            />
            <div className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
              <MapPin className="h-4 w-4 text-primary" /> {s.sponsor_enquiry_location}
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              {s.sponsor_enquiry_help}
            </p>
          </div>

          <div className="rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
            <h2 className="font-display text-2xl font-bold text-[var(--chocolate)]">{s.sponsor_form_title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{s.sponsor_form_subtitle}</p>
            {sent && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#3b6e44]/30 bg-[#edf7ed] p-4 text-sm text-[#1e4620]" role="status" data-testid="sponsor-sent">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                {s.sponsor_sent_text}
              </div>
            )}
            <form onSubmit={submit} className="mt-5 space-y-4" data-testid="sponsor-form" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium">
                  Company Name / Organisation <span className="text-primary">*</span>
                  <input required maxLength={160} value={form.company_name} onChange={set("company_name")} className={`mt-1 ${inputCls}`} placeholder="Your company or organisation" data-testid="sponsor-company" />
                </label>
                <label className="block text-sm font-medium">
                  Contact Person Name <span className="text-primary">*</span>
                  <input required maxLength={120} value={form.contact_person} onChange={set("contact_person")} className={`mt-1 ${inputCls}`} placeholder="Full name" data-testid="sponsor-contact" />
                </label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium">
                  Email Address <span className="text-primary">*</span>
                  <input required type="email" maxLength={200} value={form.email} onChange={set("email")} className={`mt-1 ${inputCls}`} placeholder="name@company.com" data-testid="sponsor-email" />
                </label>
                <label className="block text-sm font-medium">
                  Phone Number <span className="text-primary">*</span>
                  <input required type="tel" maxLength={30} value={form.phone} onChange={set("phone")} className={`mt-1 ${inputCls}`} placeholder="10-digit mobile number" data-testid="sponsor-phone" />
                </label>
              </div>
              <label className="block text-sm font-medium">
                I am Interested In <span className="text-primary">*</span>
                <select required value={form.interest} onChange={set("interest")} className={`mt-1 ${inputCls}`} data-testid="sponsor-interest">
                  <option value="">Select a sponsorship option</option>
                  {interests.map((i) => <option key={i} value={i}>{i}</option>)}
                </select>
              </label>
              <label className="block text-sm font-medium">
                Website (Optional)
                <input maxLength={300} value={form.website} onChange={set("website")} className={`mt-1 ${inputCls}`} placeholder="https://" data-testid="sponsor-website" />
              </label>
              <label className="block text-sm font-medium">
                Message
                <textarea rows={4} maxLength={3000} value={form.message} onChange={set("message")} className={`mt-1 ${inputCls}`} placeholder="Tell us how you would like to partner with NERM" data-testid="sponsor-message" />
              </label>
              <input type="text" tabIndex={-1} autoComplete="off" value={form.honeypot} onChange={set("honeypot")} className="hidden" aria-hidden="true" />
              <p className="text-xs leading-relaxed text-muted-foreground">
                Note: This form is for sponsorship and partnership enquiries only. For registrations or rider support, please use the Help section. Your information will only be used to contact you about sponsorship opportunities.
              </p>
              <button type="submit" disabled={sending} className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-[var(--terracotta)] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#8c0f15] disabled:opacity-60 sm:w-auto" data-testid="sponsor-submit">
                {sending ? "Sending…" : "Submit Enquiry"} <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}
