import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { SPONSOR_DEFAULTS } from "@/lib/sponsorDefaults";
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
import { Switch } from "@/components/ui/switch";
import { PRESETS, resolveTheme } from "@/lib/theme";

const HERO_DEFAULTS = {
  hero_cta_primary_guest: "Register Now",
  hero_cta_primary_member: "Register for NERM {year}",
  hero_cta_secondary: "Registration details",
  event_badge_open: "Registration open",
  event_badge_closed: "Registration closed",
  event_cta_member: "Register now",
  event_cta_guest: "Create profile & register",
};

function applyHeroDefaults(merged, events) {
  for (const [k, v] of Object.entries(HERO_DEFAULTS)) if (!String(merged[k] ?? "").trim()) merged[k] = v;
  const ev = events.find((e) => e.id === merged.featured_event_id) || events[0];
  if (ev) {
    if (!String(merged.hero_eyebrow ?? "").trim()) merged.hero_eyebrow = ev.status === "open" ? "Registrations are open" : "Registrations opening soon";
    if (!String(merged.hero_event_line ?? "").trim()) merged.hero_event_line = `${ev.title || ""}${ev.host_club ? ` · Hosted by ${ev.host_club}` : ""}`;
  }
  return merged;
}

const SITE = [["site_name", "Site name"], ["tagline", "Tagline"], ["announcement", "Announcement bar (empty = hidden)"],
  ["about_title", "About section title"], ["footer_text", "Footer text"], ["about_text", "About text", "textarea"],
  ["contact_email", "Contact email"], ["contact_phone", "Contact phone"], ["whatsapp", "WhatsApp number"], ["facebook", "Facebook URL"],
  ["instagram", "Instagram URL"], ["youtube", "YouTube URL"], ["privacy_notice", "Default privacy notice", "textarea"],
  ["stats_text", "Home page numbers (one per line: value | label)", "textarea"], ["timeline_title", "Home page editions title"],
  ["steps_title", "Home page steps title"], ["steps_text", "Home page steps (one per line: title | text)", "textarea"],
  ["join_card_title", "Join card title (signed-out home)"], ["join_card_text", "Join card text (signed-out home)", "textarea"],
  ["faq_title", "Home page FAQ title"],
  ["identity_badge", "Core Identity small badge (empty = hidden)"], ["identity_title", "Core Identity title"],
  ["identity_text", "Core Identity paragraph", "textarea"],
  ["app_short_name", "App name on phone home screen"], ["seo_title", "SEO title (browser tab & search results)"],
  ["seo_keywords", "SEO keywords (comma separated)"], ["seo_description", "SEO description (search results & link previews)", "textarea"],
  ["help_title", "Help page title"], ["help_subtitle", "Help page subtitle"]];

function UrlUpload({ label, value, onChange, testId, preview, onClear, clearTestId }) {
  const pick = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try { const rec = await uploadFile(f, "site_asset"); onChange(publicFile(rec.storage_path)); toast.success("Uploaded – remember to save"); } catch (err) { toast.error(errMsg(err)); }
  };
  return (
    <Field label={label}>
      <div className="flex flex-wrap items-center gap-3">
        {value ? <img src={value} alt="" className="h-14 w-auto rounded border bg-white object-contain" /> : preview ? <img src={preview} alt="" className="h-14 w-auto rounded border bg-white object-contain opacity-70" /> : null}
        <label className="cursor-pointer rounded-md border border-dashed px-3 py-2 text-sm hover:bg-secondary" data-testid={testId}>Upload<input type="file" accept="image/*" className="hidden" onChange={pick} /></label>
        {value && onClear ? <button type="button" className="rounded-md border px-3 py-2 text-sm hover:bg-secondary" onClick={() => onChange("")} data-testid={clearTestId}>Use default</button> : null}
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

const DEFAULT_IDENTITY_BRANDS = [
  { name: "North East Riders Meet", role: "Event identity", description: "The annual gathering of riders and clubs from across the North East.", logo: "" },
  { name: "NEAR", role: "Wider alliance vision", description: "The alliance of riding clubs across the North Eastern states.", logo: "" },
  { name: "Host Club", role: "Rooted in rider culture", description: "The host club that brings the meet to life every year.", logo: "" },
];

function parseBrands(raw) {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
    if (Array.isArray(parsed)) return parsed.filter((b) => b && typeof b === "object").map((b) => ({ name: b.name || "", role: b.role || "", description: b.description || "", logo: b.logo || "" }));
  } catch (e) { /* fall back to defaults */ }
  return raw === "" ? [] : DEFAULT_IDENTITY_BRANDS;
}

