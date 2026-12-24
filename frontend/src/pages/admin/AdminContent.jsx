import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { api, downloadCsv, errMsg, fmtDate, publicFile, uploadFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Empty, Field, PageHeader, Spinner } from "@/components/common";
import { useAdmin } from "./AdminLayout";
import { FormGrid } from "./AdminEvents";
import { SimpleSelect } from "./AdminRegistrations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { HelpVideo } from "@/components/HomeVideo";
import { PRESETS, resolveTheme } from "@/lib/theme";

const SITE = [["site_name", "Site name"], ["tagline", "Tagline"], ["hero_title", "Hero title"], ["announcement", "Announcement bar (empty = hidden)"],
  ["hero_subtitle", "Hero subtitle", "textarea"], ["about_title", "About section title"], ["footer_text", "Footer text"], ["about_text", "About text", "textarea"],
  ["contact_email", "Contact email"], ["contact_phone", "Contact phone"], ["whatsapp", "WhatsApp number"], ["facebook", "Facebook URL"],
  ["instagram", "Instagram URL"], ["youtube", "YouTube URL"], ["privacy_notice", "Default privacy notice", "textarea"],
  ["stats_text", "Home page numbers (one per line: value | label)", "textarea"], ["timeline_title", "Home page editions title"],
  ["app_short_name", "App name on phone home screen"], ["seo_title", "SEO title (browser tab & search results)"],
  ["seo_keywords", "SEO keywords (comma separated)"], ["seo_description", "SEO description (search results & link previews)", "textarea"],
  ["help_title", "Help page title"], ["help_subtitle", "Help page subtitle"]];

function UrlUpload({ label, value, onChange, testId }) {
  const pick = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try { const rec = await uploadFile(f, "site_asset"); onChange(publicFile(rec.storage_path)); toast.success("Uploaded – remember to save"); } catch (err) { toast.error(errMsg(err)); }
  };
  return (
    <Field label={label}>
      <div className="flex items-center gap-3">
        {value && <img src={value} alt="" className="h-14 w-auto rounded border bg-white object-contain" />}
        <label className="cursor-pointer rounded-md border border-dashed px-3 py-2 text-sm hover:bg-secondary" data-testid={testId}>Upload<input type="file" accept="image/*" className="hidden" onChange={pick} /></label>
      </div>
    </Field>
  );
}

function useVideoUpload(purpose, onDone) {
  const [pct, setPct] = useState(null);
  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 60 * 1024 * 1024) { toast.error("Video is too large (max 60 MB)"); return; }
    const size = 5 * 1024 * 1024, total = Math.ceil(file.size / size), id = crypto.randomUUID();
    try {
      let rec;
      for (let i = 0; i < total; i++) {
        const fd = new FormData();
        fd.append("upload_id", id); fd.append("index", i); fd.append("total", total); fd.append("filename", file.name); fd.append("purpose", purpose);
        fd.append("file", file.slice(i * size, (i + 1) * size), file.name);
        rec = (await api.post("/admin/home-video/chunk", fd)).data;
        setPct(Math.round(((i + 1) / total) * 100));
      }
      onDone(rec.storage_path);
      toast.success("Video uploaded – remember to save");
    } catch (err) { toast.error(errMsg(err)); } finally { setPct(null); }
  };
  return [pct, upload];
}

function VideoPick({ pct, upload, testId }) {
  return (
    <label className="cursor-pointer rounded-md border border-dashed px-3 py-2 text-sm hover:bg-secondary" data-testid={testId}>
      {pct !== null ? `Uploading… ${pct}%` : "Upload video file (MP4, max 60 MB)"}
      <input type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" onChange={upload} disabled={pct !== null} />
    </label>
  );
}

