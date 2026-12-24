import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Bell as BellIcon, Bike, CalendarDays, HelpCircle, Home, IdCard, LayoutDashboard, LifeBuoy, LogOut, Menu, Radar, Route, ScanLine, Ticket, User, Users } from "lucide-react";
import { MySos, SosFab } from "@/components/RiderTools";
import { useAuth } from "@/context/AuthContext";
import { Avatar, Logo } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api, hasRole } from "@/lib/api";

const links = (user) => [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/register", label: "Register", icon: Bike },
  { to: "/clubs", label: "Clubs", icon: Users },
  { to: "/rides", label: "Rides", icon: Route },
  { to: "/help", label: "Help", icon: HelpCircle },
  ...(user ? [{ to: "/profile", label: "My NERM", icon: Ticket }] : []),
  ...(user?.roles?.length ? [{ to: "/admin", label: "Admin", icon: LayoutDashboard }] : []),
];

const navCls = ({ isActive }) =>
  `flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${isActive ? "bg-accent text-accent-foreground" : "text-foreground/80 hover:bg-secondary"}`;

function Bell() {
  const nav = useNavigate();
  const [items, setItems] = useState([]);
  useEffect(() => {
    const load = () => api.get("/me/notifications").then((r) => setItems(r.data)).catch(() => {});
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);
  const unread = items.filter((n) => !n.read).length;
  const sos = items.some((n) => !n.read && n.kind === "sos");
  return (
    <DropdownMenu onOpenChange={(o) => { if (o && unread) { api.post("/me/notifications/read"); setItems(items.map((n) => ({ ...n, read: true }))); } }}>
      <DropdownMenuTrigger className="relative rounded-md p-2 hover:bg-secondary" aria-label="Notifications" data-testid="notifications-bell">
        <BellIcon className={`h-5 w-5 ${sos ? "text-[#b91c1c]" : ""}`} />{unread > 0 && <span className={`absolute right-1 top-1 h-2 w-2 rounded-full ${sos ? "animate-ping bg-[#b91c1c]" : "bg-primary"}`} data-testid="notifications-unread" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        {!items.length && <p className="px-2 py-3 text-sm text-muted-foreground">Nothing yet</p>}
        {items.slice(0, 10).map((n) => (
          <p key={n.id} onClick={() => n.link && nav(n.link)} className={`border-t px-2 py-2 text-sm ${n.kind === "sos" ? "cursor-pointer font-medium text-[#b91c1c]" : ""}`} data-testid={`notification-${n.id}`}>{n.text}</p>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ user, signOut }) {
  const nav = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="rounded-full ring-offset-2 focus:outline-none focus:ring-2 focus:ring-primary" data-testid="user-menu-trigger">
        <Avatar path={user.photo_path} name={user.name} className="h-9 w-9 text-sm" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <p className="truncate">{user.name}</p>
          <p className="text-xs font-normal text-muted-foreground">{user.rider_code}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => nav("/profile")} data-testid="menu-profile"><User className="mr-2 h-4 w-4" />Profile</DropdownMenuItem>
        <DropdownMenuItem onClick={() => nav("/id-card")} data-testid="menu-id-card"><IdCard className="mr-2 h-4 w-4" />Digital Rider ID</DropdownMenuItem>
        <DropdownMenuItem onClick={() => nav("/bookings")} data-testid="menu-bookings"><Ticket className="mr-2 h-4 w-4" />My bookings</DropdownMenuItem>
        <DropdownMenuItem onClick={() => nav("/profile?tab=support")} data-testid="menu-support"><LifeBuoy className="mr-2 h-4 w-4" />Contact support</DropdownMenuItem>
        {hasRole(user, "gate_scanner", "registration_admin") && (
          <DropdownMenuItem onClick={() => nav("/gate")} data-testid="menu-gate"><ScanLine className="mr-2 h-4 w-4" />Gate scanner</DropdownMenuItem>
        )}
        {hasRole(user, "registration_admin", "club_moderator") && (
          <DropdownMenuItem onClick={() => nav("/sos-monitor")} data-testid="menu-sos-monitor"><Radar className="mr-2 h-4 w-4" />SOS Monitor</DropdownMenuItem>
        )}
        {hasRole(user, "registration_admin", "club_moderator") && (
          <DropdownMenuItem onClick={() => nav("/club-approvals")} data-testid="menu-club-approvals"><Users className="mr-2 h-4 w-4" />Club approvals</DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => { signOut(); nav("/"); }} data-testid="menu-logout"><LogOut className="mr-2 h-4 w-4" />Log out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TopNav() {
  const { user, signOut } = useAuth();
  return (
    <header className="sticky top-0 z-40 border-b bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
        <Link to="/" className="flex items-center gap-2" data-testid="nav-logo"><Logo className="h-10" /></Link>
        <div className="ml-auto flex items-center gap-2">
          {user ? <><Bell /><UserMenu user={user} signOut={signOut} /></> : (
            <>
              <Button asChild variant="ghost" size="sm" data-testid="nav-login"><Link to="/login">Log in</Link></Button>
              <Button asChild size="sm" data-testid="nav-signup"><Link to="/signup">Join</Link></Button>
            </>
          )}
          <Sheet>
            <SheetTrigger className="rounded-xl border p-2" aria-label="Menu" data-testid="mobile-menu-trigger"><Menu className="h-5 w-5" /></SheetTrigger>
            <SheetContent side="right" className="w-72">
              <div className="mb-6"><Logo className="h-14" /></div>
              <nav className="flex flex-col gap-1">
                {links(user).map((l) => (
                  <SheetClose asChild key={l.to}><NavLink to={l.to} end={l.end} className={navCls}><l.icon className="h-4 w-4 text-primary" />{l.label}</NavLink></SheetClose>
                ))}
                <SheetClose asChild><NavLink to="/register-club" className={navCls} data-testid="menu-register-club"><Users className="h-4 w-4 text-primary" />Register your club</NavLink></SheetClose>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}

const TABS = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/rides", label: "Rides", icon: CalendarDays },
  { to: "/register", label: "NERM", icon: Bike, center: true },
  { to: "/clubs", label: "Clubs", icon: Users },
  { to: "/profile", label: "Profile", icon: User },
];

function BottomNav() {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 backdrop-blur" data-testid="bottom-nav">
      <div className="mx-auto grid h-16 max-w-3xl grid-cols-5 items-end pb-2">
        {TABS.map((t) => t.center ? (
          <NavLink key={t.to} to={t.to} className="flex flex-col items-center" data-testid="tab-nerm">
            <span className="-mt-7 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg ring-4 ring-card transition-transform hover:-translate-y-0.5"><t.icon className="h-6 w-6" /></span>
            <span className="mt-0.5 text-[11px] font-semibold">{t.label}</span>
          </NavLink>
        ) : (
          <NavLink key={t.to} to={t.to} end={t.end} data-testid={`tab-${t.label.toLowerCase()}`}
            className={({ isActive }) => `flex flex-col items-center gap-0.5 text-[11px] font-medium transition-colors ${isActive ? "text-primary" : "text-muted-foreground"}`}>
            <t.icon className="h-5 w-5" />{t.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export function Footer() {
  const { site } = useAuth();
  const s = site?.settings || {};
  return (
    <footer className="mt-10">
      <div className="tribal-band" />
      <div className="tribal-pattern text-[#f4e7d3]">
        <div className="mx-auto grid max-w-3xl gap-8 px-6 py-10 sm:grid-cols-3">
          <div>
            <p className="font-display text-xl font-bold text-[var(--mustard)]">{s.site_name || "North East Riders Meet"}</p>
            <p className="mt-2 text-sm italic opacity-80">“{s.tagline || "When we meet, we Grow"}”</p>
          </div>
          <div className="text-sm">
            <p className="mb-2 font-semibold text-[var(--mustard)]">Quick links</p>
            <div className="flex flex-col gap-1 opacity-90">
              <Link to="/register" className="hover:underline">Register for NERM</Link>
              <Link to="/help" className="hover:underline">Help & FAQs</Link>
              <Link to="/clubs" className="hover:underline">Clubs directory</Link>
            </div>
          </div>
          <div className="text-sm">
            <p className="mb-2 font-semibold text-[var(--mustard)]">Contact</p>
            <div className="flex flex-col gap-1 opacity-90">
              {s.contact_email && <a href={`mailto:${s.contact_email}`}>{s.contact_email}</a>}
              {s.contact_phone && <span>{s.contact_phone}</span>}
              {s.whatsapp && <a href={`https://wa.me/${s.whatsapp.replace(/\D/g, "")}`}>WhatsApp</a>}
              {s.facebook && <a href={s.facebook} target="_blank" rel="noreferrer">Facebook</a>}
              {s.instagram && <a href={s.instagram} target="_blank" rel="noreferrer">Instagram</a>}
              {s.youtube && <a href={s.youtube} target="_blank" rel="noreferrer">YouTube</a>}
            </div>
          </div>
        </div>
        <p className="border-t border-white/10 py-4 text-center text-xs opacity-70">© {new Date().getFullYear()} {s.footer_text || "North East Riders Meet"}</p>
      </div>
    </footer>
  );
}

export default function SiteLayout() {
  const { pathname } = useLocation();
  return (
    <div className="flex min-h-screen flex-col bg-background pb-20">
      <TopNav />
      <MySos />
      <main className={`mx-auto w-full flex-1 ${pathname.startsWith("/admin") ? "max-w-7xl" : "max-w-3xl"}`}><Outlet /></main>
      <SosFab />
      <Footer />
      <BottomNav />
    </div>
  );
}
