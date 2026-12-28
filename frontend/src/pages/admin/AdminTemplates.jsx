import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Eye, Palette, RefreshCw, RotateCcw, Save, Send } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { Field, PageHeader, Spinner } from "@/components/common";
import PaymentConfirmedView from "@/components/PaymentConfirmedView";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdmin } from "./AdminLayout";
import { CONFIRMED_DEFAULTS, EMAIL_TPL_DEFAULTS } from "@/lib/templateDefaults";

const ALL_DEFAULTS = { ...EMAIL_TPL_DEFAULTS, ...CONFIRMED_DEFAULTS };
const HEX = /^#[0-9a-fA-F]{6}$/;

const SAMPLE_BOOKING = {
  id: "sample",
  receipt_no: "NERM-24A9K2",
  payment: { amount: 2499, utr: "UTR2027261234567" },
  registrations: [
    { id: "r1", rider_name: "Ananya Sharma", rider_code: "NEM-2027-1042", code: "NEM-1042", package_name: "Rider Pass", status: "verified" },
    { id: "r2", rider_name: "Rohit Das", rider_code: "NEM-2027-1043", code: "NEM-1043", package_name: "Pillion Pass", status: "pending" },
  ],
};

const fillDefaults = (data, keys) => {
  const out = { ...data };
  for (const k of keys) if (!String(out[k] ?? "").trim()) out[k] = ALL_DEFAULTS[k];
  return out;
};

const shrinkSvg = "data:image/svg+xml;utf8," + encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='480' height='520'><rect width='100%' height='100%' fill='#f4ece1'/><text x='50%' y='48%' text-anchor='middle' font-family='Arial' font-size='20' fill='#8a6a4f'>Composing preview…</text></svg>",
);

const Segmented = ({ value, onChange, options }) => (
  <div className="inline-flex rounded-lg border bg-secondary/50 p-0.5" role="group">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        onClick={() => onChange(o.value)}
        aria-pressed={value === o.value}
        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${value === o.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
      >
        {o.label}
      </button>
    ))}
  </div>
);

