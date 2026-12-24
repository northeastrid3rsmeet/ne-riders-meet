import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Bell as BellIcon, Bike, CalendarDays, Facebook, HelpCircle, Home, IdCard, Instagram, LayoutDashboard, LifeBuoy, LogOut, Mail, MapPin, Menu, MessageCircle, Phone, Radar, Route, ScanLine, Ticket, User, Users, Youtube } from "lucide-react";
import { MySos, SosFab } from "@/components/RiderTools";
import { useAuth } from "@/context/AuthContext";
import { Avatar, Logo } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api, fmtDate, hasRole, publicFile } from "@/lib/api";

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
  const ev = site?.event;
  const social = [[s.facebook, Facebook, "Facebook"], [s.instagram, Instagram, "Instagram"], [s.youtube, Youtube, "YouTube"],
    [s.whatsapp && `https://wa.me/${s.whatsapp.replace(/\D/g, "")}`, MessageCircle, "WhatsApp"]].filter(([u]) => u);
  const links = [["/register", "Register for NERM"], ["/rides", "Club rides"], ["/clubs", "Clubs directory"], ["/register-club", "Register your club"], ["/help", "Help & FAQs"]];
  return (
    <footer className="mt-12" data-testid="site-footer">
      {ev && <div className="mx-auto max-w-3xl px-4">
        <div className="relative -mb-10 flex flex-col items-start gap-4 overflow-hidden rounded-2xl bg-primary p-6 text-primary-foreground shadow-xl sm:flex-row sm:items-center" data-testid="footer-cta">
          {ev.host_logo_path && <img src={publicFile(ev.host_logo_path)} alt="" className="h-14 w-14 rounded-full bg-white object-contain p-1" />}
          <div className="flex-1"><p className="font-display text-2xl font-bold leading-tight">Ride into {ev.title}</p>
            <p className="text-sm opacity-90">{[ev.venue, ev.start_date && fmtDate(ev.start_date), ev.host_club && `Hosted by ${ev.host_club}`].filter(Boolean).join(" · ")}</p></div>
          <Link to="/register" className="rounded-full bg-[var(--mustard)] px-5 py-2.5 text-sm font-bold text-[var(--chocolate)] transition-transform hover:scale-105" data-testid="footer-register">Register now</Link>
        </div>
      </div>}
      <div className="tribal-band" />
      <div className="tribal-pattern text-[#f4e7d3]">
        <div className={`mx-auto grid max-w-3xl gap-8 px-6 pb-8 sm:grid-cols-2 ${ev ? "pt-16" : "pt-10"}`}>
          <div>
            <div className="flex items-center gap-3">
              {s.logo_url && <span className="rounded-lg bg-white p-1"><img src={s.logo_url} alt="" className="h-12 w-auto" /></span>}
              <p className="font-display text-xl font-bold leading-tight text-[var(--mustard)]">{s.site_name || "North East Riders Meet"}</p>
            </div>
            <p className="mt-3 text-sm italic opacity-80">“{s.tagline || "When we meet, we Grow"}”</p>
            <p className="mt-2 text-xs opacity-70">The annual meet of riding clubs across the eight states of North East India.</p>
            {social.length > 0 && <div className="mt-4 flex gap-2">{social.map(([u, Icon, l]) => (
              <a key={l} href={u} target="_blank" rel="noreferrer" aria-label={l} className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/5 transition-colors hover:bg-[var(--mustard)] hover:text-[var(--chocolate)]" data-testid={`footer-social-${l.toLowerCase()}`}><Icon className="h-4 w-4" /></a>))}</div>}
          </div>
          <div className="grid grid-cols-2 gap-6 text-sm">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-[var(--mustard)]">Explore</p>
              <div className="flex flex-col gap-1.5 opacity-90">{links.map(([to, l]) => <Link key={to} to={to} className="transition-colors hover:text-[var(--mustard)]">{l}</Link>)}</div>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-[var(--mustard)]">Contact</p>
              <div className="flex flex-col gap-1.5 opacity-90">
                {s.contact_email && <a href={`mailto:${s.contact_email}`} className="flex items-center gap-1.5 break-all hover:text-[var(--mustard)]"><Mail className="h-3.5 w-3.5 shrink-0" />{s.contact_email}</a>}
                {s.contact_phone && <a href={`tel:${s.contact_phone}`} className="flex items-center gap-1.5 hover:text-[var(--mustard)]"><Phone className="h-3.5 w-3.5" />{s.contact_phone}</a>}
                {ev?.venue && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 shrink-0" />{ev.venue}</span>}
              </div>
            </div>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-6 py-4 text-xs opacity-70">
            <span>© {new Date().getFullYear()} {s.footer_text || "North East Riders Meet"}</span>
            <span>Ride safe · Ride together</span>
          </div>
        </div>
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
