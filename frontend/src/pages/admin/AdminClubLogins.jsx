import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { api, errMsg } from "@/lib/api";
import { Field, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function SendingSetup() {
  const [s, setS] = useState(null);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.get("/admin/email/status").then((r) => setS(r.data)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  const save = async (patch) => {
    try { const cur = (await api.get("/admin/settings")).data; await api.put("/admin/settings", { ...cur, ...patch }); toast.success("Saved"); load(); }
    catch (e) { toast.error(errMsg(e)); }
  };
  const test = async () => {
    setBusy(true);
    try { const r = (await api.post("/admin/email/test", { to })).data; toast.success(`Test email sent (${r.via === "gmail" ? "connected Gmail" : r.via === "app_password" ? "Gmail app password" : r.via})`); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  if (!s) return null;
  return (
    <div className="mb-6 grid gap-4 sm:grid-cols-2">
      <div className="rounded-lg border bg-card p-4 text-sm" data-testid="sending-setup">
        <p className="font-semibold">Sending from {s.address}</p>
        <p className="mt-2">Connected Gmail: <b data-testid="setup-gmail">{s.gmail_connected ? "connected" : "not connected"}</b></p>
        <p>Gmail app password: <b data-testid="setup-app-password">{s.app_password_set ? "saved" : "not added yet"}</b></p>
        <Field label="Try first">
          <select value={s.order} onChange={(e) => save({ email_order: e.target.value })} className="h-10 w-full rounded-md border bg-background px-3" data-testid="setup-order">
            <option value="gmail_first">Connected Gmail, then app password</option><option value="smtp_first">App password, then connected Gmail</option>
          </select>
        </Field>
        <div className="mt-3 flex gap-2"><Input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Send a test email to…" data-testid="setup-test-to" />
          <Button onClick={test} disabled={!to || busy} data-testid="setup-test-send">Send test</Button></div>
      </div>
    </div>
  );
}

function BulkLogins({ reload }) {
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState(null);
  const run = async () => {
    if (!window.confirm("Create email-code logins for every active NEAR club that has a club email, and send each a welcome email?")) return;
    setBusy(true);
    try { const r = (await api.post("/admin/club-logins/bulk", {})).data; setRows(r.rows); toast.success(`${r.created} new club logins created`); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="mt-4 rounded-lg border bg-card p-4 text-sm" data-testid="bulk-logins">
      <p className="font-semibold">Bulk logins for all NEAR clubs</p>
      <p className="text-xs text-muted-foreground">Uses each NEAR club's email and president name (set them in Clubs & states, or import them from Excel). Non-NEAR clubs are skipped. Each new admin gets a welcome email from the NERM Gmail.</p>
      <Button className="mt-3" onClick={run} disabled={busy} data-testid="bulk-logins-run">{busy ? "Creating…" : "Create logins for all NEAR clubs"}</Button>
      {rows && <div className="mt-3 max-h-60 divide-y overflow-y-auto rounded-md border" data-testid="bulk-logins-result">{rows.map((r) => <p key={r.club} className="px-3 py-1.5"><b>{r.club}</b> <span className="text-muted-foreground">{r.email || "no email"} – {r.result}</span></p>)}</div>}
    </div>
  );
}

function CreateLogin({ clubs, reload }) {
  const [f, setF] = useState({ club_id: "", name: "", email: "", phone: "" });
  const submit = async (e) => {
    e.preventDefault();
    try { await api.post("/admin/club-logins", f); toast.success("Club login created – welcome email sent"); setF({ club_id: "", name: "", email: "", phone: "" }); reload(); }
    catch (err) { toast.error(errMsg(err)); }
  };
  return (
    <form onSubmit={submit} className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2" data-testid="club-login-form">
      <Field label="NEAR club"><select value={f.club_id} onChange={(e) => setF({ ...f, club_id: e.target.value })} required className="h-10 w-full rounded-md border bg-background px-3 text-sm" data-testid="cl-club">
        <option value="">Select club</option>{clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Person (Admin / Moderator / President)"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required data-testid="cl-name" /></Field>
      <Field label="Login email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required data-testid="cl-email" /></Field>
      <Field label="Phone (for SMS codes later)"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} data-testid="cl-phone" /></Field>
      <Button type="submit" className="sm:col-span-2" data-testid="cl-submit">Create club login</Button>
    </form>
  );
}

export default function AdminClubLogins() {
  const [clubs, setClubs] = useState([]);
  const [logins, setLogins] = useState([]);
  const load = useCallback(() => api.get("/admin/club-logins").then((r) => setLogins(r.data)).catch(() => {}), []);
  useEffect(() => { api.get("/clubs").then((r) => setClubs(r.data.filter((c) => /^near$/i.test(c.club_type || "")))); load(); }, [load]);
  const name = (id) => clubs.find((c) => c.id === id)?.name || id;
  return (
    <div>
      <PageHeader title="NEAR club logins" sub="Create logins for NEAR affiliated club admins. They sign in with a code sent to their email, register members in bulk and approve join requests." />
      <CreateLogin clubs={clubs} reload={load} />
      <BulkLogins reload={load} />
      <div className="mt-4 space-y-2" data-testid="club-login-list">
        {logins.map((u) => <div key={u.id} className="rounded-lg border bg-card p-3 text-sm"><b>{u.name}</b> · {u.email}{u.phone ? ` · ${u.phone}` : ""} <span className="text-muted-foreground">— {(u.club_scope || []).map(name).join(", ")}</span></div>)}
      </div>
    </div>
  );
}
