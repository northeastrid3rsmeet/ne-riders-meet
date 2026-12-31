import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { api, STATUS, useFileUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const TONES = {
  ok: "bg-[#edf7ed] text-[#1e4620] border-[#cfe5cf]",
  warn: "bg-[#fffbeb] text-[#854d0e] border-[#f5e1a4]",
  info: "bg-[#eff6ff] text-[#1e40af] border-[#cfe0fb]",
  bad: "bg-[#fef2f2] text-[#991b1b] border-[#f6cccc]",
  neutral: "bg-secondary text-muted-foreground border-border",
};

export const StatusPill = ({ status, testId }) => {
  const [label, tone] = STATUS[status] || [status, "neutral"];
  return (
    <span data-testid={testId} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {label}
    </span>
  );
};

export const Spinner = ({ label = "Loading…" }) => (
  <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground" data-testid="loading-indicator">
    <Loader2 className="h-5 w-5 animate-spin text-primary" /> {label}
  </div>
);

export const Empty = ({ title, text, action }) => (
  <div className="rounded-[18px] border border-dashed border-[rgba(90,13,16,0.28)] bg-card px-6 py-12 text-center" data-testid="empty-state">
    <div className="mx-auto mb-4 h-[3px] w-12 bg-[#b3161d]" />
    <p className="font-serif-editorial text-2xl text-[#8c0f15]">{title}</p>
    {text && <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{text}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const PageHeader = ({ title, sub, children }) => (
  <div className="ed-pagehead mb-7" data-testid="page-header">
    <div>
      <p className="ed-pagehead__eyebrow">North East Riders Meet</p>
      <h1 className="ed-pagehead__title" data-testid="page-title">{title}</h1>
      <span className="ed-pagehead__rule" />
      {sub && <p className="ed-pagehead__sub">{sub}</p>}
    </div>
    {children && <div className="flex flex-wrap gap-2">{children}</div>}
  </div>
);

export const Logo = ({ className = "h-10" }) => {
  const { site } = useAuth();
  return <img src={site?.settings?.logo_url} alt="North East Riders Meet" className={`${className} w-auto object-contain`} />;
};

export const FileImage = ({ path, alt = "", className = "", fallback = null }) => {
  const url = useFileUrl(path);
  if (!url) return fallback;
  return <img src={url} alt={alt} className={className} />;
};

export const Initials = ({ name = "", className = "" }) => (
  <div className={`flex items-center justify-center rounded-full bg-[var(--chocolate)] font-semibold text-[var(--mustard)] ${className}`}>
    {name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
  </div>
);

export const Avatar = ({ path, name, className = "h-12 w-12" }) => (
  <FileImage path={path} alt={name} className={`${className} rounded-full object-cover`}
    fallback={<Initials name={name} className={className} />} />
);

export const Field = ({ label, children, hint, id }) => (
  <div className="space-y-1.5">
    <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</Label>
    {children}
    {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
);

export function Captcha({ onChange, reloadKey }) {
  const [cap, setCap] = useState(null);
  const [answer, setAnswer] = useState("");
  const [mode, setMode] = useState("image");
  const load = useCallback(async () => {
    setAnswer("");
    try {
      const r = await api.get("/auth/captcha", { params: { mode } });
      setCap(r.data);
    } catch (e) {
      setCap(null);
    }
  }, [mode]);
  useEffect(() => { load(); }, [load, reloadKey]);
  useEffect(() => { onChange({ captcha_id: cap?.captcha_id, captcha_answer: answer }); }, [cap, answer, onChange]);
  if (mode === "text") return (
    <div className="space-y-1.5">
      <Label htmlFor="cap-text" className="text-sm font-medium" data-testid="captcha-question">{cap?.question || "Loading question…"}</Label>
      <Input id="cap-text" inputMode="numeric" value={answer} onChange={(e) => setAnswer(e.target.value.replace(/\D/g, ""))} maxLength={2} autoComplete="off" data-testid="captcha-input" required />
      <button type="button" onClick={() => setMode("image")} className="text-xs text-primary underline" data-testid="captcha-mode-image">Use the picture check instead</button>
    </div>
  );
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-muted-foreground">Type the characters you see</Label>
      <div className="flex items-center gap-2">
        <div className="h-[60px] w-[180px] shrink-0 overflow-hidden rounded-md border bg-secondary">
          {cap?.image && <img src={cap.image} alt="Picture check. If you can't see it, use the text question option below." data-testid="captcha-image" />}
        </div>
        <button type="button" onClick={load} aria-label="New captcha" data-testid="captcha-refresh"
          className="rounded-md border p-2 text-muted-foreground transition-colors hover:bg-secondary">
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>
      <Input value={answer} onChange={(e) => setAnswer(e.target.value.toUpperCase())} maxLength={5} aria-label="Picture check characters"
        placeholder="Captcha" autoComplete="off" className="tracking-[0.3em]" data-testid="captcha-input" required />
      <button type="button" onClick={() => setMode("text")} className="text-xs text-primary underline" data-testid="captcha-mode-text">Can't see the picture? Answer a simple text question instead</button>
    </div>
  );
}

export const Stat = ({ label, value, testId }) => (
  <div className="min-w-0 px-4 py-3" data-testid={testId}>
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className="tnum mt-1 text-2xl font-semibold">{value}</p>
  </div>
);
