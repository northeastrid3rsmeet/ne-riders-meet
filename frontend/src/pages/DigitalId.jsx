import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Printer } from "lucide-react";
import { api, publicFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Avatar, Spinner, StatusPill } from "@/components/common";
import { Button } from "@/components/ui/button";

export default function DigitalId() {
  const { user, site } = useAuth();
  const [meta, setMeta] = useState({ club: null, state: null });
  useEffect(() => {
    if (!user) return;
    Promise.all([api.get("/clubs"), api.get("/states")]).then(([c, s]) => setMeta({
      club: c.data.find((x) => x.id === user.club_id), state: s.data.find((x) => x.id === user.state_id),
    }));
  }, [user]);
  if (!user) return <Spinner />;
  const ec = user.emergency_contacts?.[0];
  const place = [user.city || user.district, meta.state?.code !== "OT" ? meta.state?.name : null].filter(Boolean).join(", ") || user.country || "—";
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <div className="overflow-hidden rounded-2xl border-2 border-[var(--chocolate)] bg-white shadow-lg" data-testid="digital-id-card">
        <div className="tribal-band" />
        <div className="tribal-pattern flex items-center gap-3 px-5 py-4">
          <div className="rounded-md bg-white p-1"><img src={site.settings?.logo_url} alt="" className="h-12 w-auto" /></div>
          <div className="flex-1 text-[#f4e7d3]">
            <p className="font-display text-lg font-bold text-[var(--mustard)]">NERM Rider ID</p>
            <p className="text-xs opacity-80">Permanent rider identity</p>
          </div>
          {meta.club?.logo_path && user.club_status === "verified" && <div className="rounded-full bg-white p-1" data-testid="id-club-logo"><img src={publicFile(meta.club.logo_path)} alt={meta.club.name} className="h-14 w-14 rounded-full object-contain" /></div>}
        </div>
        <div className="grid gap-5 p-5 sm:grid-cols-[auto_1fr]">
          <Avatar path={user.photo_path} name={user.name} className="h-28 w-28 rounded-xl text-3xl" />
          <div className="space-y-1">
            <p className="text-xl font-semibold">{user.name}</p>
            <p className="tnum text-lg font-bold tracking-widest text-primary" data-testid="id-rider-code">{user.rider_code}</p>
            <p className="text-sm">{meta.club?.name || "Independent rider"}</p>
            {user.club_id && <StatusPill status={user.club_status} />}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 border-t px-5 py-4 text-sm">
          <div><p className="text-xs text-muted-foreground">Blood group</p><p className="font-semibold text-[#991b1b]" data-testid="id-blood">{user.blood_group || "—"}</p></div>
          <div><p className="text-xs text-muted-foreground">Driving licence no.</p><p className="tnum font-medium" data-testid="id-dl">{user.dl_number || "—"}</p></div>
          <div><p className="text-xs text-muted-foreground">City / state</p><p className="font-medium">{place}</p></div>
          <div><p className="text-xs text-muted-foreground">Emergency contact</p><p className="font-medium">{ec ? `${ec.name}${ec.relation ? ` (${ec.relation})` : ""} · ${ec.phone}` : "—"}</p></div>
        </div>
        <div className="flex flex-col items-center border-t px-5 py-5" data-testid="id-qr">
          <QRCodeSVG value={user.rider_code} size={120} fgColor="#1c1012" />
          <p className="tnum mt-2 text-xs tracking-widest text-muted-foreground">{user.rider_code}</p>
        </div>
        <div className="tribal-thin" />
      </div>
      <div className="mt-6 flex justify-center print:hidden">
        <Button variant="outline" onClick={() => window.print()} data-testid="id-print"><Printer className="mr-2 h-4 w-4" />Print / save as PDF</Button>
      </div>
    </div>
  );
}
