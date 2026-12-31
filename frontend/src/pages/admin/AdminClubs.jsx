import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, FileSpreadsheet, Plus, Search, Upload } from "lucide-react";
import { api, errMsg, hasRole, publicFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Empty, PageHeader, Spinner, StatusPill } from "@/components/common";
import { FormGrid, ImageUpload } from "./AdminEvents";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import BanControls from "@/components/BanControls";

function Members({ club }) {
  const [items, setItems] = useState(null);
  const load = useCallback(() => api.get(`/admin/clubs/${club.id}/members`).then((r) => setItems(r.data)).catch((e) => { toast.error(errMsg(e)); setItems([]); }), [club.id]);
  useEffect(() => { load(); }, [load]);
  const setStatus = async (id, status) => { try { await api.post(`/admin/members/${id}/club-status`, { status }); toast.success(status === "verified" ? "Member approved" : "Member rejected"); load(); } catch (e) { toast.error(errMsg(e)); } };
  if (!items) return <Spinner />;
  if (!items.length) return <Empty title="No riders have selected this club yet" />;
  items.sort((a, b) => (a.club_status === "pending" ? -1 : 0) - (b.club_status === "pending" ? -1 : 0));
  return (
    <div className="max-h-[60vh] divide-y overflow-y-auto rounded-lg border" data-testid="club-members">
      {items.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
          <span><b>{m.name}</b> <span className="text-xs text-muted-foreground">{m.rider_code} · {m.phone} {m.membership_ref && `· #${m.membership_ref}`}</span>{m.join_message && <span className="block text-xs">“{m.join_message}”</span>}</span>
          <span className="flex flex-wrap items-center gap-2">
            <StatusPill status={m.club_status} />
            {m.club_status !== "verified" && <Button size="sm" onClick={() => setStatus(m.id, "verified")} data-testid={`member-verify-${m.rider_code}`}>Approve</Button>}
            {m.club_status !== "rejected" && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setStatus(m.id, "rejected")} data-testid={`member-reject-${m.rider_code}`}>Reject</Button>}
            <BanControls member={m} onDone={load} />
          </span>
        </div>
      ))}
    </div>
  );
}

function States({ states, reload }) {
  const [rows, setRows] = useState(states);
  useEffect(() => { setRows(states); }, [states]);
  const save = async (s) => { try { await (s.id ? api.put(`/admin/states/${s.id}`, s) : api.post("/admin/states", s)); toast.success("Saved"); reload(); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <div className="space-y-2" data-testid="states-list">
      {rows.map((s, i) => (
        <div key={s.id || i} className="flex gap-2">
          <Input className="w-24" value={s.code || ""} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} />
          <Input value={s.name || ""} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
          <Button variant="outline" onClick={() => save(s)}>Save</Button>
        </div>
      ))}
      <Button variant="outline" onClick={() => setRows([...rows, { code: "", name: "" }])} data-testid="state-add"><Plus className="mr-1 h-4 w-4" />Add state</Button>
    </div>
  );
}

