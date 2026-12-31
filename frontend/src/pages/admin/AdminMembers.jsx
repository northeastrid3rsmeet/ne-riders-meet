import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Search } from "lucide-react";
import { api, errMsg, hasRole, ROLE_LABELS } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Avatar, Empty, Field, PageHeader, Spinner, StatusPill } from "@/components/common";
import ProfileEditor from "@/components/ProfileEditor";
import { SimpleSelect } from "./AdminRegistrations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import BanControls from "@/components/BanControls";

function MultiCheck({ items, value, onChange, testId }) {
  return (
    <div className="grid max-h-40 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2" data-testid={testId}>
      {items.map((i) => (
        <label key={i.id} className="flex items-center gap-2 text-sm">
          <Checkbox checked={value.includes(i.id)} onCheckedChange={(v) => onChange(v ? [...value, i.id] : value.filter((x) => x !== i.id))} />{i.name}
        </label>
      ))}
    </div>
  );
}

function Access({ u, reload, onChanged }) {
  const { user } = useAuth();
  const [f, setF] = useState({ roles: u.roles || [], club_scope: u.club_scope || [], state_scope: u.state_scope || [], country_scope: u.country_scope || [], status: u.status || "active", email: u.email });
  const [meta, setMeta] = useState({ clubs: [], states: [] });
  const [pw, setPw] = useState("");
  useEffect(() => { Promise.all([api.get("/admin/clubs/all"), api.get("/states")]).then(([c, s]) => setMeta({ clubs: c.data, states: s.data })); }, []);
  if (!user.roles.includes("super_admin")) return <p className="text-sm text-muted-foreground">Only a Super Admin can change roles and passwords.</p>;
  const save = async () => { try { await api.put(`/admin/users/${u.id}/access`, f); toast.success("Access updated"); reload(); } catch (e) { toast.error(errMsg(e)); } };
  const reset = async () => { try { await api.post(`/admin/users/${u.id}/reset-password`, { new_password: pw }); toast.success("Password reset – share it with the rider securely"); setPw(""); } catch (e) { toast.error(errMsg(e)); } };
  const del = async () => {
    if (!window.confirm(`Delete ${u.name}'s account and personal data? You can undo this from the Deleted filter.`)) return;
    try { await api.post(`/admin/users/${u.id}/delete`); toast.success("Account moved to Deleted"); reload(); } catch (e) { toast.error(errMsg(e)); }
  };
  const restore = async () => {
    try { await api.post(`/admin/users/${u.id}/restore`); toast.success("Account restored"); reload(); } catch (e) { toast.error(errMsg(e)); }
  };
  const purge = async () => {
    if (!window.confirm(`Permanently delete ${u.name}? This cannot be undone.`)) return;
    try { await api.post(`/admin/users/${u.id}/purge`); toast.success("Account permanently deleted"); onChanged(); } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div className="space-y-5 text-sm">
      <Field label="Roles">
        <div className="grid gap-1 sm:grid-cols-2" data-testid="roles-checks">
          {Object.entries(ROLE_LABELS).map(([k, l]) => (
            <label key={k} className="flex items-center gap-2"><Checkbox checked={f.roles.includes(k)} onCheckedChange={(v) => setF({ ...f, roles: v ? [...f.roles, k] : f.roles.filter((r) => r !== k) })} data-testid={`role-${k}`} />{l}</label>
          ))}
        </div>
      </Field>
      <Field label="Clubs this user moderates (Club Moderator)"><MultiCheck items={meta.clubs} value={f.club_scope} onChange={(v) => setF({ ...f, club_scope: v })} testId="club-scope" /></Field>
      <Field label="States this user covers (State SPOC)"><MultiCheck items={meta.states} value={f.state_scope} onChange={(v) => setF({ ...f, state_scope: v })} testId="state-scope" /></Field>
      <Field label="Countries this user coordinates (Country/District Coordinator, comma separated)"><Input value={(f.country_scope || []).join(", ")} onChange={(e) => setF({ ...f, country_scope: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} placeholder="Nepal, Bhutan" data-testid="country-scope" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Login email"><Input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} data-testid="access-email" /></Field>
        <Field label="Account status"><SimpleSelect value={f.status} onChange={(v) => setF({ ...f, status: v || "active" })} placeholder="Active" className="w-full" options={[{ value: "active", label: "Active" }, { value: "disabled", label: "Disabled" }]} testId="access-status" /></Field>
      </div>
      <Button onClick={save} data-testid="access-save">Save access</Button>
      <div className="flex flex-wrap items-end gap-2 border-t pt-4">
        <Field label="Set a new password"><Input type="text" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Min 8 characters" data-testid="reset-password-input" /></Field>
        <Button variant="outline" disabled={pw.length < 8} onClick={reset} data-testid="reset-password-button">Reset password</Button>
      </div>
      <div className="border-t pt-4">
        {u.status === "deleted" ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={restore} data-testid="admin-restore-user">Undo delete — restore account</Button>
            <Button variant="outline" className="border-[#f6cccc] text-[#991b1b]" onClick={purge} data-testid="admin-purge-user">Delete permanently</Button>
          </div>
        ) : (
          <Button variant="outline" className="border-[#f6cccc] text-[#991b1b]" onClick={del} data-testid="admin-delete-user">Delete account & personal data</Button>
        )}
      </div>
    </div>
  );
}

function UserSheet({ id, onChanged }) {
  const [d, setD] = useState(null);
  const load = useCallback(() => api.get(`/admin/users/${id}`).then((r) => setD(r.data)), [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <Spinner />;
  const u = d.user;
  return (
    <div className="space-y-4 pb-10">
      <div className="flex items-center gap-3"><Avatar path={u.photo_path} name={u.name} className="h-14 w-14" />
        <div><p className="font-semibold">{u.name}</p><p className="text-sm text-muted-foreground">{u.rider_code} · {u.email}</p></div></div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2.5 text-sm" data-testid="admin-ban-panel">
        <span><b className="block">Registration ban</b><span className="text-xs text-muted-foreground">Block this rider from registering for selected edition year(s).</span></span>
        <BanControls member={u} onDone={() => { load(); onChanged(); }} />
      </div>
      <Tabs defaultValue="profile">
        <TabsList><TabsTrigger value="profile">Profile</TabsTrigger><TabsTrigger value="access" data-testid="user-tab-access">Roles & access</TabsTrigger><TabsTrigger value="regs">Registrations</TabsTrigger></TabsList>
        <TabsContent value="profile"><ProfileEditor profile={u} showConsent={false} adminMode onSave={async (b) => { await api.put(`/admin/users/${id}/profile`, b); load(); onChanged(); }} /></TabsContent>
        <TabsContent value="access"><Access u={u} reload={() => { load(); onChanged(); }} onChanged={onChanged} /></TabsContent>
        <TabsContent value="regs">
          {!d.registrations.length ? <Empty title="No registrations" /> : d.registrations.map((r) => (
            <div key={r.id} className="flex items-center justify-between border-b py-2 text-sm"><span>{r.code} · {r.package_name}</span><StatusPill status={r.status} /></div>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function AdminMembers() {
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => api.get("/admin/users", { params: { q: q || undefined, role: role || undefined, status: status || undefined, page, size: 30 } }).then((r) => setData(r.data)), [q, role, status, page]);
  useEffect(() => { load(); }, [load]);
  return (
    <div>
      <PageHeader title="Riders & roles" sub={hasRole(user) ? "Edit any rider profile, assign admin roles and scopes." : "Edit rider profiles."} />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search name, email, phone, Rider ID" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} data-testid="members-search" /></div>
        <SimpleSelect value={role} onChange={(v) => { setPage(1); setRole(v); }} placeholder="All riders" testId="members-role-filter" options={Object.entries(ROLE_LABELS).map(([k, l]) => ({ value: k, label: l }))} />
        <SimpleSelect value={status} onChange={(v) => { setPage(1); setStatus(v); }} placeholder="All statuses" testId="members-status-filter" options={[{ value: "active", label: "Active" }, { value: "disabled", label: "Disabled" }, { value: "deleted", label: "Deleted" }]} />
      </div>
      {!data ? <Spinner /> : !data.items.length ? <Empty title="No riders found" /> : (
        <div className="rounded-lg border bg-card">
          {data.items.map((u) => (
            <button key={u.id} onClick={() => setOpen(u.id)} className="flex w-full flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-left text-sm last:border-0 hover:bg-secondary/60" data-testid={`member-row-${u.rider_code}`}>
              <span className="flex items-center gap-3"><Avatar path={u.photo_path} name={u.name} className="h-9 w-9 text-xs" />
                <span><b>{u.name}</b><span className="block text-xs text-muted-foreground">{u.rider_code} · {u.email} · {u.phone}</span></span></span>
              <span className="flex flex-wrap gap-1">
                {(u.roles || []).map((r) => <span key={r} className="rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">{ROLE_LABELS[r]}</span>)}
                {u.profile_missing.length > 0 && <span className="rounded-full bg-[#fffbeb] px-2 py-0.5 text-xs text-[#854d0e]">Profile incomplete</span>}
                {(u.ban_years || []).length > 0 && <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs text-destructive">Banned: {u.ban_years.join(", ")}</span>}
                {u.status === "disabled" && <span className="rounded-full bg-[#fef2f2] px-2 py-0.5 text-xs text-[#991b1b]">Disabled</span>}
                {u.status === "deleted" && <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5 text-xs text-[#475569]">Deleted{u.deleted_at ? ` · ${String(u.deleted_at).slice(0, 10)}` : ""}</span>}
              </span>
            </button>
          ))}
          <div className="flex items-center justify-between px-4 py-3 text-sm">
            <span className="text-muted-foreground">{data.total} riders</span>
            <div className="flex gap-2"><Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button size="sm" variant="outline" disabled={page * 30 >= data.total} onClick={() => setPage(page + 1)}>Next</Button></div>
          </div>
        </div>
      )}
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-2xl"><SheetHeader><SheetTitle>Rider</SheetTitle></SheetHeader>{open && <UserSheet id={open} onChanged={load} />}</SheetContent>
      </Sheet>
    </div>
  );
}
