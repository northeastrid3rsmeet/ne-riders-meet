import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { api, errMsg } from "@/lib/api";
import { Field, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function SendingSetup() {
  const [s, setS] = useState(null);
  const [address, setAddress] = useState("");
  const [pw, setPw] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.get("/admin/email/status").then((r) => { setS(r.data); setAddress(r.data.address || ""); }).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    setBusy(true);
    try { await api.put("/admin/email/app-password", { address, app_password: pw }); toast.success("Gmail app password saved"); setPw(""); load(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const clear = async () => {
    if (!window.confirm("Remove the saved Gmail app password?")) return;
    try { await api.delete("/admin/email/app-password"); toast.success("Removed"); setPw(""); load(); }
    catch (e) { toast.error(errMsg(e)); }
  };
  const test = async () => {
    setBusy(true);
    try { const r = (await api.post("/admin/email/test", { to })).data; toast.success(`Test email sent (${r.via === "app_password" ? "Gmail app password" : r.via})`); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  if (!s) return null;
  return (
    <div className="mb-6 grid gap-4" data-testid="sending-setup">
      <div className="rounded-lg border bg-card p-4 text-sm">
        <p className="font-semibold">Gmail sending (app password)</p>
        <p className="mt-1 text-xs text-muted-foreground">All emails are sent from the NERM Gmail using a Google app password. Turn on 2-Step Verification at myaccount.google.com, then create a 16-character App Password (myaccount.google.com/apppasswords) and paste it here. It is stored encrypted and never shown again.</p>
        <p className="mt-2">Status: <b data-testid="setup-app-password">{s.app_password_set ? `saved${s.address ? ` for ${s.address}` : ""}` : "not added yet"}</b></p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Gmail address"><Input type="email" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="nerider....@gmail.com" data-testid="setup-address" /></Field>
          <Field label="Google app password (16 characters)"><Input type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={s.app_password_set ? "Saved – enter a new one to replace" : "abcd efgh ijkl mnop"} data-testid="setup-app-password-input" /></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={save} disabled={busy || !address || !pw} data-testid="setup-save">Save app password</Button>
          {s.app_password_set && <Button variant="outline" onClick={clear} disabled={busy} data-testid="setup-clear">Remove saved password</Button>}
        </div>
        <div className="mt-4 flex gap-2"><Input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Send a test email to…" data-testid="setup-test-to" />
          <Button onClick={test} disabled={!to || busy || !s.app_password_set} data-testid="setup-test-send">Send test</Button></div>
      </div>
    </div>
  );
}

function BulkLogins({ reload }) {
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState(null);
  const run = async () => {
    if (!window.confirm("Create moderator logins for every active club that has an email, assign each login to its club, and send a welcome email?")) return;
    setBusy(true);
    try { const r = (await api.post("/admin/club-logins/bulk", {})).data; setRows(r.rows); toast.success(`${r.created} new moderator accounts generated`); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="mt-4 rounded-lg border bg-card p-4 text-sm" data-testid="bulk-logins">
      <p className="font-semibold">Bulk moderator accounts for all clubs</p>
      <p className="text-xs text-muted-foreground">Uses each club's moderator / president email and name (set them in Clubs &amp; states, or import them from Excel), creates an email-code moderator account for each club and sends a welcome email.</p>
      <Button className="mt-3" onClick={run} disabled={busy} data-testid="bulk-logins-run">{busy ? "Generating…" : "Generate moderator accounts for all clubs"}</Button>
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
  useEffect(() => { api.get("/clubs").then((r) => setClubs(r.data)); load(); }, [load]);
  const name = (id) => clubs.find((c) => c.id === id)?.name || id;
  return (
    <div>
      <PageHeader title="Club moderator accounts" sub="Create moderator logins for clubs. They sign in with a code sent to their email, register members in bulk and approve, reject or ban join requests." />
      <CreateLogin clubs={clubs} reload={load} />
      <BulkLogins reload={load} />
      <div className="mt-4 space-y-2" data-testid="club-login-list">
        {logins.map((u) => <div key={u.id} className="rounded-lg border bg-card p-3 text-sm"><b>{u.name}</b> · {u.email}{u.phone ? ` · ${u.phone}` : ""} <span className="text-muted-foreground">— {(u.club_scope || []).map(name).join(", ")}</span></div>)}
      </div>
    </div>
  );
}
