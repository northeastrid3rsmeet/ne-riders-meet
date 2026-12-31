import { createContext, useContext, useEffect, useState } from "react";
import { toast } from "sonner";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { BarChart3, CalendarCog, Download, ClipboardCheck, FileText, History, LayoutDashboard, LayoutTemplate, LifeBuoy, ListChecks, Mail, KeyRound, Menu, MessageCircle, Repeat, ScanLine, ShoppingBag, Users, UsersRound, Wallet } from "lucide-react";
import { api, hasRole } from "@/lib/api";
import { ADMIN_ROUTES as A } from "@/lib/routes";
import { useAuth } from "@/context/AuthContext";
import { Spinner } from "@/components/common";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const Ctx = createContext(null);
export const useAdmin = () => useContext(Ctx);

const REVIEW = ["registration_admin", "state_spoc", "club_moderator", "coordinator"];
const GROUPS = [
  ["Overview", [{ to: A.root, label: "Dashboard", icon: LayoutDashboard, end: true, roles: ["registration_admin", "finance_admin", "auditor", ...REVIEW] }]],
  ["Registrations", [
    { to: A.verification, label: "Verification queue", icon: ClipboardCheck, roles: REVIEW },
    { to: A.registrations, label: "Registrations", icon: ListChecks, roles: ["registration_admin", "finance_admin", "auditor", ...REVIEW] },
    { to: A.gate, label: "Gate scanner", icon: ScanLine, roles: ["gate_scanner", "registration_admin"] },
    { to: A.transfers, label: "Slot transfers", icon: Repeat, roles: ["registration_admin"] }]],
  ["Money", [
    { to: A.payments, label: "Payments", icon: Wallet, roles: ["finance_admin", "registration_admin", "auditor"] },
    { to: A.store, label: "Store", icon: ShoppingBag, roles: ["registration_admin", "finance_admin", "auditor"] },
    { to: A.emails, label: "Email outbox", icon: Mail, roles: ["registration_admin", "finance_admin"] }]],
  ["Clubs & riders", [
    { to: A.clubs, label: "Clubs & states", icon: UsersRound, roles: ["registration_admin", "club_moderator", "state_spoc"] },
    { to: A.clubLogins, label: "NEAR club logins", icon: KeyRound, roles: [] },
    { to: A.members, label: "Riders & roles", icon: Users, roles: ["registration_admin"] },
    { to: A.support, label: "Support & tickets", icon: LifeBuoy, roles: ["registration_admin", "club_moderator", "state_spoc"] }]],
  ["Event & content", [
    { to: A.events, label: "Events & pricing", icon: CalendarCog, roles: ["registration_admin"] },
    { to: A.content, label: "Site content & help", icon: FileText, roles: ["registration_admin"] },
    { to: A.templates, label: "Templates", icon: LayoutTemplate, roles: ["registration_admin"] },
    { to: A.liveChat, label: "Live chat", icon: MessageCircle, roles: ["registration_admin"] }]],
  ["Reports", [
    { to: A.reports, label: "Reports", icon: BarChart3, roles: ["registration_admin", "finance_admin", "auditor"] },
    { to: A.audit, label: "Audit log", icon: History, roles: ["auditor"] },
    { to: A.downloads, label: "Downloads", icon: Download, roles: ["registration_admin"] }]],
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
          <p className="admin-nav__group">{t}</p>
          <nav className="admin-nav flex flex-col gap-0.5">
            {items.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.end} onClick={onPick} data-testid={`admin-nav-${i.label.toLowerCase().replace(/[^a-z]+/g, "-")}`}
                className={({ isActive }) => `admin-nav__link${isActive ? " is-active" : ""}`}>
                <i.icon className="h-4 w-4" />{i.label}
              </NavLink>))}
          </nav>
        </div>))}
      {!groups.length && (
        <div className="admin-nav__empty" data-testid="admin-nav-empty">
          <p className="font-serif-editorial text-lg text-[#8c0f15]">No admin tools yet</p>
          <p className="mt-1 text-xs text-muted-foreground">Your account has no staff permissions assigned. Ask an admin to grant a role.</p>
        </div>
      )}
    </div>
  );
}

export default function AdminLayout({ children }) {
  const { user } = useAuth();
  const loc = useLocation();
  const [open, setOpenRaw] = useState(false);
  const setOpen = (v) => { if (v) toast.dismiss(); setOpenRaw(v); };
  useEffect(() => {
    document.body.classList.toggle("admin-menu-open", open);
    return () => document.body.classList.remove("admin-menu-open");
  }, [open]);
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
      <div className={`admin-shell flex flex-col gap-4 px-4 py-4 lg:flex-row lg:gap-6 lg:py-6${open ? " is-menu-open" : ""}`}>
        <div className="admin-bar sticky top-0 z-30 -mx-4 flex items-center gap-2 border-b px-4 py-2.5 lg:hidden" data-testid="admin-mobile-bar">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger className="admin-bar__trigger" data-testid="admin-menu-trigger"><Menu className="h-4 w-4" />Admin menu</SheetTrigger>
            <SheetContent side="left" className="site-drawer admin-drawer" data-testid="admin-menu-sheet">
              <SheetTitle className="sr-only">Admin menu</SheetTitle>
              <div className="site-drawer__head">
                <div>
                  <p className="site-drawer__eyebrow">NERM · Staff</p>
                  <p className="site-drawer__title">Admin menu</p>
                </div>
              </div>
              <AdminNav {...navProps} onPick={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <p className="min-w-0 flex-1 truncate font-serif-editorial text-lg text-[#8c0f15]" data-testid="admin-current-page">{current?.label || "Admin"}</p>
        </div>
        <aside className="hidden lg:block lg:w-60 lg:shrink-0">
          <div className="admin-side rounded-[18px] border p-3 lg:sticky lg:top-20">
            <AdminNav {...navProps} />
          </div>
        </aside>
        <section className="min-w-0 flex-1">{children ?? <Outlet />}</section>
      </div>
    </Ctx.Provider>
  );
}
