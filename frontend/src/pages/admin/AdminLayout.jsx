import { createContext, useContext, useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { BarChart3, CalendarCog, ClipboardCheck, FileText, History, LayoutDashboard, LifeBuoy, ListChecks, Mail, KeyRound, Repeat, ScanLine, Users, UsersRound, Wallet } from "lucide-react";
import { api, hasRole } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Spinner } from "@/components/common";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const Ctx = createContext(null);
export const useAdmin = () => useContext(Ctx);

const ITEMS = [
  { to: "/admin", label: "Dashboard", icon: LayoutDashboard, end: true, roles: ["registration_admin", "finance_admin", "auditor", "state_spoc", "club_moderator", "coordinator"] },
  { to: "/admin/verification", label: "Verification queue", icon: ClipboardCheck, roles: ["registration_admin", "state_spoc", "club_moderator", "coordinator"] },
  { to: "/admin/registrations", label: "Registrations", icon: ListChecks, roles: ["registration_admin", "finance_admin", "auditor", "state_spoc", "club_moderator", "coordinator"] },
  { to: "/admin/payments", label: "Payments", icon: Wallet, roles: ["finance_admin", "registration_admin", "auditor"] },
  { to: "/admin/gate", label: "Gate scanner", icon: ScanLine, roles: ["gate_scanner", "registration_admin"] },
  { to: "/admin/events", label: "Events & pricing", icon: CalendarCog, roles: ["registration_admin"] },
  { to: "/admin/clubs", label: "Clubs & states", icon: UsersRound, roles: ["registration_admin", "club_moderator", "state_spoc"] },
  { to: "/admin/transfers", label: "Slot transfers", icon: Repeat, roles: ["registration_admin"] },
  { to: "/admin/emails", label: "Email outbox", icon: Mail, roles: ["registration_admin", "finance_admin"] },
  { to: "/admin/club-logins", label: "NEAR club logins", icon: KeyRound, roles: [] },
  { to: "/admin/support", label: "Support & tickets", icon: LifeBuoy, roles: ["registration_admin", "club_moderator", "state_spoc"] },
  { to: "/admin/members", label: "Riders & roles", icon: Users, roles: ["registration_admin"] },
  { to: "/admin/content", label: "Site content & help", icon: FileText, roles: ["registration_admin"] },
  { to: "/admin/reports", label: "Reports", icon: BarChart3, roles: ["registration_admin", "finance_admin", "auditor"] },
  { to: "/admin/audit", label: "Audit log", icon: History, roles: ["auditor"] },
];

export default function AdminLayout() {
  const { user } = useAuth();
  const [events, setEvents] = useState(null);
  const [eventId, setEventIdRaw] = useState(localStorage.getItem("nerm_admin_event") || "");
  const setEventId = (id) => { localStorage.setItem("nerm_admin_event", id); setEventIdRaw(id); };
  const loadEvents = () => api.get("/admin/events").then((r) => {
    setEvents(r.data);
    if (r.data.length && !r.data.some((e) => e.id === localStorage.getItem("nerm_admin_event"))) setEventId(r.data[0].id);
  });
  useEffect(() => { loadEvents(); }, []);
  if (!events) return <Spinner />;
  const items = ITEMS.filter((i) => hasRole(user, ...i.roles));
  return (
    <Ctx.Provider value={{ events, eventId, setEventId, loadEvents, event: events.find((e) => e.id === eventId) }}>
      <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-4 py-6 lg:flex-row lg:px-6">
        <aside className="lg:w-60 lg:shrink-0">
          <div className="rounded-lg border bg-card p-3 lg:sticky lg:top-24">
            <p className="px-2 text-xs font-medium text-muted-foreground">Event</p>
            <Select value={eventId} onValueChange={setEventId}>
              <SelectTrigger className="mt-1" data-testid="admin-event-select"><SelectValue placeholder="Select event" /></SelectTrigger>
              <SelectContent>{events.map((e) => <SelectItem key={e.id} value={e.id}>{e.title}</SelectItem>)}</SelectContent>
            </Select>
            <nav className="mt-3 flex gap-1 overflow-x-auto lg:flex-col">
              {items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.end} data-testid={`admin-nav-${i.label.toLowerCase().replace(/[^a-z]+/g, "-")}`}
                  className={({ isActive }) => `flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors ${isActive ? "bg-accent font-medium text-accent-foreground" : "hover:bg-secondary"}`}>
                  <i.icon className="h-4 w-4 text-primary" />{i.label}
                </NavLink>
              ))}
            </nav>
          </div>
        </aside>
        <section className="min-w-0 flex-1"><Outlet /></section>
      </div>
    </Ctx.Provider>
  );
}