function VideoSettings({ f, setF }) {
  const [pct, upload] = useVideoUpload("home_video", (p) => setF((x) => ({ ...x, home_video_path: p })));
  return (
    <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2" data-testid="video-settings">
      <p className="font-semibold sm:col-span-2">Home page floating video</p>
      <Field label="YouTube link (used first if set)"><Input value={f.home_video_url || ""} onChange={(e) => setF({ ...f, home_video_url: e.target.value })} placeholder="https://youtu.be/..." data-testid="video-url" /></Field>
      <Field label="Video title (optional)"><Input value={f.home_video_title || ""} onChange={(e) => setF({ ...f, home_video_title: e.target.value })} data-testid="video-title" /></Field>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <VideoPick pct={pct} upload={upload} testId="video-upload" />
        {f.home_video_path && <span className="text-xs text-muted-foreground" data-testid="video-file-set">Uploaded video is set</span>}
        {f.home_video_path && <Button size="sm" variant="ghost" onClick={() => setF({ ...f, home_video_path: "" })} data-testid="video-remove">Remove uploaded video</Button>}
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-2">Remember to press Save site content after changing the video – a new upload only goes live when you save.</p>
    </div>
  );
}

function SiteSettings() {
  const { loadSite } = useAuth();
  const { events } = useAdmin();
  const [f, setF] = useState(null);
  useEffect(() => { api.get("/admin/settings").then((r) => setF(r.data)); }, []);
  if (!f) return <Spinner />;
  const save = async () => { try { setF(await api.put("/admin/settings", f).then((r) => r.data)); loadSite(); toast.success("Site content saved"); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <div className="space-y-4">
      <FormGrid spec={[...SITE, ["featured_event_id", "Event featured on home page", "select", events.map((e) => ({ value: e.id, label: e.title }))]]} value={f} onChange={setF} />
      <div className="grid gap-4 sm:grid-cols-2">
        <UrlUpload label="Logo" value={f.logo_url} onChange={(v) => setF({ ...f, logo_url: v })} testId="logo-upload" />
        <UrlUpload label="Home hero image" value={f.hero_image_url} onChange={(v) => setF({ ...f, hero_image_url: v })} testId="hero-upload" />
      </div>
      <VideoSettings f={f} setF={setF} />
      <ThemeSettings f={f} setF={setF} />
      <div className="rounded-lg border p-4 text-sm" data-testid="share-link-card">
        <p className="font-semibold">Link to share on WhatsApp / Facebook</p>
        <p className="mt-1 text-xs text-muted-foreground">Share this link so previews show your SEO title, description and logo. It opens the home page.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2"><code className="rounded bg-secondary px-2 py-1" data-testid="share-link">{`${window.location.origin}/api/share`}</code>
          <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(`${window.location.origin}/api/share`).then(() => toast.success("Link copied"))} data-testid="share-link-copy">Copy</Button></div>
      </div>
      <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
        <p className="font-semibold sm:col-span-2">Emails sent by the app (SOS alerts, password reset codes)</p>
        <Field label="Sender name"><Input value={f.email_from_name || ""} onChange={(e) => setF({ ...f, email_from_name: e.target.value })} placeholder="North East Riders Meet" data-testid="email-from-name" /></Field>
        <Field label="Reply-to email (replies go here)"><Input type="email" value={f.email_reply_to || ""} onChange={(e) => setF({ ...f, email_reply_to: e.target.value })} placeholder="team@nerm.online" data-testid="email-reply-to" /></Field>
        <p className="text-xs text-muted-foreground sm:col-span-2">Emails are sent only from northeastridersmeet@gmail.com with this sender name (connected Gmail or the Gmail app password – see Email outbox).</p>
      </div>
      <Button onClick={save} data-testid="settings-save">Save site content</Button>
    </div>
  );
}

