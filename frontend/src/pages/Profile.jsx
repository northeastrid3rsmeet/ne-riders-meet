import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle, Camera, IdCard, Loader2, Ticket } from "lucide-react";
import { api, errMsg, fmtDate, uploadFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Avatar, Empty, Field, Spinner, StatusPill } from "@/components/common";
import ProfileEditor from "@/components/ProfileEditor";
import PassCard from "@/components/PassCard";
import SupportPanel, { TransferButton } from "@/components/SupportPanel";
import { DeleteAccount, InstallApp } from "@/components/RiderTools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function Header({ user, refresh }) {
  const navigate = useNavigate();
  const ref = useRef();
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const rec = await uploadFile(file, "profile_photo");
      await api.put("/me/profile", { photo_path: rec.storage_path });
      await refresh();
      toast.success("Photo updated");
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <div className="overflow-hidden rounded-[18px] border border-[rgba(244,231,211,0.18)] bg-[#5a0d10] text-[#f4e7d3] shadow-[0_26px_55px_-38px_rgba(90,13,16,0.8)]">
      <div className="tribal-pattern h-2" />
      <div className="flex flex-col items-center gap-5 p-6 sm:flex-row sm:items-center sm:p-8">
        <div className="relative">
          <Avatar path={user.photo_path} name={user.name} className="h-28 w-28 border-4 border-white/80 text-3xl" />
          <button onClick={() => ref.current.click()} className="absolute bottom-1 right-1 rounded-full bg-[var(--chocolate)] p-2 shadow" aria-label="Change photo" data-testid="profile-photo-upload">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          </button>
          <input ref={ref} type="file" accept="image/*" className="hidden" onChange={pick} />
        </div>
        <div className="flex-1 text-center sm:text-left">
          <h1 className="font-serif-editorial text-4xl text-[#f4e7d3]" data-testid="profile-name">{user.name}</h1>
          <p className="tnum mt-1 text-[13px] font-extrabold uppercase tracking-[0.14em] text-[#f2c66b]" data-testid="profile-rider-code">{user.rider_code}</p>
          <p className="mt-1 text-sm text-[#f4e7d3]/80">{user.club_name ? `Member of ${user.club_name}` : "Independent rider"}</p>
        </div>
        <Button variant="secondary" className="bg-[var(--chocolate)] text-[var(--mustard)] hover:bg-[#5a0d10]" data-testid="view-digital-id" onClick={() => navigate("/id-card")}>
          <IdCard className="mr-2 h-4 w-4" />View Digital ID
        </Button>
      </div>
    </div>
  );
}

function MyNerm({ user }) {
  const navigate = useNavigate();
  const { site } = useAuth();
  const registerOpen = site?.settings?.register_buttons_open !== false;
  const [regs, setRegs] = useState(null);
  useEffect(() => { api.get("/me/registrations").then((r) => setRegs(r.data)); }, []);
  if (!regs) return <Spinner />;
  if (!regs.length) return <Empty title="You haven't registered for NERM yet" text={registerOpen ? "Register for this year's meet in a few steps." : "Registrations are closed for now."}
    action={registerOpen ? <Button data-testid="mynerm-register" onClick={() => navigate("/register")}>Register now</Button> : null} />;
  return (
    <div className="space-y-6">
      {regs.map((r) => (
        <div key={r.id} className="grid gap-6 rounded-lg border p-5 md:grid-cols-[1fr_auto]" data-testid={`mynerm-reg-${r.id}`}>
          <div>
            <p className="font-display text-xl font-bold text-primary">{r.event.title}</p>
            <p className="text-sm text-muted-foreground">{r.event.tagline}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3"><span className="text-sm">Registration status:</span><StatusPill status={r.status} /></div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">Registration ID</dt><dd className="tnum font-medium">{r.code}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Category</dt><dd className="font-medium">{r.package_name}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Phase</dt><dd className="font-medium">{r.phase_name || "—"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Submitted</dt><dd className="font-medium">{fmtDate(r.created_at)}</dd></div>
            </dl>
            {r.verification?.remarks && <p className="mt-4 rounded-md bg-[#fffbeb] p-3 text-sm text-[#854d0e]">Reviewer note: {r.verification.remarks}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm"><Link to={`/bookings/${r.booking_id}`} data-testid={`mynerm-booking-${r.id}`}>View booking & payment</Link></Button>
              {r.status === "NEEDS_INFORMATION" && (
                <Button size="sm" onClick={async () => { await api.post(`/registrations/${r.id}/resubmit`); toast.success("Resubmitted for verification"); setRegs(null); api.get("/me/registrations").then((x) => setRegs(x.data)); }} data-testid={`resubmit-${r.id}`}>I've updated my details – resubmit</Button>
              )}
              {registerOpen && <Button variant="ghost" size="sm" onClick={() => navigate("/register")}>Register for a friend</Button>}
              {r.status === "CONFIRMED" && <TransferButton reg={r} />}
              {["PENDING_VERIFICATION", "NEEDS_INFORMATION", "VERIFIED", "PAYMENT_PENDING"].includes(r.status) && (
                <Button size="sm" variant="ghost" className="text-destructive" data-testid={`withdraw-${r.id}`} onClick={async () => {
                  if (!window.confirm("Withdraw your registration from this booking?")) return;
                  try { await api.post(`/registrations/${r.id}/withdraw`); toast.success("Withdrawn"); setRegs(null); api.get("/me/registrations").then((x) => setRegs(x.data)); } catch (e) { toast.error(errMsg(e)); }
                }}>Withdraw</Button>
              )}
            </div>
          </div>
          <PassCard reg={r} rider={user} />
        </div>
      ))}
    </div>
  );
}

function Attendance() {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get("/me/attendance").then((r) => setRows(r.data)); }, []);
  if (!rows) return <Spinner />;
  if (!rows.length) return <Empty title="No past editions listed yet" text="The NERM team will add the history of past meets here." />;
  const save = async () => {
    setBusy(true);
    try {
      await api.put("/me/profile", { attended_years: rows.filter((r) => r.attended && !r.auto).map((r) => r.year) });
      toast.success("Attendance history saved");
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div>
      <p className="mb-4 text-sm text-muted-foreground">Attendance for editions registered through this app is applied automatically. Tick the earlier meets you attended.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((r, i) => (
          <label key={r.id} className={`flex items-start gap-3 rounded-lg border p-4 transition-colors ${r.attended ? "border-primary/50 bg-accent" : "bg-card"}`} data-testid={`attendance-${r.year}`}>
            <Checkbox checked={r.attended} disabled={r.auto} onCheckedChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, attended: !!v } : x)))} />
            <div>
              <p className="tnum font-semibold">{r.year}</p>
              <p className="text-sm">{r.venue || "—"}</p>
              <p className="text-xs text-muted-foreground">{r.host_club}</p>
            </div>
          </label>
        ))}
      </div>
      <Button className="mt-4" onClick={save} disabled={busy} data-testid="attendance-save">Save attendance</Button>
    </div>
  );
}

