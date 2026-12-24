import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ReactMarkdownless from "@/components/Prose";
import { ChevronRight, PlayCircle, Search, Users } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { HelpVideo } from "@/components/HomeVideo";
import { Empty, PageHeader, Spinner } from "@/components/common";
import { ContactCard } from "@/components/SupportPanel";
import { Input } from "@/components/ui/input";

export function Help() {
  const { site } = useAuth();
  const s = site?.settings || {};
  const [items, setItems] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [q, setQ] = useState("");
  useEffect(() => { api.get("/help").then((r) => setItems(r.data)); api.get("/support/contacts").then((r) => setContacts(r.data.filter((c) => c.kind === "webmaster" || c.kind === "whatsapp"))).catch(() => {}); }, []);
  if (!items) return <Spinner />;
  const shown = items.filter((a) => (a.title + a.summary).toLowerCase().includes(q.toLowerCase()));
  const cats = [...new Set(shown.map((a) => a.category || "General"))];
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <PageHeader title={s.help_title || "Help & guides"} sub={s.help_subtitle || "Everything about registering, paying and your pass."} />
      {contacts.length > 0 && <div className="mb-6 grid gap-3 sm:grid-cols-2" data-testid="help-support-contacts">{contacts.map((c) => <ContactCard key={c.id} c={c} highlight />)}</div>}
      <div className="relative mb-6"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search guides" className="pl-9" data-testid="help-search" /></div>
      {!shown.length && <Empty title="No guides match" />}
      {cats.map((c) => (
        <section key={c} className="mb-6">
          <p className="mb-2 text-sm font-semibold text-primary">{c}</p>
          <div className="divide-y rounded-lg border bg-card">
            {shown.filter((a) => (a.category || "General") === c).map((a) => (
              <Link key={a.id} to={`/help/${a.slug}`} className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-secondary" data-testid={`help-link-${a.slug}`}>
                <div><p className="flex items-center gap-1.5 font-medium">{a.title}{(a.video_url || a.video_path) && <PlayCircle className="h-4 w-4 text-primary" aria-label="Has video" data-testid={`help-has-video-${a.slug}`} />}</p><p className="text-sm text-muted-foreground">{a.summary}</p></div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function HelpArticle() {
  const { slug } = useParams();
  const [a, setA] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => { api.get(`/help/${slug}`).then((r) => setA(r.data)).catch(() => setErr(true)); }, [slug]);
  if (err) return <div className="mx-auto max-w-3xl px-4 py-12"><Empty title="Guide not found" action={<Link to="/help" className="text-primary">Back to help</Link>} /></div>;
  if (!a) return <Spinner />;
  return (
    <article className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <p className="mb-4 text-sm text-muted-foreground"><Link to="/help" className="hover:underline">Help</Link> / {a.category}</p>
      <div className="tribal-frame rounded-xl border bg-card p-6 pt-8 sm:p-8 sm:pt-10">
        <h1 className="font-display text-3xl font-bold text-[var(--chocolate)]" data-testid="help-article-title">{a.title}</h1>
        <p className="mt-2 text-muted-foreground">{a.summary}</p>
        {(a.video_url || a.video_path) && <div className="mt-5"><HelpVideo url={a.video_url} path={a.video_path} title={a.title} /></div>}
        <ReactMarkdownless text={a.body} />
      </div>
    </article>
  );
}

export function Clubs() {
  const [clubs, setClubs] = useState(null);
  const [states, setStates] = useState([]);
  const [q, setQ] = useState("");
  useEffect(() => { api.get("/clubs").then((r) => setClubs(r.data)); api.get("/states").then((r) => setStates(r.data)); }, []);
  if (!clubs) return <Spinner />;
  const stateName = (id) => states.find((s) => s.id === id)?.name || "—";
  const shown = clubs.filter((c) => (c.name + stateName(c.state_id) + (c.city || "")).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <PageHeader title="Clubs directory" sub="NEAR and North East riding clubs taking part in NERM." />
      <div className="relative mb-6 max-w-md"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by club, state or city" className="pl-9" data-testid="clubs-search" /></div>
      {!shown.length ? <Empty title="No clubs found" /> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((c) => (
            <div key={c.id} className="tribal-frame rounded-lg border bg-card p-5 pt-7" data-testid={`club-card-${c.id}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold">{c.name}</p>
                <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${c.club_type === "NEAR" ? "bg-accent text-accent-foreground" : "bg-secondary text-muted-foreground"}`}>{c.club_type === "NEAR" ? "NEAR club" : "Non-NEAR"}</span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{[c.city, stateName(c.state_id)].filter(Boolean).join(", ")}</p>
              {c.description && <p className="mt-3 text-sm">{c.description}</p>}
              <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground"><Users className="h-3.5 w-3.5" />{c.member_count} verified members</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