function HelpVideoFields({ edit, setEdit }) {
  const [pct, upload] = useVideoUpload("help_video", (p) => setEdit((x) => ({ ...x, video_path: p })));
  return (
    <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2" data-testid="help-video-fields">
      <p className="font-semibold sm:col-span-2">Guide video (optional)</p>
      <Field label="YouTube link (shown as a player, used first if set)"><Input value={edit.video_url || ""} onChange={(e) => setEdit({ ...edit, video_url: e.target.value })} placeholder="https://youtu.be/..." data-testid="help-video-url" /></Field>
      <div className="flex flex-wrap items-end gap-3">
        <VideoPick pct={pct} upload={upload} testId="help-video-upload" />
        {edit.video_path && <><span className="text-xs text-muted-foreground" data-testid="help-video-set">Uploaded video is set</span>
          <Button size="sm" variant="ghost" onClick={() => setEdit({ ...edit, video_path: "" })} data-testid="help-video-remove">Remove</Button></>}
      </div>
      {(edit.video_url || edit.video_path) && <div className="sm:col-span-2 sm:max-w-md"><HelpVideo url={edit.video_url} path={edit.video_path} /></div>}
    </div>
  );
}

function ThemeSettings({ f, setF }) {
  const preset = f.theme_preset || "leones";
  const t = resolveTheme(f);
  const choose = (k) => setF({ ...f, theme_preset: k, ...(k === "custom" ? Object.fromEntries(Object.entries(t).map(([n, v]) => [`theme_${n}`, f[`theme_${n}`] || v])) : {}) });
  return (
    <div className="space-y-3 rounded-lg border p-4" data-testid="theme-settings">
      <p className="font-semibold">Colour scheme</p>
      <p className="text-xs text-muted-foreground">Pick colours that match the NERM logo and this year's host club logo. Changes show for everyone after you save.</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {[...Object.entries(PRESETS), ["custom", { label: "Custom colours", ...t }]].map(([k, p]) => (
          <button key={k} type="button" onClick={() => choose(k)} data-testid={`theme-preset-${k}`}
            className={`flex items-center gap-3 rounded-lg border p-3 text-left text-sm transition-colors ${preset === k ? "border-primary ring-2 ring-primary/30" : "hover:bg-secondary"}`}>
            <span className="flex overflow-hidden rounded-md border">{["primary", "highlight", "dark", "green"].map((c) => <span key={c} className="h-8 w-4" style={{ background: p[c] }} />)}</span>{p.label}
          </button>))}
      </div>
      {preset === "custom" && <div className="grid gap-3 sm:grid-cols-5">
        {[["primary", "Main colour"], ["highlight", "Highlight"], ["dark", "Dark sections"], ["green", "Second accent"], ["background", "Page background"]].map(([k, l]) => (
          <Field key={k} label={l}><div className="flex items-center gap-2"><input type="color" value={f[`theme_${k}`] || t[k]} onChange={(e) => setF({ ...f, [`theme_${k}`]: e.target.value })} className="h-9 w-12 cursor-pointer rounded border" data-testid={`theme-color-${k}`} />
            <span className="tnum text-xs">{f[`theme_${k}`] || t[k]}</span></div></Field>))}
      </div>}
    </div>
  );
}

