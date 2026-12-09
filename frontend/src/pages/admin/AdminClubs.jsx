import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Search } from "lucide-react";
import { api, errMsg, hasRole } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Empty, PageHeader, Spinner, StatusPill } from "@/components/common";
import { FormGrid, ImageUpload } from "./AdminEvents";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function Members({ club }) {
  const [items, setItems] = useState(null);
  const load = useCallback(() => api.get(`/admin/clubs/${club.id}/members`).then((r) => setItems(r.data)).catch((e) => { toast.error(errMsg(e)); setItems([]); }), [club.id]);
  useEffect(() => { load(); }, [load]);
  const setStatus = async (id, status) => { try { await api.post(`/admin/members/${id}/club-status`, { status }); toast.success("Updated"); load(); } catch (e) { toast.error(errMsg(e)); } };
  if (!items) return <Spinner />;
  if (!items.length) return <Empty title="No riders have selected this club yet" />;
  items.sort((a, b) => (a.club_status === "pending" ? -1 : 0) - (b.club_status === "pending" ? -1 : 0));
  return (
    <div className="max-h-[60vh] divide-y overflow-y-auto rounded-lg border" data-testid="club-members">
      {items.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
          <span><b>{m.name}</b> <span className="text-xs text-muted-foreground">{m.rider_code} · {m.phone} {m.membership_ref && `· #${m.membership_ref}`}</span>{m.join_message && <span className="block text-xs">“{m.join_message}”</span>}</span>
          <span className="flex items-center gap-2">
            <StatusPill status={m.club_status} />
            {m.club_status !== "verified" && <Button size="sm" onClick={() => setStatus(m.id, "verified")} data-testid={`member-verify-${m.rider_code}`}>Verify</Button>}
            {m.club_status !== "rejected" && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setStatus(m.id, "rejected")} data-testid={`member-reject-${m.rider_code}`}>Not a member</Button>}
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

export default function AdminClubs() {
  const { user } = useAuth();
  const [clubs, setClubs] = useState(null);
  const [states, setStates] = useState([]);
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState(null);
  const [members, setMembers] = useState(null);
  const admin = hasRole(user, "registration_admin");
  const load = useCallback(() => { api.get("/admin/clubs/all").then((r) => setClubs(r.data)); api.get("/states").then((r) => setStates(r.data)); }, []);
  useEffect(() => { load(); }, [load]);
  if (!clubs) return <Spinner />;
  const mine = admin ? clubs : clubs.filter((c) => user.club_scope?.includes(c.id) || user.state_scope?.includes(c.state_id));
  const shown = mine.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  const stateName = (id) => states.find((s) => s.id === id)?.name || "—";
  const save = async () => {
    try { await (edit.id ? api.put(`/admin/clubs/${edit.id}`, edit) : api.post("/admin/clubs", edit)); toast.success("Club saved"); setEdit(null); load(); } catch (e) { toast.error(errMsg(e)); }
  };
  const spec = [["name", "Club name"], ["code", "Club code"], ["state_id", "State", "select", states.map((s) => ({ value: s.id, label: s.name }))],
    ["club_type", "Type", "select", [{ value: "NEAR", label: "NEAR club" }, { value: "NON_NEAR", label: "Non-NEAR North East club" }]],
    ["city", "City"], ["status", "Status", "select", [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]],
    ["contact_name", "Contact person"], ["contact_phone", "Contact phone"], ["whatsapp", "Club WhatsApp"], ["founded_year", "Founded", "number"], ["description", "Description", "textarea"]];
  return (
    <div>
      <PageHeader title="Clubs & states" sub="Club master, membership verification and state mapping.">
        {admin && <Button onClick={() => setEdit({ club_type: "NEAR", status: "active" })} data-testid="club-add"><Plus className="mr-1 h-4 w-4" />Add club</Button>}
      </PageHeader>
      <Tabs defaultValue="clubs">
        <TabsList><TabsTrigger value="clubs">Clubs</TabsTrigger>{admin && <TabsTrigger value="states" data-testid="tab-states">States</TabsTrigger>}</TabsList>
        <TabsContent value="clubs">
          <div className="relative mb-3 max-w-sm"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-9" placeholder="Search clubs" value={q} onChange={(e) => setQ(e.target.value)} data-testid="admin-club-search" /></div>
          {!shown.length ? <Empty title="No clubs in your scope" /> : (
            <div className="divide-y rounded-lg border bg-card">
              {shown.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm" data-testid={`admin-club-${c.id}`}>
                  <span><b>{c.name}</b><span className="block text-xs text-muted-foreground">{c.club_type === "NEAR" ? "NEAR" : "Non-NEAR"} · {stateName(c.state_id)} · {c.status}</span></span>
                  <span className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setMembers(c)} data-testid={`club-members-${c.id}`}>Members & join requests</Button>
                    {admin && <Button size="sm" variant="ghost" onClick={() => setEdit(c)} data-testid={`club-edit-${c.id}`}>Edit</Button>}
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
      <Dialog open={!!members} onOpenChange={(o) => !o && setMembers(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{members?.name} – members</DialogTitle></DialogHeader>
          {members && <Members club={members} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