function ImportClubs({ onDone }) {
  const [file, setFile] = useState(null);
  const [logins, setLogins] = useState(true);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginRows, setLoginRows] = useState(null);
  const template = async () => {
    try {
      const r = await api.get("/admin/clubs/import-template", { responseType: "blob" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(r.data); a.download = "nerm-clubs-template.xlsx"; a.click();
    } catch (e) { toast.error(errMsg(e)); }
  };
  const run = async () => {
    setBusy(true);
    try {
      const fd = new FormData(); fd.append("file", file); fd.append("create_logins", logins ? "true" : "false");
      const r = (await api.post("/admin/clubs/import", fd)).data; setRes(r); setLoginRows(null); toast.success(`${r.added} added, ${r.updated} updated`); onDone();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const genLogins = async () => {
    setLoginBusy(true);
    try {
      const r = (await api.post("/admin/club-logins/bulk", { club_ids: res?.club_ids || [] })).data;
      setLoginRows(r.rows); toast.success(`${r.created} new moderator account(s) generated`);
    } catch (e) { toast.error(errMsg(e)); } finally { setLoginBusy(false); }
  };
  return (
    <div className="space-y-4 text-sm" data-testid="club-import">
      <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>Download the Excel template and fill one club per row with <b>Club Name</b>, <b>President/Moderator Name</b>, <b>Email ID</b> and <b>Phone Number</b>.</li>
        <li>You can also add optional columns: State code, City, Club email, Club type, separate President / Moderator details.</li>
        <li>Upload the sheet. Clubs with the same name are updated and moderator accounts are assigned to each club.</li>
      </ol>
      <Button variant="outline" onClick={template} data-testid="club-import-template"><Download className="mr-2 h-4 w-4" />Download template</Button>
      <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 py-3 hover:bg-secondary" data-testid="club-import-file">
        <Upload className="h-4 w-4" />{file ? file.name : "Choose the filled .xlsx file"}
        <input type="file" accept=".xlsx" className="hidden" onChange={(e) => setFile(e.target.files?.[0] || null)} />
      </label>
      <label className="flex items-center gap-2"><Checkbox checked={logins} onCheckedChange={(v) => setLogins(!!v)} data-testid="club-import-logins" />Create moderator logins and send welcome emails while importing</label>
      <Button onClick={run} disabled={!file || busy} data-testid="club-import-run">{busy ? "Importing…" : "Import clubs"}</Button>
      {res && <div className="max-h-64 divide-y overflow-y-auto rounded-md border" data-testid="club-import-result">
        {res.rows.map((r) => <p key={r.row} className="px-3 py-1.5"><span className="text-muted-foreground">Row {r.row}</span> <b>{r.club}</b> – {r.result}</p>)}</div>}
      {res?.club_ids?.length > 0 && (
        <div className="space-y-2">
          <Button variant="outline" onClick={genLogins} disabled={loginBusy} data-testid="club-import-generate-logins">{loginBusy ? "Generating…" : "Generate moderator accounts for imported clubs"}</Button>
          {loginRows && <div className="max-h-52 divide-y overflow-y-auto rounded-md border" data-testid="club-import-login-result">
            {loginRows.map((r) => <p key={r.club_id || r.club} className="px-3 py-1.5"><b>{r.club}</b> <span className="text-muted-foreground">{r.email || "no email"} – {r.result}</span></p>)}
          </div>}
        </div>
      )}
    </div>
  );
}

export default function AdminClubs() {
  const { user } = useAuth();
  const [clubs, setClubs] = useState(null);
  const [states, setStates] = useState([]);
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState(null);
  const [members, setMembers] = useState(null);
  const [importing, setImporting] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const admin = hasRole(user, "registration_admin");
  const load = useCallback(() => { api.get("/admin/clubs/all").then((r) => setClubs(r.data)); api.get("/states").then((r) => setStates(r.data)); }, []);
  useEffect(() => { load(); }, [load]);
  if (!clubs) return <Spinner />;
  const mine = admin ? clubs : clubs.filter((c) => user.club_scope?.includes(c.id) || user.state_scope?.includes(c.state_id));
  const shown = mine.filter((c) => (showArchived ? c.status === "archived" : c.status !== "archived") && c.name.toLowerCase().includes(q.toLowerCase()));
  const archive = async (c, restore) => {
    if (!restore && !window.confirm(`Archive ${c.name}? It will be hidden everywhere; riders and past registrations are kept. You can restore it later.`)) return;
    try { await api.post(`/admin/clubs/${c.id}/${restore ? "restore" : "archive"}`); toast.success(restore ? "Club restored" : "Club archived"); load(); } catch (e) { toast.error(errMsg(e)); }
  };
  const stateName = (id) => states.find((s) => s.id === id)?.name || "—";
  const save = async () => {
    try { await (edit.id ? api.put(`/admin/clubs/${edit.id}`, edit) : api.post("/admin/clubs", edit)); toast.success("Club saved"); setEdit(null); load(); } catch (e) { toast.error(errMsg(e)); }
  };
  const spec = [["name", "Club name"], ["code", "Club code"], ["state_id", "State", "select", states.map((s) => ({ value: s.id, label: s.name }))],
    ["club_type", "Type", "select", [{ value: "NEAR", label: "NEAR club" }, { value: "NON_NEAR", label: "Non-NEAR North East club" }]],
    ["city", "City"], ["status", "Status", "select", [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "pending", label: "Pending approval" }]],
    ["email", "Club email (club admin login)"], ["president_name", "President name"],
    ["contact_name", "Contact person"], ["contact_phone", "Contact phone"], ["whatsapp", "Club WhatsApp"], ["founded_year", "Founded", "number"], ["description", "Description", "textarea"]];
  return (
    <div>
      <PageHeader title="Clubs & states" sub="Club master, membership verification and state mapping.">
        {admin && <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setImporting(true)} data-testid="club-import-open"><FileSpreadsheet className="mr-1 h-4 w-4" />Import clubs (Excel)</Button>
          <Button onClick={() => setEdit({ club_type: "NEAR", status: "active" })} data-testid="club-add"><Plus className="mr-1 h-4 w-4" />Add club</Button></div>}
      </PageHeader>
      <Tabs defaultValue="clubs">
        <TabsList><TabsTrigger value="clubs">Clubs</TabsTrigger>{admin && <TabsTrigger value="states" data-testid="tab-states">States</TabsTrigger>}</TabsList>
        <TabsContent value="clubs">
          <div className="mb-3 flex flex-wrap items-center gap-3"><div className="relative w-full max-w-sm"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-9" placeholder="Search clubs" value={q} onChange={(e) => setQ(e.target.value)} data-testid="admin-club-search" /></div>
            {admin && <label className="flex items-center gap-2 text-sm"><Checkbox checked={showArchived} onCheckedChange={(v) => setShowArchived(!!v)} data-testid="club-show-archived" />Show archived clubs</label>}</div>
          {!shown.length ? <Empty title={showArchived ? "No archived clubs" : "No clubs in your scope"} /> : (
            <div className="divide-y rounded-lg border bg-card">
              {shown.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm" data-testid={`admin-club-${c.id}`}>
                  <span className="flex items-center gap-3">{c.logo_path ? <img src={publicFile(c.logo_path)} alt="" className="h-9 w-9 rounded-full border object-contain" /> : <span className="h-9 w-9 rounded-full bg-secondary" />}
                    <span><b>{c.name}</b><span className="block text-xs text-muted-foreground">{c.club_type === "NEAR" ? "NEAR" : "Non-NEAR"} · {stateName(c.state_id)} · {c.status}{c.email ? ` · ${c.email}` : ""}</span></span></span>
                  <span className="flex flex-wrap gap-2">
                    {c.status !== "archived" && <Button size="sm" variant="outline" onClick={() => setMembers(c)} data-testid={`club-members-${c.id}`}>Members & join requests</Button>}
                    {admin && c.status !== "archived" && <Button size="sm" variant="ghost" onClick={() => setEdit(c)} data-testid={`club-edit-${c.id}`}>Edit</Button>}
                    {admin && c.status !== "archived" && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => archive(c)} data-testid={`club-archive-${c.id}`}>Delete (archive)</Button>}
                    {admin && c.status === "archived" && <Button size="sm" variant="outline" onClick={() => archive(c, true)} data-testid={`club-restore-${c.id}`}>Restore</Button>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
        {admin && <TabsContent value="states"><States states={states} reload={load} /></TabsContent>}
      </Tabs>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>{edit?.id ? "Edit club" : "New club"}</DialogTitle></DialogHeader>
          {edit && <div className="space-y-4"><FormGrid spec={spec} value={edit} onChange={setEdit} />
            <ImageUpload label="Club logo" path={edit.logo_path} purpose="club_logo" onUploaded={(p) => setEdit({ ...edit, logo_path: p })} testId="club-logo-upload" />
            <ImageUpload label="Club cover image" path={edit.cover_path} purpose="club_logo" onUploaded={(p) => setEdit({ ...edit, cover_path: p })} testId="club-cover-upload" />
            <Button onClick={save} data-testid="club-save">Save club</Button></div>}
        </DialogContent>
      </Dialog>
      <Dialog open={importing} onOpenChange={setImporting}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Import clubs from Excel</DialogTitle>
            <DialogDescription>Bulk-add clubs from a sheet with Club Name, President/Moderator Name, Email ID and Phone Number, then generate moderator accounts.</DialogDescription>
          </DialogHeader>
          {importing && <ImportClubs onDone={load} />}
        </DialogContent>
      </Dialog>
      <Dialog open={!!members} onOpenChange={(o) => !o && setMembers(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{members?.name} – members</DialogTitle></DialogHeader>
          {members && <Members club={members} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