function Security() {
  const [f, setF] = useState({ current_password: "", new_password: "" });
  const save = async (e) => {
    e.preventDefault();
    try { const r = await api.post("/auth/change-password", f); localStorage.setItem("nerm_token", r.data.token); toast.success("Password changed – other devices are signed out"); setF({ current_password: "", new_password: "" }); } catch (err) { toast.error(errMsg(err)); }
  };
  return (
    <form onSubmit={save} className="max-w-sm space-y-4">
      <Field label="Current password"><Input type="password" value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} required data-testid="pw-current" /></Field>
      <Field label="New password" hint="At least 8 characters"><Input type="password" minLength={8} value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} required data-testid="pw-new" /></Field>
      <Button type="submit" data-testid="pw-save">Change password</Button>
    </form>
  );
}

export default function Profile() {
  const { user, refresh } = useAuth();
  const [params] = useSearchParams();
  const [clubName, setClubName] = useState(null);
  const [tab, setTab] = useState(null);
  const urlTab = params.get("tab");
  useEffect(() => { if (urlTab) setTab(urlTab); }, [urlTab]);
  useEffect(() => {
    if (user?.club_id) api.get("/clubs").then((r) => setClubName(r.data.find((c) => c.id === user.club_id)?.name));
  }, [user?.club_id]);
  if (!user) return <Spinner />;
  const missing = user.profile_missing || [];
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Header user={{ ...user, club_name: clubName }} refresh={refresh} />
      <div className="mt-4"><InstallApp /></div>
      {missing.length > 0 && (
        <div className="mt-4 flex items-start gap-3 rounded-lg border border-[#f5e1a4] bg-[#fffbeb] p-4 text-sm text-[#854d0e]" data-testid="profile-incomplete-banner">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="font-semibold">Complete your profile to register for NERM. Missing: {missing.join(", ")}</span>
        </div>
      )}
      <Tabs value={tab || params.get("tab") || (params.get("edit") || missing.length ? "details" : "nerm")} onValueChange={setTab} className="mt-6">
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 bg-secondary p-1">
          <TabsTrigger value="nerm" data-testid="tab-mynerm"><Ticket className="mr-1.5 h-4 w-4" />My NERM</TabsTrigger>
          <TabsTrigger value="details" data-testid="tab-details">Profile details</TabsTrigger>
          <TabsTrigger value="attendance" data-testid="tab-attendance">Attendance history</TabsTrigger>
          <TabsTrigger value="support" data-testid="tab-support">Support</TabsTrigger>
          <TabsTrigger value="security" data-testid="tab-security">Password</TabsTrigger>
        </TabsList>
        <div className="mt-4 rounded-lg border bg-card p-4 sm:p-6">
          <TabsContent value="nerm" className="mt-0"><MyNerm user={user} /></TabsContent>
          <TabsContent value="details" className="mt-0">
            <ProfileEditor profile={user} onSave={async (b) => { await api.put("/me/profile", b); await refresh(); }} />
          </TabsContent>
          <TabsContent value="attendance" className="mt-0"><Attendance /></TabsContent>
          <TabsContent value="support" className="mt-0"><SupportPanel user={user} /></TabsContent>
          <TabsContent value="security" className="mt-0"><Security /><DeleteAccount /></TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
