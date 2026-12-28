import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Captcha, Field, Logo } from "@/components/common";
import { idPreview, RegionFields } from "@/components/RegionFields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function AuthShell({ title, sub, children }) {
  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-3 sm:py-12">
      <div className="tribal-frame rounded-xl border bg-card p-5 pt-5 shadow-sm sm:p-8 sm:pt-10">
        <div className="flex justify-center"><Logo className="h-20" /></div>
        <h1 className="font-display mt-4 text-center text-2xl font-bold text-[var(--chocolate)]">{title}</h1>
        <p className="mt-1 text-center text-sm text-muted-foreground">{sub}</p>
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}

export function ForgotPassword() {
  const nav = useNavigate();
  const [step, setStep] = useState(1);
  const [f, setF] = useState({ email: "", code: "", new_password: "", confirm: "" });
  const [cap, setCap] = useState({});
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const onCap = useCallback((c) => setCap(c), []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const request = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const r = await api.post("/auth/forgot-password", { email: f.email, ...cap }); toast.success(r.data.message); setStep(2); }
    catch (err) { toast.error(errMsg(err)); setReload((x) => x + 1); } finally { setBusy(false); }
  };
  const reset = async (e) => {
    e.preventDefault();
    if (f.new_password !== f.confirm) { toast.error("Passwords do not match"); return; }
    setBusy(true);
    try { await api.post("/auth/reset-password", { email: f.email, code: f.code, new_password: f.new_password }); toast.success("Password changed – please log in"); nav("/login"); }
    catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <AuthShell title="Reset your password" sub={step === 1 ? "We'll email you a 6-digit code" : `Enter the code sent to ${f.email}`}>
      {step === 1 ? (
        <form onSubmit={request} className="space-y-4" data-testid="forgot-form">
          <Field label="Email on your rider profile" id="fe"><Input id="fe" type="email" value={f.email} onChange={set("email")} required data-testid="forgot-email-input" /></Field>
          <Captcha onChange={onCap} reloadKey={reload} />
          <Button type="submit" className="w-full" disabled={busy} data-testid="forgot-send-code">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send code</Button>
        </form>
      ) : (
        <form onSubmit={reset} className="space-y-4" data-testid="reset-form">
          <Field label="6-digit code" id="fc"><Input id="fc" inputMode="numeric" pattern="\d{6}" maxLength={6} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, "") })} required className="tnum text-center text-xl tracking-[0.5em]" data-testid="reset-code-input" /></Field>
          <Field label="New password" id="fp" hint="At least 8 characters"><Input id="fp" type="password" minLength={8} value={f.new_password} onChange={set("new_password")} required data-testid="reset-password-input" /></Field>
          <Field label="Confirm new password" id="fp2"><Input id="fp2" type="password" value={f.confirm} onChange={set("confirm")} required data-testid="reset-confirm-input" /></Field>
          <Button type="submit" className="w-full" disabled={busy} data-testid="reset-submit">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Set new password</Button>
          <button type="button" onClick={() => { setStep(1); setReload((x) => x + 1); }} className="w-full text-center text-sm text-primary hover:underline" data-testid="reset-resend">Didn't get it? Send a new code</button>
        </form>
      )}
      <p className="mt-4 text-center text-sm text-muted-foreground"><Link to="/login" className="font-medium text-primary hover:underline">Back to login</Link></p>
    </AuthShell>
  );
}

function ClubOtpLogin() {
  const { signIn } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const r = await api.post("/auth/otp/request", { email }); toast.success(r.data.message); setSent(true); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const verify = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const r = await api.post("/auth/otp/verify", { email, code }); signIn(r.data); toast.success(`Welcome, ${r.data.user.name}`); nav("/admin"); }
    catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return !sent ? (
    <form onSubmit={request} className="space-y-4" data-testid="club-otp-form">
      <Field label="Club login email (given by NERM)" id="ce"><Input id="ce" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="club-otp-email" /></Field>
      <Button type="submit" className="w-full" disabled={busy} data-testid="club-otp-send">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send login code</Button>
    </form>
  ) : (
    <form onSubmit={verify} className="space-y-4" data-testid="club-otp-verify-form">
      <Field label={`6-digit code sent to ${email}`} id="cc"><Input id="cc" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required className="tnum text-center text-xl tracking-[0.5em]" data-testid="club-otp-code" /></Field>
      <Button type="submit" className="w-full" disabled={busy || code.length !== 6} data-testid="club-otp-verify">Log in</Button>
      <button type="button" onClick={() => setSent(false)} className="w-full text-sm text-primary">Use a different email</button>
    </form>
  );
}

