import { useCallback, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Captcha, Field, Logo } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function AuthShell({ title, sub, children }) {
  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-12">
      <div className="tribal-frame rounded-xl border bg-card p-6 pt-8 shadow-sm sm:p-8 sm:pt-10">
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

export function Login() {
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
    <AuthShell title="Rider login" sub="Use your NERM Rider ID or email">
      <form onSubmit={submit} className="space-y-4" data-testid="login-form">
        <Field label="NERM Rider ID or email" id="ident">
          <Input id="ident" value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })}
            placeholder="NERM-000001 or you@email.com" required data-testid="login-identifier-input" />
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
    </AuthShell>
  );
}

export function Signup() {
  const { signIn } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", confirm: "", admin_setup_code: "" });
  const [cap, setCap] = useState({});
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const onCap = useCallback((c) => setCap(c), []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (form.password !== form.confirm) { toast.error("Passwords do not match"); return; }
    setBusy(true);
    try {
      const { confirm, ...body } = form;
      const r = await api.post("/auth/register", { ...body, ...cap });
      signIn(r.data);
      toast.success(`Your NERM Rider ID is ${r.data.user.rider_code}`);
      nav("/profile?edit=1");
    } catch (err) {
      toast.error(errMsg(err));
      setReload((x) => x + 1);
    } finally { setBusy(false); }
  };
  return (
    <AuthShell title="Create your rider profile" sub="One permanent NERM Rider ID – reuse it every year">
      <form onSubmit={submit} className="space-y-4" data-testid="signup-form">
        <Field label="Full name" id="name"><Input id="name" value={form.name} onChange={set("name")} required data-testid="signup-name-input" /></Field>
        <Field label="Email" id="email"><Input id="email" type="email" value={form.email} onChange={set("email")} required data-testid="signup-email-input" /></Field>
        <Field label="Mobile number" id="phone"><Input id="phone" value={form.phone} onChange={set("phone")} required data-testid="signup-phone-input" /></Field>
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
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Create profile
        </Button>
        <p className="text-center text-sm text-muted-foreground">Already registered? <Link to="/login" className="font-medium text-primary hover:underline" data-testid="goto-login">Log in</Link></p>
      </form>
    </AuthShell>
  );
}