function HelpCms() {
  const [items, setItems] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api.get("/admin/help").then((r) => setItems(r.data.filter((a) => !a.deleted))), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    try { await (edit.id ? api.put(`/admin/help/${edit.id}`, edit) : api.post("/admin/help", edit)); toast.success("Article saved"); setEdit(null); load(); } catch (e) { toast.error(errMsg(e)); }
  };
  if (!items) return <Spinner />;
  if (edit) return (
    <div className="space-y-4" data-testid="help-editor">
      <FormGrid value={edit} onChange={setEdit} spec={[["title", "Title"], ["slug", "URL slug"], ["category", "Category"], ["sort", "Order", "number"],
        ["published", "Published", "switch"], ["is_faq", "Show on home page FAQ", "switch"], ["summary", "Short summary", "textarea"], ["body", "Article body (blank line = new paragraph, lines starting with 1. or - become lists)", "textarea"]]} />
      <HelpVideoFields edit={edit} setEdit={setEdit} />
      <div className="flex gap-2"><Button onClick={save} data-testid="help-save">Save article</Button><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
        {edit.id && <Button variant="ghost" className="text-destructive" onClick={async () => { await api.delete(`/admin/help/${edit.id}`); setEdit(null); load(); }} data-testid="help-delete">Delete</Button>}</div>
    </div>
  );
  return (
    <div>
      <Button className="mb-3" onClick={() => setEdit({ published: true, category: "General", sort: items.length })} data-testid="help-add"><Plus className="mr-1 h-4 w-4" />New article</Button>
      <div className="divide-y rounded-lg border">
        {items.map((a) => (
          <button key={a.id} onClick={() => setEdit(a)} className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm hover:bg-secondary/60" data-testid={`help-row-${a.slug}`}>
            <span><b>{a.title}</b><span className="block text-xs text-muted-foreground">{a.category} · /help/{a.slug}</span></span>
            <span className="text-xs text-muted-foreground">{a.published ? "Published" : "Hidden"}{a.is_faq ? " · FAQ" : ""}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function AdminContent() {
  return (
    <div>
      <PageHeader title="Site content & help" sub="Edit the home page, contact details, logo, help guides and FAQs." />
      <Tabs defaultValue="site">
        <TabsList><TabsTrigger value="site" data-testid="content-tab-site">Site content</TabsTrigger><TabsTrigger value="help" data-testid="content-tab-help">Help & FAQs</TabsTrigger></TabsList>
        <div className="mt-4 rounded-lg border bg-card p-4 sm:p-6">
          <TabsContent value="site" className="mt-0"><SiteSettings /></TabsContent>
          <TabsContent value="help" className="mt-0"><HelpCms /></TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

export function AdminReports() {
  const { eventId, event } = useAdmin();
  const [busy, setBusy] = useState("");
  const dl = async (kind) => {
    setBusy(kind);
    try { await downloadCsv(`/admin/reports/${kind}?event_id=${eventId}`, `${event?.code || "nerm"}-${kind}.csv`); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(""); }
  };
  const reports = [["registrations", "Registrations", "Every rider with contact, club, state, category, status, UTR, bike and emergency contact."],
    ["payments", "Payments & reconciliation", "Every booking with amount, UTR, verification and refund details."],
    ["attendance", "Gate attendance", "Every scan at the gate with result, gate and operator."]];
  return (
    <div>
      <PageHeader title="Reports" sub={`CSV exports for ${event?.title || "the selected event"} – open in Excel or Google Sheets.`} />
      <div className="grid gap-4 md:grid-cols-3">
        {reports.map(([k, t, d]) => (
          <div key={k} className="tribal-frame rounded-lg border bg-card p-5 pt-7">
            <p className="font-semibold">{t}</p><p className="mt-1 text-sm text-muted-foreground">{d}</p>
            <Button className="mt-4" variant="outline" onClick={() => dl(k)} disabled={busy === k} data-testid={`report-${k}`}>{busy === k ? "Preparing…" : "Download CSV"}</Button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminAudit() {
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [data, setData] = useState(null);
  useEffect(() => { api.get("/admin/audit", { params: { q: q || undefined, entity_type: type || undefined, size: 100 } }).then((r) => setData(r.data)); }, [q, type]);
  return (
    <div>
      <PageHeader title="Audit log" sub="Every important action, who did it and when." />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <Input placeholder="Search action, person or record ID" value={q} onChange={(e) => setQ(e.target.value)} data-testid="audit-search" />
        <SimpleSelect value={type} onChange={setType} placeholder="All records" testId="audit-type" options={["registration", "booking", "user", "event", "club", "package", "phase", "settings", "help"].map((v) => ({ value: v, label: v }))} />
      </div>
      {!data ? <Spinner /> : !data.items.length ? <Empty title="No audit entries" /> : (
        <div className="divide-y rounded-lg border bg-card text-sm">
          {data.items.map((a) => (
            <div key={a.id} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[170px_1fr_160px]">
              <span className="tnum text-xs text-muted-foreground">{fmtDate(a.occurred_at, true)}</span>
              <span><b>{a.action}</b> <span className="text-muted-foreground">{a.entity_type}</span>{a.reason && <span className="block text-xs">Reason: {a.reason}</span>}</span>
              <span className="text-xs">{a.actor_name}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
