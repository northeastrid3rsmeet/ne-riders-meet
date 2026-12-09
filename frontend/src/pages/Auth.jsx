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
        <p className="text-center text-xs text-muted-foreground">Forgot your password? Contact the NERM team – an admin can reset it for you.</p>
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