export function Login() {
  const [mode, setMode] = useState("rider");
  return (
    <AuthShell title={mode === "rider" ? "Rider login" : "NEAR club login"} sub={mode === "rider" ? "Use your NERM Rider ID or email" : "Club Admin / Moderator / President – login with a code"}>
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-secondary p-1 text-sm font-medium">
        {[["rider", "Rider"], ["club", "Club admin (OTP)"]].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setMode(k)} className={`rounded-md py-2 ${mode === k ? "bg-card shadow" : "text-muted-foreground"}`} data-testid={`login-mode-${k}`}>{l}</button>))}
      </div>
      {mode === "rider" ? <RiderLogin /> : <ClubOtpLogin />}
    </AuthShell>
  );
}

function RiderLogin() {
  const { signIn } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [form, setForm] = useState({ identifier: "", password: "" });
  const [cap, setCap] = useState({});
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const onCap = useCallback((c) => setCap(c), []);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.post("/auth/login", { ...form, ...cap });
      signIn(r.data);
      toast.success(`Welcome back, ${r.data.user.name}`);
      nav(loc.state?.from || "/profile");
    } catch (err) {
      toast.error(errMsg(err));
      setReload((x) => x + 1);
    } finally { setBusy(false); }
  };
  return (
    <>
      <form onSubmit={submit} noValidate className="space-y-4" data-testid="login-form">
        <Field label="NERM Rider ID or email" id="ident">
          <Input id="ident" type="email" value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })}
            placeholder="NERM-TR-01-7K3QX or you@email.com" required data-testid="login-identifier-input" />
        </Field>
        <Field label="Password" id="pw">
          <Input id="pw" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })}
            required data-testid="login-password-input" />
        </Field>
        <Captcha onChange={onCap} reloadKey={reload} />
        <Button type="submit" className="w-full" disabled={busy} data-testid="login-submit-button">
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Log in
        </Button>
        <p className="text-center text-sm text-muted-foreground">New rider? <Link to="/signup" className="font-medium text-primary hover:underline" data-testid="goto-signup">Create your profile</Link></p>
        <p className="text-center text-sm"><Link to="/forgot-password" className="font-medium text-primary hover:underline" data-testid="goto-forgot-password">Forgot your password?</Link></p>
      </form>
    </>
  );
}

const SEL = "h-10 w-full rounded-md border bg-background px-3 text-sm";

