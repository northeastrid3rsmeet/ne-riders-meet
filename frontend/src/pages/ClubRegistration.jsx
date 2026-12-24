import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { api, errMsg, fmtDate, publicFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Captcha, Empty, Field, PageHeader, Spinner } from "@/components/common";
import { ImageUpload } from "@/pages/admin/AdminEvents";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const BLANK = { name: "", logo_path: "", email: "", whatsapp: "", president_name: "", state_id: "", city: "" };
const TONE = { pending: "bg-[#fffbeb] text-[#854d0e]", active: "bg-[#edf7ed] text-[#1e4620]", declined: "bg-[#fef2f2] text-[#991b1b]" };

const SEL = "h-10 w-full rounded-md border bg-background px-3 text-sm";

function GuestClubForm({ states }) {
  const [f, setF] = useState(BLANK);
  const [logo, setLogo] = useState(null);
  const [cap, setCap] = useState({});
  const [reload, setReload] = useState(0);
  const [step, setStep] = useState(1);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const onCap = useCallback((c) => setCap(c), []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const sendCode = async (e) => {
    e.preventDefault();
    if (!logo) { toast.error("Please add the club logo"); return; }
    setBusy(true);
    try { const r = await api.post("/clubs/register/code", { email: f.email, ...cap }); toast.success(r.data.message); setStep(2); }
    catch (err) { toast.error(errMsg(err)); setReload((x) => x + 1); } finally { setBusy(false); }
  };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    const fd = new FormData();
    ["name", "email", "whatsapp", "president_name", "state_id"].forEach((k) => fd.append(k, f[k]));
    fd.append("email_code", code); fd.append("logo", logo);
    try { await api.post("/clubs/register/guest", fd); setStep(3); }
    catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  if (step === 3) return <Empty title="Club submitted for approval" text={`NEAR affiliated clubs or the NERM website moderator will review ${f.name}. Once approved, the club admin can log in with a code sent to ${f.email} (Log in → Club admin).`} />;
  if (step === 2) return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border bg-card p-5" data-testid="rc-code-form">
      <Field label={`6-digit code sent to ${f.email}`}><Input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required className="tnum text-center text-xl tracking-[0.5em]" data-testid="rc-code" /></Field>
      <Button type="submit" className="w-full" disabled={busy || code.length !== 6} data-testid="rc-code-submit">{busy ? "Submitting…" : "Confirm & submit club"}</Button>
      <button type="button" onClick={() => { setStep(1); setReload((x) => x + 1); }} className="w-full text-sm text-primary" data-testid="rc-back">Change details or send a new code</button>
    </form>
  );
  return (
    <form onSubmit={sendCode} className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2" data-testid="register-club-form">
      <div className="sm:col-span-2"><Field label="Club name"><Input value={f.name} onChange={set("name")} required minLength={3} data-testid="rc-name" /></Field></div>
      <div className="sm:col-span-2"><Field label="Club logo" hint="JPG, PNG or WEBP, under 5 MB"><Input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setLogo(e.target.files?.[0] || null)} required data-testid="rc-logo-file" /></Field></div>
      <Field label="Club email ID" hint="A code is sent here to confirm it"><Input type="email" value={f.email} onChange={set("email")} required data-testid="rc-email" /></Field>
      <Field label="WhatsApp number"><Input value={f.whatsapp} onChange={set("whatsapp")} required minLength={8} data-testid="rc-whatsapp" /></Field>
      <Field label="President name"><Input value={f.president_name} onChange={set("president_name")} required data-testid="rc-president" /></Field>
      <Field label="State"><select value={f.state_id} onChange={set("state_id")} className={SEL} data-testid="rc-state">
        <option value="">Select</option>{states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <div className="sm:col-span-2"><Captcha onChange={onCap} reloadKey={reload} /></div>
      <Button type="submit" disabled={busy} className="sm:col-span-2" data-testid="rc-send-code">{busy ? "Sending…" : "Send email code"}</Button>
    </form>
  );
}

export function RegisterClub() {
  const { user, loading } = useAuth();
  const [states, setStates] = useState([]);
  useEffect(() => { api.get("/states").then((r) => setStates(r.data)).catch(() => {}); }, []);
  if (loading) return <Spinner />;
  return (
    <div className="px-4 py-6" data-testid="register-club-page">
      <PageHeader title="Register your club" sub="Non-NEAR clubs are approved by a NEAR affiliated club or the NERM website moderator." />
      {user ? <MemberClubForm states={states} /> : <GuestClubForm states={states} />}
    </div>
  );
}