export default function AdminTemplates() {
  const { loadSite } = useAdmin();
  const [f, setF] = useState(null);
  const [loadErr, setLoadErr] = useState(null);
  const [saving, setSaving] = useState(false);
  const [kind, setKind] = useState("registration");
  const [preview, setPreview] = useState({ html: "", subject: "", loading: false, err: null });
  const [previewKey, setPreviewKey] = useState(0);
  const reqRef = useRef(0);

  const load = useCallback(() => {
    setLoadErr(null);
    api.get("/admin/settings")
      .then((r) => setF(fillDefaults(r.data, Object.keys(ALL_DEFAULTS))))
      .catch((e) => setLoadErr(errMsg(e)));
  }, []);

  useEffect(() => { load(); }, [load]);

  const emailKey = f ? JSON.stringify([kind, ...Object.keys(EMAIL_TPL_DEFAULTS).map((k) => f[k])]) : "";

  useEffect(() => {
    if (!f) return;
    const body = { kind };
    for (const k of Object.keys(EMAIL_TPL_DEFAULTS)) body[k] = f[k];
    const seq = ++reqRef.current;
    setPreview((p) => ({ ...p, loading: true, err: null }));
    const timer = setTimeout(() => {
      api.post("/admin/templates/preview", body)
        .then((r) => { if (seq === reqRef.current) setPreview({ html: r.data.html, subject: r.data.subject, loading: false, err: null }); })
        .catch((e) => { if (seq === reqRef.current) setPreview((p) => ({ ...p, loading: false, err: errMsg(e) })); });
    }, 280);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailKey, previewKey]);

  if (loadErr) {
    return (
      <div>
        <PageHeader title="Templates" sub="Edit the rider email and the payment confirmation page with a live preview." />
        <div className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm" role="alert" data-testid="templates-error">
          <p className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4 text-destructive" /> Could not load templates: {loadErr}</p>
          <Button variant="outline" size="sm" onClick={load}><RefreshCw className="h-4 w-4" /> Try again</Button>
        </div>
      </div>
    );
  }
  if (!f) return <Spinner label="Loading templates…" />;

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    if (!HEX.test(String(f.email_tpl_accent || "").trim())) {
      toast.error("Accent colour must look like #b5532f");
      return;
    }
    setSaving(true);
    try {
      const saved = await api.put("/admin/settings", f).then((r) => r.data);
      setF(fillDefaults(saved, Object.keys(ALL_DEFAULTS)));
      loadSite();
      setPreviewKey((n) => n + 1);
      toast.success("Templates saved");
    } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };

  const resetTab = (defaults) => {
    setF({ ...f, ...defaults });
    toast.message("Template reset — click Save template to apply");
  };

  const accentOk = HEX.test(String(f.email_tpl_accent || "").trim());
  const confirmedForPreview = Object.fromEntries(Object.entries(CONFIRMED_DEFAULTS).map(([k, d]) => [k, String(f[k] ?? "").trim() ? f[k] : d]));

  return (
    <div data-testid="admin-templates">
      <PageHeader title="Templates" sub="Design the rider email and the payment confirmation page. Changes preview live; click Save template to publish.">
        <Button onClick={save} disabled={saving || !accentOk} data-testid="templates-save-button">
          <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save template"}
        </Button>
      </PageHeader>

      <Tabs defaultValue="email" data-testid="templates-tabs">
        <TabsList className="mb-5">
          <TabsTrigger value="email" data-testid="templates-tab-email"><Send className="mr-1.5 h-4 w-4" /> Email template</TabsTrigger>
          <TabsTrigger value="payment" data-testid="templates-tab-payment"><Palette className="mr-1.5 h-4 w-4" /> Payment confirmation</TabsTrigger>
        </TabsList>

        <TabsContent value="email">
          <div className="grid gap-6 xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
            <section className="space-y-4 rounded-2xl border bg-card p-5" aria-label="Email template settings">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">Email design</p>
                <Button variant="ghost" size="sm" onClick={() => resetTab(EMAIL_TPL_DEFAULTS)} data-testid="templates-reset-email">
                  <RotateCcw className="h-3.5 w-3.5" /> Reset
                </Button>
              </div>
              <Field label="Registration confirmed — subject line" htmlFor="tpl-subject">
                <Input id="tpl-subject" value={f.email_tpl_subject} onChange={set("email_tpl_subject")} data-testid="tpl-email-subject" />
              </Field>
              <Field label="Payment verified — subject line" htmlFor="tpl-payment-subject">
                <Input id="tpl-payment-subject" value={f.email_tpl_payment_subject} onChange={set("email_tpl_payment_subject")} data-testid="tpl-email-payment-subject" />
              </Field>
              <div className="h-px bg-border" />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Header wordmark" htmlFor="tpl-brand">
                  <Input id="tpl-brand" value={f.email_tpl_brand} onChange={set("email_tpl_brand")} data-testid="tpl-email-brand" />
                </Field>
                <Field label="Header tagline" htmlFor="tpl-tagline">
                  <Input id="tpl-tagline" value={f.email_tpl_tagline} onChange={set("email_tpl_tagline")} data-testid="tpl-email-tagline" />
                </Field>
              </div>
              <Field label="Badge line above the heading" htmlFor="tpl-badge">
                <Input id="tpl-badge" value={f.email_tpl_badge} onChange={set("email_tpl_badge")} data-testid="tpl-email-badge" />
              </Field>
              <Field label="Accent colour" htmlFor="tpl-accent" hint={accentOk ? "Used for the check badge, heading accent, panel and button." : "Use a 6-digit hex colour like #b5532f."}>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Pick accent colour"
                    value={accentOk ? f.email_tpl_accent : "#b5532f"}
                    onChange={set("email_tpl_accent")}
                    className="h-9 w-11 cursor-pointer rounded-md border bg-background p-1"
                  />
                  <Input id="tpl-accent" value={f.email_tpl_accent} onChange={set("email_tpl_accent")} className={accentOk ? "" : "border-destructive"} data-testid="tpl-email-accent" />
                </div>
              </Field>
              <div className="h-px bg-border" />
              <Field label="Greeting" htmlFor="tpl-greeting" hint="Placeholders: {name}, {heading}">
                <Input id="tpl-greeting" value={f.email_tpl_greeting} onChange={set("email_tpl_greeting")} data-testid="tpl-email-greeting" />
              </Field>
              <Field label="Note under the button" htmlFor="tpl-intro">
                <Textarea id="tpl-intro" rows={3} value={f.email_tpl_intro} onChange={set("email_tpl_intro")} data-testid="tpl-email-intro" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Button label" htmlFor="tpl-cta-label">
                  <Input id="tpl-cta-label" value={f.email_tpl_cta_label} onChange={set("email_tpl_cta_label")} data-testid="tpl-email-cta-label" />
                </Field>
                <Field label="Button link" htmlFor="tpl-cta-url" hint="Placeholder: {site_url}">
                  <Input id="tpl-cta-url" value={f.email_tpl_cta_url} onChange={set("email_tpl_cta_url")} data-testid="tpl-email-cta-url" />
                </Field>
              </div>
              <Field label="Footer line" htmlFor="tpl-footer" hint="Placeholders: {from_name}">
                <Textarea id="tpl-footer" rows={2} value={f.email_tpl_footer} onChange={set("email_tpl_footer")} data-testid="tpl-email-footer" />
              </Field>
            </section>

            <section className="xl:sticky xl:top-6 xl:self-start" aria-label="Email live preview">
              <div className="rounded-2xl border bg-card p-3 sm:p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="flex items-center gap-2 text-sm font-semibold"><Eye className="h-4 w-4 text-primary" /> Live preview</p>
                  <Segmented
                    value={kind}
                    onChange={setKind}
                    options={[
                      { value: "registration", label: "Registration confirmed" },
                      { value: "payment", label: "Payment verified" },
                    ]}
                  />
                </div>
                <div className="mb-3 rounded-lg border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                  <span className="font-semibold uppercase tracking-wider text-[10px]">Subject</span>
                  <p className="mt-0.5 truncate text-sm font-medium text-foreground">{preview.subject || f[kind === "payment" ? "email_tpl_payment_subject" : "email_tpl_subject"]}</p>
                </div>
                <div className="relative overflow-hidden rounded-xl border bg-[#f4ece1]">
                  {preview.loading && !preview.html && (
                    <div className="flex h-[520px] items-center justify-center text-sm text-muted-foreground"><RefreshCw className="mr-2 h-4 w-4 animate-spin" /> Rendering preview…</div>
                  )}
                  {preview.err ? (
                    <div className="flex h-[300px] flex-col items-center justify-center gap-3 p-6 text-center text-sm" role="alert">
                      <p className="flex items-center gap-2 text-destructive"><AlertTriangle className="h-4 w-4" /> Preview failed: {preview.err}</p>
                      <Button size="sm" variant="outline" onClick={() => setPreviewKey((n) => n + 1)}><RefreshCw className="h-3.5 w-3.5" /> Retry</Button>
                    </div>
                  ) : (
                    <iframe
                      key={kind}
                      title="Email live preview"
                      srcDoc={preview.html || shrinkSvg}
                      sandbox=""
                      className="h-[600px] w-full border-0 bg-[#f4ece1]"
                      data-testid="email-preview-frame"
                    />
                  )}
                  {preview.loading && preview.html && (
                    <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full border bg-card/95 px-2.5 py-1 text-[11px] font-medium text-muted-foreground shadow-sm">
                      <RefreshCw className="h-3 w-3 animate-spin" /> Updating
                    </span>
                  )}
                </div>
                <p className="mt-3 text-xs text-muted-foreground">This is the real HTML sent to riders, rendered on a sample rider. Links in the preview are disabled.</p>
              </div>
            </section>
          </div>
        </TabsContent>

        <TabsContent value="payment">
          <div className="grid gap-6 xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
            <section className="space-y-4 rounded-2xl border bg-card p-5" aria-label="Payment confirmation settings">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">Confirmation page</p>
                <Button variant="ghost" size="sm" onClick={() => resetTab(CONFIRMED_DEFAULTS)} data-testid="templates-reset-payment">
                  <RotateCcw className="h-3.5 w-3.5" /> Reset
                </Button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Eyebrow" htmlFor="cf-eyebrow">
                  <Input id="cf-eyebrow" value={f.confirmed_eyebrow} onChange={set("confirmed_eyebrow")} data-testid="tpl-confirmed-eyebrow" />
                </Field>
                <Field label="Title" htmlFor="cf-title">
                  <Input id="cf-title" value={f.confirmed_title} onChange={set("confirmed_title")} data-testid="tpl-confirmed-title" />
                </Field>
              </div>
              <Field label="Subtitle" htmlFor="cf-subtitle" hint="Placeholder: {amount} — shown as (₹2,499)">
                <Input id="cf-subtitle" value={f.confirmed_subtitle} onChange={set("confirmed_subtitle")} data-testid="tpl-confirmed-subtitle" />
              </Field>
              <Field label="“What happens next” steps — one per line" htmlFor="cf-steps">
                <Textarea id="cf-steps" rows={4} value={f.confirmed_steps} onChange={set("confirmed_steps")} data-testid="tpl-confirmed-steps" />
              </Field>
              <Field label="Help note" htmlFor="cf-help">
                <Textarea id="cf-help" rows={2} value={f.confirmed_help_text} onChange={set("confirmed_help_text")} data-testid="tpl-confirmed-help" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Primary button" htmlFor="cf-primary">
                  <Input id="cf-primary" value={f.confirmed_primary_cta} onChange={set("confirmed_primary_cta")} data-testid="tpl-confirmed-primary" />
                </Field>
                <Field label="Secondary button" htmlFor="cf-secondary">
                  <Input id="cf-secondary" value={f.confirmed_secondary_cta} onChange={set("confirmed_secondary_cta")} data-testid="tpl-confirmed-secondary" />
                </Field>
              </div>
              <Field label="Footer line" htmlFor="cf-footer">
                <Input id="cf-footer" value={f.confirmed_footer} onChange={set("confirmed_footer")} data-testid="tpl-confirmed-footer" />
              </Field>
            </section>

            <section className="xl:sticky xl:top-6 xl:self-start" aria-label="Payment confirmation live preview">
              <div className="rounded-2xl border bg-card p-3 sm:p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-sm font-semibold"><Eye className="h-4 w-4 text-primary" /> Live preview</p>
                  <span className="rounded-full border bg-secondary/50 px-2.5 py-1 text-[11px] text-muted-foreground">Sample booking · 2 riders · ₹2,499</span>
                </div>
                <div className="overflow-hidden rounded-xl border bg-background" data-testid="payment-preview-frame">
                  <PaymentConfirmedView settings={confirmedForPreview} booking={SAMPLE_BOOKING} preview />
                </div>
                <p className="mt-3 text-xs text-muted-foreground">Shown to a rider right after an online payment is captured. Buttons are inactive in preview.</p>
              </div>
            </section>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