function IdentityBrandsEditor({ value, onChange }) {
  const brands = parseBrands(value);
  const setBrands = (next) => onChange(JSON.stringify(next));
  const patch = (i, key, val) => setBrands(brands.map((b, idx) => (idx === i ? { ...b, [key]: val } : b)));
  const pickLogo = async (i, e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try { const rec = await uploadFile(file, "site_asset"); patch(i, "logo", publicFile(rec.storage_path)); toast.success("Logo uploaded – remember to save"); } catch (err) { toast.error(errMsg(err)); }
  };
  return (
    <div className="grid gap-4 rounded-lg border p-4" data-testid="identity-brands-box">
      <div>
        <p className="font-semibold">Core Identity section on home page (The brands behind the movement)</p>
        <p className="text-xs text-muted-foreground">Badge, title and paragraph come from the fields above. Add, edit, reorder (first is left) or remove brand cards below. Leave the title, paragraph and all cards empty to hide the section.</p>
      </div>
      {brands.map((b, i) => (
        <div key={i} className="grid gap-3 rounded-md border bg-secondary/30 p-3 sm:grid-cols-[120px_1fr]" data-testid={`identity-brand-row-${i}`}>
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-20 w-28 items-center justify-center rounded border bg-white p-2">
              {b.logo ? <img src={b.logo} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-[10px] text-muted-foreground">No logo</span>}
            </div>
            <label className="cursor-pointer rounded-md border border-dashed px-2 py-1 text-xs hover:bg-secondary">Upload logo<input type="file" accept="image/*" className="hidden" onChange={(e) => pickLogo(i, e)} data-testid={`identity-brand-logo-${i}`} /></label>
            {b.logo && <button type="button" className="text-xs text-muted-foreground underline" onClick={() => patch(i, "logo", "")}>Remove logo</button>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Brand name"><Input value={b.name} onChange={(e) => patch(i, "name", e.target.value)} data-testid={`identity-brand-name-${i}`} /></Field>
            <Field label="Small label (e.g. Event identity)"><Input value={b.role} onChange={(e) => patch(i, "role", e.target.value)} data-testid={`identity-brand-role-${i}`} /></Field>
            <div className="sm:col-span-2"><Field label="Description"><textarea className="min-h-[64px] w-full rounded-md border bg-background p-2 text-sm" value={b.description} onChange={(e) => patch(i, "description", e.target.value)} data-testid={`identity-brand-desc-${i}`} /></Field></div>
            <div className="flex items-end gap-2 sm:col-span-2">
              <Button type="button" size="sm" variant="ghost" disabled={i === 0} onClick={() => { const next = [...brands]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; setBrands(next); }}>Move up</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setBrands(brands.filter((_, idx) => idx !== i))} data-testid={`identity-brand-remove-${i}`}>Remove card</Button>
            </div>
          </div>
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => setBrands([...brands, { name: "New brand", role: "", description: "", logo: "" }])} data-testid="identity-brand-add"><Plus className="mr-1 h-4 w-4" />Add brand card</Button>
    </div>
  );
}

function SiteSettings() {
  const { loadSite } = useAuth();
  const { events } = useAdmin();
  const [f, setF] = useState(null);
  useEffect(() => {
    api.get("/admin/settings").then((r) => {
      const merged = { ...r.data };
      for (const [k, v] of Object.entries(SPONSOR_DEFAULTS)) if (!String(merged[k] ?? "").trim()) merged[k] = v;
      applyHeroDefaults(merged, events);
      setF(merged);
    });
  }, [events]);
  if (!f) return <Spinner />;
  const save = async () => {
    try {
      const saved = await api.put("/admin/settings", f).then((r) => r.data);
      const merged = { ...saved };
      for (const [k, v] of Object.entries(SPONSOR_DEFAULTS)) if (!String(merged[k] ?? "").trim()) merged[k] = v;
      applyHeroDefaults(merged, events);
      setF(merged);
      loadSite();
      toast.success("Site content saved");
    } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4" data-testid="register-buttons-box">
        <div>
          <p className="font-semibold">Register Now buttons (open / close)</p>
          <p className="text-xs text-muted-foreground">Open shows every Register Now button on the site (home top banner, event card, footer banner, My NERM, My bookings). Close hides them all at any time.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{f.register_buttons_open === false ? "Closed" : "Open"}</span>
          <Switch checked={f.register_buttons_open !== false} onCheckedChange={(v) => setF({ ...f, register_buttons_open: v })} data-testid="register-buttons-switch" aria-label="Register Now buttons open" />
        </div>
      </div>
      <div className="grid gap-4 rounded-lg border p-4" data-testid="hero-content-box">
        <p className="font-semibold">Home page top banner (hero)</p>
        <p className="text-xs text-muted-foreground">Every text in the top banner of the home page. Leave a field empty to fall back to the default shown in grey. The host club logo shows in the white card above the title.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Eyebrow line above the title"><Input value={f.hero_eyebrow || ""} onChange={(e) => setF({ ...f, hero_eyebrow: e.target.value })} placeholder="Registrations are open" data-testid="f-hero_eyebrow" /></Field>
          <Field label="Bottom line (event name · host)"><Input value={f.hero_event_line || ""} onChange={(e) => setF({ ...f, hero_event_line: e.target.value })} placeholder={events[0] ? `${events[0].title}${events[0].host_club ? ` · Hosted by ${events[0].host_club}` : ""}` : "North East Riders Meet 2027 · Hosted by club name"} data-testid="f-hero_event_line" /></Field>
        </div>
        <Field label="Title"><Input value={f.hero_title || ""} onChange={(e) => setF({ ...f, hero_title: e.target.value })} data-testid="f-hero_title" /></Field>
        <Field label="Paragraph under the title"><textarea rows={3} className="w-full rounded-md border bg-background p-3 text-sm" value={f.hero_subtitle || ""} onChange={(e) => setF({ ...f, hero_subtitle: e.target.value })} data-testid="f-hero_subtitle" /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Primary button — signed out"><Input value={f.hero_cta_primary_guest || ""} onChange={(e) => setF({ ...f, hero_cta_primary_guest: e.target.value })} data-testid="f-hero_cta_primary_guest" /></Field>
          <Field label="Primary button — signed in ({year} = edition year)"><Input value={f.hero_cta_primary_member || ""} onChange={(e) => setF({ ...f, hero_cta_primary_member: e.target.value })} data-testid="f-hero_cta_primary_member" /></Field>
          <Field label="Secondary button label"><Input value={f.hero_cta_secondary || ""} onChange={(e) => setF({ ...f, hero_cta_secondary: e.target.value })} data-testid="f-hero_cta_secondary" /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Event card — open badge"><Input value={f.event_badge_open || ""} onChange={(e) => setF({ ...f, event_badge_open: e.target.value })} data-testid="f-event_badge_open" /></Field>
          <Field label="Event card — closed badge"><Input value={f.event_badge_closed || ""} onChange={(e) => setF({ ...f, event_badge_closed: e.target.value })} data-testid="f-event_badge_closed" /></Field>
          <Field label="Event card button — signed in"><Input value={f.event_cta_member || ""} onChange={(e) => setF({ ...f, event_cta_member: e.target.value })} data-testid="f-event_cta_member" /></Field>
          <Field label="Event card button — signed out"><Input value={f.event_cta_guest || ""} onChange={(e) => setF({ ...f, event_cta_guest: e.target.value })} data-testid="f-event_cta_guest" /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <UrlUpload label="Host club logo (top card)" value={f.hero_logo_url} onChange={(v) => setF({ ...f, hero_logo_url: v })} testId="hero-logo-upload" />
          <UrlUpload label="Hero background image" value={f.hero_image_url} onChange={(v) => setF({ ...f, hero_image_url: v })} testId="hero-upload" />
        </div>
      </div>
      <div className="grid gap-4 rounded-lg border p-4" data-testid="register-fee-box">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold">/register page fee breakdown (₹5,500 + ₹1,500 F&amp;B coupon)</p>
            <p className="text-xs text-muted-foreground">Edit the amounts and wording, hide the whole card, or remove the ₹5,500 registration line / ₹1,500 F&amp;B coupon line. The total is added up automatically from the lines shown. Use {"{total}"} in the title to show the computed total.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">{f.register_fee_show === false ? "Hidden" : "Shown"}</span>
            <Switch checked={f.register_fee_show !== false} onCheckedChange={(v) => setF({ ...f, register_fee_show: v })} data-testid="fee-show-switch" aria-label="Show fee breakdown" />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Small label above the title"><Input value={f.register_fee_eyebrow ?? "Registration fee"} onChange={(e) => setF({ ...f, register_fee_eyebrow: e.target.value })} data-testid="f-register_fee_eyebrow" /></Field>
          <Field label="Title ({total} = computed total)"><Input value={f.register_fee_title ?? "What your {total} covers"} onChange={(e) => setF({ ...f, register_fee_title: e.target.value })} data-testid="f-register_fee_title" /></Field>
          <Field label="Badge (empty = hidden)"><Input value={f.register_fee_badge ?? "Per rider · 3 days"} onChange={(e) => setF({ ...f, register_fee_badge: e.target.value })} data-testid="f-register_fee_badge" /></Field>
        </div>
        <div className="rounded-md border bg-secondary/40 p-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Registration line (₹5,500)</p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{f.register_fee_reg_show === false ? "Removed" : "Shown"}</span>
              <Switch checked={f.register_fee_reg_show !== false} onCheckedChange={(v) => setF({ ...f, register_fee_reg_show: v })} data-testid="fee-reg-show-switch" aria-label="Show registration fee line" />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Label"><Input value={f.register_fee_reg_label ?? "Registration"} onChange={(e) => setF({ ...f, register_fee_reg_label: e.target.value })} data-testid="f-register_fee_reg_label" /></Field>
            <Field label="Amount (₹)"><Input inputMode="decimal" value={f.register_fee_reg_amount ?? "5,500"} onChange={(e) => setF({ ...f, register_fee_reg_amount: e.target.value })} data-testid="f-register_fee_reg_amount" /></Field>
            <Field label="Description (empty = hidden)"><Input value={f.register_fee_reg_desc ?? "Event registration fee per rider."} onChange={(e) => setF({ ...f, register_fee_reg_desc: e.target.value })} data-testid="f-register_fee_reg_desc" /></Field>
          </div>
        </div>
        <div className="rounded-md border bg-secondary/40 p-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Food &amp; Beverages coupon line (₹1,500)</p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{f.register_fee_coupon_show === false ? "Removed" : "Shown"}</span>
              <Switch checked={f.register_fee_coupon_show !== false} onCheckedChange={(v) => setF({ ...f, register_fee_coupon_show: v })} data-testid="fee-coupon-show-switch" aria-label="Show F&B coupon line" />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Label"><Input value={f.register_fee_coupon_label ?? "Food & Beverages coupon"} onChange={(e) => setF({ ...f, register_fee_coupon_label: e.target.value })} data-testid="f-register_fee_coupon_label" /></Field>
            <Field label="Amount (₹)"><Input inputMode="decimal" value={f.register_fee_coupon_amount ?? "1,500"} onChange={(e) => setF({ ...f, register_fee_coupon_amount: e.target.value })} data-testid="f-register_fee_coupon_amount" /></Field>
            <Field label="Description"><Input value={f.register_fee_coupon_desc ?? "Redeemable on Food & Beverages for 3 days."} onChange={(e) => setF({ ...f, register_fee_coupon_desc: e.target.value })} data-testid="f-register_fee_coupon_desc" /></Field>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Total label"><Input value={f.register_fee_total_label ?? "Total"} onChange={(e) => setF({ ...f, register_fee_total_label: e.target.value })} data-testid="f-register_fee_total_label" /></Field>
          <Field label="Total description (empty = hidden)"><Input value={f.register_fee_total_desc ?? "Registration + F&B coupon."} onChange={(e) => setF({ ...f, register_fee_total_desc: e.target.value })} data-testid="f-register_fee_total_desc" /></Field>
        </div>
        <Field label="Note line at the bottom (empty = hidden)"><Input value={f.register_fee_note ?? "Food & Beverages QR band will be shipped to your club address in advance."} onChange={(e) => setF({ ...f, register_fee_note: e.target.value })} data-testid="f-register_fee_note" /></Field>
      </div>
      <FormGrid spec={[...SITE, ["featured_event_id", "Event featured on home page", "select", events.map((e) => ({ value: e.id, label: e.title }))]]} value={f} onChange={setF} />
      <div className="grid gap-4 sm:grid-cols-2">
        <UrlUpload label="Logo" value={f.logo_url} onChange={(v) => setF({ ...f, logo_url: v })} testId="logo-upload" />
        <UrlUpload label="About section image (home page)" value={f.about_image_path} onChange={(v) => setF({ ...f, about_image_path: v })} testId="about-image-upload" />
      </div>
      <div className="grid gap-4 rounded-lg border p-4" data-testid="showroom-images-box">
        <p className="font-semibold">Home page slides &mdash; images</p>
        <p className="text-xs text-muted-foreground">Replace the picture shown on each slide of the home page showroom. Upload an image and save; leave it empty (or press &ldquo;Use default&rdquo;) to keep the built-in photo.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <UrlUpload label="The Meet" value={f.showroom_meet_image} preview={f.hero_image_url || "/hero.jpg"} onChange={(v) => setF({ ...f, showroom_meet_image: v })} testId="showroom-meet-upload" clearTestId="showroom-meet-clear" onClear={() => {}} />
          <UrlUpload label="The Ride (the road is the host)" value={f.showroom_ride_image} preview="/hero2.jpg" onChange={(v) => setF({ ...f, showroom_ride_image: v })} testId="showroom-ride-upload" clearTestId="showroom-ride-clear" onClear={() => {}} />
          <UrlUpload label="The Pack" value={f.showroom_pack_image} preview="/gallery/8b7892f68fb54e9cbdfec6f17fda0d02.jpg" onChange={(v) => setF({ ...f, showroom_pack_image: v })} testId="showroom-pack-upload" clearTestId="showroom-pack-clear" onClear={() => {}} />
          <UrlUpload label="The Pass" value={f.showroom_pass_image} preview="/gallery/13397fd9811f4fff9c35ada123c21a78.jpg" onChange={(v) => setF({ ...f, showroom_pass_image: v })} testId="showroom-pass-upload" clearTestId="showroom-pass-clear" onClear={() => {}} />
        </div>
      </div>
      <IdentityBrandsEditor value={f.identity_brands} onChange={(v) => setF({ ...f, identity_brands: v })} />
      <VideoSettings f={f} setF={setF} />
      <ThemeSettings f={f} setF={setF} />
      <div className="rounded-lg border p-4 text-sm" data-testid="share-link-card">
        <p className="font-semibold">Link to share on WhatsApp / Facebook</p>
        <p className="mt-1 text-xs text-muted-foreground">Share this link so previews show your SEO title, description and logo. It opens the home page.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2"><code className="rounded bg-secondary px-2 py-1" data-testid="share-link">{`${window.location.origin}/api/share`}</code>
          <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(`${window.location.origin}/api/share`).then(() => toast.success("Link copied"))} data-testid="share-link-copy">Copy</Button></div>
      </div>
      <div className="grid gap-4 rounded-lg border p-4" data-testid="sponsors-content-box">
        <p className="font-semibold">Sponsors page content</p>
        <p className="text-xs text-muted-foreground">Every block of the Sponsors page is editable here. For stat and card fields use one entry per line; within a line separate main text and label with a pipe ( | ). Leave a field empty to show its default.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Hero title (part before and after | stacked)"><Input value={f.sponsor_hero_title || ""} onChange={(e) => setF({ ...f, sponsor_hero_title: e.target.value })} placeholder="Fuel the Ride|Own the Spotlight" data-testid="sponsor-hero-title" /></Field>
          <Field label="Hero subtitle"><Input value={f.sponsor_hero_subtitle || ""} onChange={(e) => setF({ ...f, sponsor_hero_subtitle: e.target.value })} data-testid="sponsor-hero-subtitle" /></Field>
        </div>
        <Field label="Hero stat tiles (one per line: number | label)"><textarea className="min-h-[80px] w-full rounded-md border bg-background p-3 font-mono text-sm" value={f.sponsor_hero_stats || ""} onChange={(e) => setF({ ...f, sponsor_hero_stats: e.target.value })} placeholder={"30,000+ | Riders\n550+ | Clubs"} data-testid="sponsor-hero-stats" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="“Brand effect” section title"><Input value={f.sponsor_effect_title || ""} onChange={(e) => setF({ ...f, sponsor_effect_title: e.target.value })} data-testid="sponsor-effect-title" /></Field>
          <Field label="Reach columns (one per line: title | item | item…)"><textarea className="min-h-[80px] w-full rounded-md border bg-background p-3 font-mono text-sm" value={f.sponsor_reach || ""} onChange={(e) => setF({ ...f, sponsor_reach: e.target.value })} placeholder={"Media Reach | Facebook | Instagram"} data-testid="sponsor-reach" /></Field>
        </div>
        <Field label="“Brand effect” paragraph"><textarea className="min-h-[72px] w-full rounded-md border bg-background p-3 text-sm" value={f.sponsor_effect_text || ""} onChange={(e) => setF({ ...f, sponsor_effect_text: e.target.value })} data-testid="sponsor-effect-text" /></Field>
        <Field label="Brand effect stat tiles (one per line: number | label)"><textarea className="min-h-[80px] w-full rounded-md border bg-background p-3 font-mono text-sm" value={f.sponsor_effect_stats || ""} onChange={(e) => setF({ ...f, sponsor_effect_stats: e.target.value })} placeholder={"10+ | Days\n30k+ | Riders"} data-testid="sponsor-effect-stats" /></Field>
        <Field label="Partner cards (one per line: title | description)"><textarea className="min-h-[80px] w-full rounded-md border bg-background p-3 font-mono text-sm" value={f.sponsor_cards || ""} onChange={(e) => setF({ ...f, sponsor_cards: e.target.value })} placeholder={"Tailor-Made | Custom packages built around your brand goals."} data-testid="sponsor-cards" /></Field>
        <Field label="Brand fit tags (one per line)"><textarea className="min-h-[72px] w-full rounded-md border bg-background p-3 text-sm" value={f.sponsor_brand_fit || ""} onChange={(e) => setF({ ...f, sponsor_brand_fit: e.target.value })} placeholder={"Riding Gear\nMotorcycles"} data-testid="sponsor-brand-fit" /></Field>
        <Field label="Enquiry section text"><textarea className="min-h-[72px] w-full rounded-md border bg-background p-3 text-sm" value={f.sponsor_enquiry_text || ""} onChange={(e) => setF({ ...f, sponsor_enquiry_text: e.target.value })} data-testid="sponsor-enquiry-text" /></Field>
      </div>
      <div className="grid gap-4 rounded-lg border p-4" data-testid="sponsors-extra-box">
        <p className="font-semibold">Sponsors page — all remaining text</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Hero eyebrow"><Input value={f.sponsor_hero_eyebrow || ""} onChange={(e) => setF({ ...f, sponsor_hero_eyebrow: e.target.value })} data-testid="sponsor-hero-eyebrow" /></Field>
          <Field label="Brand-effect eyebrow"><Input value={f.sponsor_effect_eyebrow || ""} onChange={(e) => setF({ ...f, sponsor_effect_eyebrow: e.target.value })} /></Field>
          <Field label="Primary button label"><Input value={f.sponsor_cta_primary || ""} onChange={(e) => setF({ ...f, sponsor_cta_primary: e.target.value })} /></Field>
          <Field label="Secondary button label"><Input value={f.sponsor_cta_secondary || ""} onChange={(e) => setF({ ...f, sponsor_cta_secondary: e.target.value })} /></Field>
          <Field label="Partner-cards eyebrow"><Input value={f.sponsor_cards_eyebrow || ""} onChange={(e) => setF({ ...f, sponsor_cards_eyebrow: e.target.value })} /></Field>
          <Field label="Partner-cards title"><Input value={f.sponsor_cards_title || ""} onChange={(e) => setF({ ...f, sponsor_cards_title: e.target.value })} /></Field>
          <Field label="Why-sponsor eyebrow"><Input value={f.sponsor_why_eyebrow || ""} onChange={(e) => setF({ ...f, sponsor_why_eyebrow: e.target.value })} /></Field>
          <Field label="Why-sponsor title"><Input value={f.sponsor_why_title || ""} onChange={(e) => setF({ ...f, sponsor_why_title: e.target.value })} /></Field>
        </div>
        <Field label="Why sponsor cards (one per line: title | description)"><textarea className="min-h-[110px] w-full rounded-md border bg-background p-3 font-mono text-sm" value={f.sponsor_why || ""} onChange={(e) => setF({ ...f, sponsor_why: e.target.value })} data-testid="sponsor-why" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Categories eyebrow"><Input value={f.sponsor_cat_eyebrow || ""} onChange={(e) => setF({ ...f, sponsor_cat_eyebrow: e.target.value })} /></Field>
          <Field label="Categories title"><Input value={f.sponsor_cat_title || ""} onChange={(e) => setF({ ...f, sponsor_cat_title: e.target.value })} /></Field>
        </div>
        <Field label="Sponsorship categories (one per line: name | positions | point | point…)"><textarea className="min-h-[110px] w-full rounded-md border bg-background p-3 font-mono text-sm" value={f.sponsor_categories || ""} onChange={(e) => setF({ ...f, sponsor_categories: e.target.value })} data-testid="sponsor-categories" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Additional opportunities title"><Input value={f.sponsor_extra_title || ""} onChange={(e) => setF({ ...f, sponsor_extra_title: e.target.value })} /></Field>
          <Field label="Form interest options (one per line)"><textarea className="min-h-[80px] w-full rounded-md border bg-background p-3 text-sm" value={f.sponsor_interests || ""} onChange={(e) => setF({ ...f, sponsor_interests: e.target.value })} /></Field>
        </div>
        <Field label="Additional opportunities (one per line: title | description)"><textarea className="min-h-[80px] w-full rounded-md border bg-background p-3 font-mono text-sm" value={f.sponsor_extras || ""} onChange={(e) => setF({ ...f, sponsor_extras: e.target.value })} data-testid="sponsor-extras" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Reach section eyebrow"><Input value={f.sponsor_reach_eyebrow || ""} onChange={(e) => setF({ ...f, sponsor_reach_eyebrow: e.target.value })} /></Field>
          <Field label="Reach section title"><Input value={f.sponsor_reach_title || ""} onChange={(e) => setF({ ...f, sponsor_reach_title: e.target.value })} /></Field>
          <Field label="Brand-fit title"><Input value={f.sponsor_brandfit_title || ""} onChange={(e) => setF({ ...f, sponsor_brandfit_title: e.target.value })} /></Field>
          <Field label="Enquiry eyebrow"><Input value={f.sponsor_enquiry_eyebrow || ""} onChange={(e) => setF({ ...f, sponsor_enquiry_eyebrow: e.target.value })} /></Field>
          <Field label="Enquiry title"><Input value={f.sponsor_enquiry_title || ""} onChange={(e) => setF({ ...f, sponsor_enquiry_title: e.target.value })} /></Field>
          <Field label="Enquiry location line"><Input value={f.sponsor_enquiry_location || ""} onChange={(e) => setF({ ...f, sponsor_enquiry_location: e.target.value })} /></Field>
          <Field label="Help line before the Help link"><Input value={f.sponsor_enquiry_help || ""} onChange={(e) => setF({ ...f, sponsor_enquiry_help: e.target.value })} /></Field>
          <Field label="Form title"><Input value={f.sponsor_form_title || ""} onChange={(e) => setF({ ...f, sponsor_form_title: e.target.value })} /></Field>
          <Field label="Form subtitle"><Input value={f.sponsor_form_subtitle || ""} onChange={(e) => setF({ ...f, sponsor_form_subtitle: e.target.value })} /></Field>
          <Field label="Sent confirmation message"><Input value={f.sponsor_sent_text || ""} onChange={(e) => setF({ ...f, sponsor_sent_text: e.target.value })} /></Field>
        </div>
      </div>
      <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground" data-testid="templates-moved-note">
        Email and payment confirmation templates live in the admin sidebar under <span className="font-medium text-foreground">Templates</span>, where you can edit them with a live preview.
      </div>
      <div className="grid gap-4 rounded-lg border p-4" data-testid="extra-countries-box">
        <p className="font-semibold">Countries riders can pick</p>
        <p className="text-xs text-muted-foreground">One per line: 2-letter code | name — for example <code>NP | Nepal</code>, <code>BT | Bhutan</code>, <code>LK | Sri Lanka</code>. All standard countries are already listed; entries here add new ones or rename them. They appear in the Country dropdown in signup and profile.</p>
        <textarea className="min-h-[96px] w-full rounded-md border bg-background p-3 font-mono text-sm" value={f.extra_countries || ""} onChange={(e) => setF({ ...f, extra_countries: e.target.value })} placeholder={"NP | Nepal\nBT | Bhutan"} data-testid="extra-countries-input" />
      </div>
      <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2" data-testid="footer-cta-fields">
        <p className="font-semibold sm:col-span-2">Footer banner (bottom of every page: “Ride into Northeast Riders Meet 2027”)</p>
        <Field label="Banner title"><Input value={f.footer_cta_title || ""} onChange={(e) => setF({ ...f, footer_cta_title: e.target.value })} placeholder="Leave empty to use: Ride into <event title>" data-testid="footer-cta-title" /></Field>
        <Field label="Banner button text"><Input value={f.footer_cta_button || ""} onChange={(e) => setF({ ...f, footer_cta_button: e.target.value })} placeholder="Register now" data-testid="footer-cta-button" /></Field>
        <Field label="Banner subtitle (venue · date · host club)"><Input value={f.footer_cta_subtitle || ""} onChange={(e) => setF({ ...f, footer_cta_subtitle: e.target.value })} placeholder="Leave empty to use the event's venue, date and host club" data-testid="footer-cta-subtitle" /></Field>
      </div>
      <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
        <p className="font-semibold sm:col-span-2">Emails sent by the app (SOS alerts, password reset codes)</p>
        <Field label="Sender name"><Input value={f.email_from_name || ""} onChange={(e) => setF({ ...f, email_from_name: e.target.value })} placeholder="North East Riders Meet" data-testid="email-from-name" /></Field>
        <Field label="Reply-to email (replies go here)"><Input type="email" value={f.email_reply_to || ""} onChange={(e) => setF({ ...f, email_reply_to: e.target.value })} placeholder="team@nerm.online" data-testid="email-reply-to" /></Field>
        <p className="text-xs text-muted-foreground sm:col-span-2">Emails are sent only from the connected Gmail account with this sender name (connected Gmail or the Gmail app password – see Email outbox).</p>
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

function GalleryCms() {
  const [items, setItems] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api.get("/admin/gallery").then((r) => setItems(r.data)), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    try {
      const body = { ...edit, sort: Number(edit.sort) || 0 };
      await (edit.id ? api.put(`/admin/gallery/${edit.id}`, body) : api.post("/admin/gallery", body));
      toast.success("Gallery item saved"); setEdit(null); load();
    } catch (e) { toast.error(errMsg(e)); }
  };
  const pick = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try { const rec = await uploadFile(f, "site_asset"); setEdit((x) => ({ ...x, media_path: publicFile(rec.storage_path) })); toast.success("Uploaded"); } catch (err) { toast.error(errMsg(err)); }
  };
  if (!items) return <Spinner />;
  if (edit) return (
    <div className="space-y-4" data-testid="gallery-editor">
      <FormGrid value={edit} onChange={setEdit} spec={[["title", "Title"], ["caption", "Caption", "textarea"], ["date", "Date label (e.g. 27 Jul 2026)"],
        ["media_type", "Media type (image or video)"], ["published", "Published", "switch"], ["sort", "Order", "number"]]} />
      <Field label="Media path or URL">
        <div className="flex flex-wrap items-center gap-3">
          {edit.media_path && edit.media_path.startsWith("/") && !edit.media_path.endsWith(".mp4") && <img src={edit.media_path} alt="" className="h-16 w-24 rounded border object-cover" />}
          <input value={edit.media_path || ""} onChange={(e) => setEdit({ ...edit, media_path: e.target.value })} className="min-w-[240px] flex-1 rounded-md border px-3 py-2 text-sm" placeholder="/gallery/photo.jpg or https://…" data-testid="gallery-media-path" />
          <label className="cursor-pointer rounded-md border border-dashed px-3 py-2 text-sm hover:bg-secondary" data-testid="gallery-media-upload">Upload image<input type="file" accept="image/*" className="hidden" onChange={pick} /></label>
        </div>
      </Field>
      <div className="flex gap-2"><Button onClick={save} data-testid="gallery-save">Save item</Button><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
        {edit.id && <Button variant="ghost" className="text-destructive" onClick={async () => { await api.delete(`/admin/gallery/${edit.id}`); setEdit(null); load(); }} data-testid="gallery-delete">Delete</Button>}</div>
    </div>
  );
  return (
    <div>
      <Button className="mb-3" onClick={() => setEdit({ title: "", caption: "", date: "", media_type: "image", media_path: "", published: true, sort: items.length })} data-testid="gallery-add"><Plus className="mr-1 h-4 w-4" />New gallery item</Button>
      <div className="divide-y rounded-lg border">
        {items.map((it) => (
          <button key={it.id} onClick={() => setEdit(it)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-secondary/60" data-testid={`gallery-row-${it.id}`}>
            <span><b>{it.title}</b><span className="block text-xs text-muted-foreground">{it.date} · {it.media_type}</span></span>
            <span className="text-xs text-muted-foreground">{it.published ? "Published" : "Hidden"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function SponsorLeads() {
  const [leads, setLeads] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.get("/admin/sponsor-leads").then((r) => setLeads(r.data)).catch((e) => setErr(errMsg(e))); }, []);
  if (err) return <p className="text-sm text-destructive">{err}</p>;
  if (!leads) return <Spinner />;
  if (!leads.length) return <Empty title="No sponsor enquiries yet" text="Enquiries from the Sponsors page will appear here." />;
  return (
    <div className="space-y-3" data-testid="sponsor-leads">
      {leads.map((l) => (
        <div key={l.id} className="rounded-lg border p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b>{l.company_name}</b>
            <span className="text-xs text-muted-foreground">{fmtDate(l.created_at)}</span>
          </div>
          <p className="mt-1 text-muted-foreground">{l.contact_person} · {l.email} · {l.phone}</p>
          <p className="mt-1"><span className="font-medium">{l.interest}</span>{l.website ? ` · ${l.website}` : ""}</p>
          {l.message && <p className="mt-2 whitespace-pre-wrap">{l.message}</p>}
        </div>
      ))}
    </div>
  );
}

export default function AdminContent() {
  return (
    <div>
      <PageHeader title="Site content & help" sub="Edit the home page, contact details, logo, gallery, sponsor enquiries, help guides and FAQs." />
      <Tabs defaultValue="site">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 sm:inline-flex sm:h-9 sm:w-auto sm:flex-nowrap"><TabsTrigger value="site" data-testid="content-tab-site">Site content</TabsTrigger><TabsTrigger value="help" data-testid="content-tab-help">Help & FAQs</TabsTrigger><TabsTrigger value="gallery" data-testid="content-tab-gallery">Gallery</TabsTrigger><TabsTrigger value="sponsors" data-testid="content-tab-sponsors">Sponsor leads</TabsTrigger></TabsList>
        <div className="mt-4 rounded-lg border bg-card p-4 sm:p-6">
          <TabsContent value="site" className="mt-0"><SiteSettings /></TabsContent>
          <TabsContent value="help" className="mt-0"><HelpCms /></TabsContent>
          <TabsContent value="gallery" className="mt-0"><GalleryCms /></TabsContent>
          <TabsContent value="sponsors" className="mt-0"><SponsorLeads /></TabsContent>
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
