import { createContext, useContext, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { BarChart3, CalendarCog, Download, ClipboardCheck, FileText, History, LayoutDashboard, LayoutTemplate, LifeBuoy, ListChecks, Mail, KeyRound, Menu, Repeat, ScanLine, ShoppingBag, Users, UsersRound, Wallet } from "lucide-react";
import { api, hasRole } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Spinner } from "@/components/common";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const Ctx = createContext(null);
export const useAdmin = () => useContext(Ctx);

const REVIEW = ["registration_admin", "state_spoc", "club_moderator", "coordinator"];
const GROUPS = [
  ["Overview", [{ to: "/admin", label: "Dashboard", icon: LayoutDashboard, end: true, roles: ["registration_admin", "finance_admin", "auditor", ...REVIEW] }]],
  ["Registrations", [
    { to: "/admin/verification", label: "Verification queue", icon: ClipboardCheck, roles: REVIEW },
    { to: "/admin/registrations", label: "Registrations", icon: ListChecks, roles: ["registration_admin", "finance_admin", "auditor", ...REVIEW] },
    { to: "/admin/gate", label: "Gate scanner", icon: ScanLine, roles: ["gate_scanner", "registration_admin"] },
    { to: "/admin/transfers", label: "Slot transfers", icon: Repeat, roles: ["registration_admin"] }]],
  ["Money", [
    { to: "/admin/payments", label: "Payments", icon: Wallet, roles: ["finance_admin", "registration_admin", "auditor"] },
    { to: "/admin/store", label: "Store", icon: ShoppingBag, roles: ["registration_admin", "finance_admin", "auditor"] },
    { to: "/admin/emails", label: "Email outbox", icon: Mail, roles: ["registration_admin", "finance_admin"] }]],
  ["Clubs & riders", [
    { to: "/admin/clubs", label: "Clubs & states", icon: UsersRound, roles: ["registration_admin", "club_moderator", "state_spoc"] },
    { to: "/admin/club-logins", label: "NEAR club logins", icon: KeyRound, roles: [] },
    { to: "/admin/members", label: "Riders & roles", icon: Users, roles: ["registration_admin"] },
    { to: "/admin/support", label: "Support & tickets", icon: LifeBuoy, roles: ["registration_admin", "club_moderator", "state_spoc"] }]],
  ["Event & content", [
    { to: "/admin/events", label: "Events & pricing", icon: CalendarCog, roles: ["registration_admin"] },
    { to: "/admin/content", label: "Site content & help", icon: FileText, roles: ["registration_admin"] },
    { to: "/admin/templates", label: "Templates", icon: LayoutTemplate, roles: ["registration_admin"] }]],
  ["Reports", [
    { to: "/admin/reports", label: "Reports", icon: BarChart3, roles: ["registration_admin", "finance_admin", "auditor"] },
    { to: "/admin/audit", label: "Audit log", icon: History, roles: ["auditor"] },
    { to: "/admin/downloads", label: "Downloads", icon: Download, roles: ["registration_admin"] }]],
];

function AdminNav({ user, events, eventId, setEventId, onPick }) {
  const groups = GROUPS.map(([t, items]) => [t, items.filter((i) => hasRole(user, ...i.roles))]).filter(([, items]) => items.length);
  return (
    <div className="space-y-4">
      <div>
        <p className="px-2 text-xs font-medium text-muted-foreground">Event</p>
        <Select value={eventId} onValueChange={setEventId}>
          <SelectTrigger className="mt-1 h-auto min-h-9 py-2 text-left whitespace-normal [&>span]:line-clamp-2 [&>span]:whitespace-normal" data-testid="admin-event-select"><SelectValue placeholder="Select event" /></SelectTrigger>
          <SelectContent>{events.map((e) => <SelectItem key={e.id} value={e.id}>{e.title}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {groups.map(([t, items]) => (
        <div key={t}>
          <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">{t}</p>
          <nav className="flex flex-col gap-0.5">
            {items.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.end} onClick={onPick} data-testid={`admin-nav-${i.label.toLowerCase().replace(/[^a-z]+/g, "-")}`}
                className={({ isActive }) => `flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors ${isActive ? "bg-accent font-medium text-accent-foreground" : "hover:bg-secondary"}`}>
                <i.icon className="h-4 w-4 text-primary" />{i.label}
              </NavLink>))}
          </nav>
        </div>))}
    </div>
  );
}

export default function AdminLayout() {
  const { user } = useAuth();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState(null);
  const [eventId, setEventIdRaw] = useState(localStorage.getItem("nerm_admin_event") || "");
  const setEventId = (id) => { localStorage.setItem("nerm_admin_event", id); setEventIdRaw(id); };
  const loadEvents = () => api.get("/admin/events").then((r) => {
    setEvents(r.data);
    if (r.data.length && !r.data.some((e) => e.id === localStorage.getItem("nerm_admin_event"))) setEventId(r.data[0].id);
  });
  useEffect(() => { loadEvents(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!events) return <Spinner />;
  const current = GROUPS.flatMap(([, items]) => items).filter((i) => i.end ? loc.pathname === i.to : loc.pathname.startsWith(i.to)).pop();
  const navProps = { user, events, eventId, setEventId };
  return (
    <Ctx.Provider value={{ events, eventId, setEventId, loadEvents, event: events.find((e) => e.id === eventId) }}>
      <div className="flex flex-col gap-4 px-4 py-4 lg:flex-row lg:gap-6 lg:py-6">
        <div className="sticky top-14 z-30 -mx-4 flex items-center gap-3 border-b bg-background/95 px-4 py-2 backdrop-blur lg:hidden" data-testid="admin-mobile-bar">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-medium" data-testid="admin-menu-trigger"><Menu className="h-4 w-4" />Admin menu</SheetTrigger>
            <SheetContent side="left" className="w-72 overflow-y-auto" data-testid="admin-menu-sheet">
              <SheetTitle className="mb-4 font-display">NERM admin</SheetTitle>
              <AdminNav {...navProps} onPick={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <p className="truncate text-sm font-semibold" data-testid="admin-current-page">{current?.label || "Admin"}</p>
        </div>
        <aside className="hidden lg:block lg:w-56 lg:shrink-0">
          <div className="rounded-xl border bg-card p-3 lg:sticky lg:top-20"><AdminNav {...navProps} /></div>
        </aside>
        <section className="min-w-0 flex-1"><Outlet /></section>
      </div>
    </Ctx.Provider>
  );
}