export function Signup() {
  const { signIn, site } = useAuth();
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", confirm: "", admin_setup_code: "", dl_number: "", emergency: "", blood_group: "", state_id: "", club_id: "", country: "India", country_code: "IN", district_code: "", district: "" });
  const [photo, setPhoto] = useState(null);
  const [states, setStates] = useState([]);
  const [clubs, setClubs] = useState([]);
  const [step, setStep] = useState(1);
  const [code, setCode] = useState("");
  useEffect(() => {
    api.get("/states").then((r) => setStates(r.data)).catch(() => {});
    api.get("/clubs").then((r) => setClubs(r.data)).catch(() => {});
  }, []);
  const [cap, setCap] = useState({});
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const onCap = useCallback((c) => setCap(c), []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const sendCode = async (e) => {
    e.preventDefault();
    if (form.password !== form.confirm) { toast.error("Passwords do not match"); return; }
    if (!photo) { toast.error("Please add your photo"); return; }
    setBusy(true);
    try { const r = await api.post("/auth/signup/code", { email: form.email, ...cap }); toast.success(r.data.message); setStep(2); }
    catch (err) { toast.error(errMsg(err)); setReload((x) => x + 1); } finally { setBusy(false); }
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    let r;
    try {
      const { confirm, club_id, ...body } = form;
      r = await api.post("/auth/register", { ...body, club_id: club_id || null, state_id: form.state_id || null, district_code: form.district_code || "00", email_code: code });
      signIn(r.data);
    } catch (err) { toast.error(errMsg(err)); setBusy(false); return; }
    try {
      const fd = new FormData(); fd.append("file", photo); fd.append("purpose", "profile_photo");
      const up = (await api.post("/upload", fd)).data;
      await api.put("/me/profile", { photo_path: up.storage_path });
      toast.success(`Your NERM Rider ID is ${r.data.user.rider_code}`);
    } catch { toast.error("Profile created, but the photo didn't upload – please add it again on your profile"); }
    window.location.assign("/profile");
  };
  if (step === 2) return (
    <AuthShell title="Confirm your email" sub={`Enter the 6-digit code we sent to ${form.email}`}>
      <form onSubmit={submit} className="space-y-4" data-testid="signup-code-form">
        <Field label="6-digit code" id="sc"><Input id="sc" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required className="tnum text-center text-xl tracking-[0.5em]" data-testid="signup-code-input" /></Field>
        <Button type="submit" className="w-full" disabled={busy || code.length !== 6} data-testid="signup-create-button">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Create profile</Button>
        <button type="button" onClick={() => { setStep(1); setCode(""); setReload((x) => x + 1); }} className="w-full text-center text-sm text-primary hover:underline" data-testid="signup-back">Change details or send a new code</button>
      </form>
    </AuthShell>
  );
  return (
    <AuthShell title="Create your rider profile" sub="One permanent NERM Rider ID – reuse it every year">
      <form onSubmit={sendCode} className="space-y-4" data-testid="signup-form">
        <Field label="Full name" id="name"><Input id="name" value={form.name} onChange={set("name")} required data-testid="signup-name-input" /></Field>
        <Field label="Email" id="email" hint="We'll email you a code to confirm your account"><Input id="email" type="email" value={form.email} onChange={set("email")} required data-testid="signup-email-input" /></Field>
        <Field label="Mobile number" id="phone"><Input id="phone" value={form.phone} onChange={set("phone")} required data-testid="signup-phone-input" /></Field>
        <Field label="Your photo" id="photo" hint="A clear face photo – it appears on your rally pass"><Input id="photo" type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] || null)} required data-testid="signup-photo-input" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Driving licence number" id="dl"><Input id="dl" value={form.dl_number} onChange={(e) => setForm({ ...form, dl_number: e.target.value.toUpperCase() })} required data-testid="signup-dl-input" /></Field>
          <Field label="Emergency number" id="em"><Input id="em" value={form.emergency} onChange={set("emergency")} required data-testid="signup-emergency-input" /></Field>
          <Field label="Blood group" id="bg"><select id="bg" value={form.blood_group} onChange={set("blood_group")} required className="h-10 w-full rounded-md border bg-background px-3 text-sm" data-testid="signup-blood-select">
            <option value="">Select</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((b) => <option key={b}>{b}</option>)}</select></Field>
          <RegionFields f={form} setF={setForm} states={states} extraCountries={site?.settings?.extra_countries} prefix="signup" />
          <Field label="Your club" id="cl" hint="Your club moderator approves the request"><select id="cl" value={form.club_id} onChange={set("club_id")} className={SEL} data-testid="signup-club-select">
            <option value="">No club / solo rider</option>{clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground" data-testid="signup-id-preview">Your NERM ID will look like <b>{idPreview(form, states)}</b></p>
        <p className="-mt-2 text-xs text-muted-foreground">Club not listed? <Link to="/register-club" className="font-medium text-primary hover:underline" data-testid="signup-register-club-link">Register your club</Link></p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Password" id="p1" hint="At least 8 characters"><Input id="p1" type="password" minLength={8} value={form.password} onChange={set("password")} required data-testid="signup-password-input" /></Field>
          <Field label="Confirm password" id="p2"><Input id="p2" type="password" value={form.confirm} onChange={set("confirm")} required data-testid="signup-confirm-input" /></Field>
        </div>
        <Captcha onChange={onCap} reloadKey={reload} />
        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer" data-testid="signup-admin-code-toggle">Organiser? Enter admin setup code</summary>
          <Input className="mt-2" value={form.admin_setup_code} onChange={set("admin_setup_code")} placeholder="Only for the NERM super admin" data-testid="signup-admin-code-input" />
        </details>
        <Button type="submit" className="w-full" disabled={busy} data-testid="signup-submit-button">
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send email code
        </Button>
        <p className="text-center text-sm text-muted-foreground">Already registered? <Link to="/login" className="font-medium text-primary hover:underline" data-testid="goto-login">Log in</Link></p>
      </form>
    </AuthShell>
  );
}