function MemberClubForm({ states }) {
  const [f, setF] = useState(BLANK);
  const [mine, setMine] = useState([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get("/me/club-submissions").then((r) => setMine(r.data)).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (!f.logo_path) { toast.error("Please upload the club logo"); return; }
    setBusy(true);
    try { await api.post("/clubs/register", f); toast.success("Club submitted – NEAR clubs or the NERM team will review it"); setF(BLANK); load(); }
    catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <>
      <form onSubmit={submit} className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2" data-testid="register-club-form">
        <div className="sm:col-span-2"><Field label="Club name"><Input value={f.name} onChange={set("name")} required minLength={3} data-testid="rc-name" /></Field></div>
        <div className="sm:col-span-2"><ImageUpload label="Club logo" path={f.logo_path} purpose="club_submission_logo" onUploaded={(p) => setF({ ...f, logo_path: p })} testId="rc-logo" /></div>
        <Field label="Club email ID"><Input type="email" value={f.email} onChange={set("email")} required data-testid="rc-email" /></Field>
        <Field label="WhatsApp number"><Input value={f.whatsapp} onChange={set("whatsapp")} required minLength={8} data-testid="rc-whatsapp" /></Field>
        <Field label="President name"><Input value={f.president_name} onChange={set("president_name")} required data-testid="rc-president" /></Field>
        <Field label="State"><select value={f.state_id} onChange={set("state_id")} className="h-10 w-full rounded-md border bg-background px-3 text-sm" data-testid="rc-state">
          <option value="">Select</option>{states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Button type="submit" disabled={busy} className="sm:col-span-2" data-testid="rc-submit">{busy ? "Submitting…" : "Submit club for approval"}</Button>
      </form>
      {mine.length > 0 && <div className="mt-6 space-y-2" data-testid="rc-mine">{mine.map((c) => (
        <div key={c.id} className="flex items-center gap-3 rounded-lg border bg-card p-3">
          {c.logo_path && <img src={publicFile(c.logo_path)} alt="" className="h-10 w-10 rounded-full object-contain" />}
          <p className="flex-1 font-medium">{c.name}</p>
          <span className={`rounded-full px-2 py-0.5 text-xs capitalize ${TONE[c.status] || ""}`}>{c.status === "active" ? "approved" : c.status}</span>
        </div>))}</div>}
    </>
  );
}

function ApprovalRow({ c, reload }) {
  const [remarks, setRemarks] = useState("");
  const act = async (decision) => {
    try { await api.post(`/club-approvals/${c.id}`, { decision, remarks }); toast.success(decision === "approve" ? "Club approved" : "Club declined"); reload(); }
    catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div className="rounded-xl border bg-card p-4" data-testid={`club-approval-${c.id}`}>
      <div className="flex items-center gap-3">
        {c.logo_path && <img src={publicFile(c.logo_path)} alt="" className="h-14 w-14 rounded-full border object-contain" />}
        <div className="flex-1"><p className="font-semibold">{c.name}</p><p className="text-xs text-muted-foreground">President {c.president_name} · {c.email} · WhatsApp {c.whatsapp}</p>
          <p className="text-xs text-muted-foreground">Submitted by {c.submitted_by_name} on {fmtDate(c.created_at)}</p></div>
        <span className={`rounded-full px-2 py-0.5 text-xs capitalize ${TONE[c.status]}`}>{c.status}</span>
      </div>
      {c.status === "pending" && <div className="mt-3 space-y-2">
        <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Remarks (optional)" data-testid={`club-approval-remarks-${c.id}`} />
        <div className="flex gap-2"><Button size="sm" onClick={() => act("approve")} data-testid={`club-approve-${c.id}`}>Approve</Button>
          <Button size="sm" variant="outline" onClick={() => act("decline")} data-testid={`club-decline-${c.id}`}>Decline</Button></div>
      </div>}
    </div>
  );
}

export function ClubApprovals() {
  const { user } = useAuth();
  const [items, setItems] = useState(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => api.get("/club-approvals").then((r) => { setItems(r.data); setErr(""); }).catch((e) => setErr(errMsg(e))), []);
  useEffect(() => { load(); }, [load, user?.id]);
  if (err) return <div className="px-4 py-10"><Empty title="Club approvals" text={err} /></div>;
  if (!items) return <Spinner />;
  return (
    <div className="px-4 py-6">
      <PageHeader title="Club approvals" sub="New non-NEAR clubs waiting for a NEAR affiliated club or the website moderator." />
      {!items.length ? <Empty title="No clubs waiting" /> : <div className="space-y-3">{items.map((c) => <ApprovalRow key={c.id} c={c} reload={load} />)}</div>}
    </div>
  );
}
