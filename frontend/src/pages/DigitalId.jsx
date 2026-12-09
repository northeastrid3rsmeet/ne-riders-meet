import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Printer } from "lucide-react";
import { api } from "@/lib/api";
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
  const bike = user.motorcycles?.[0];
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <div className="overflow-hidden rounded-2xl border-2 border-[var(--chocolate)] bg-white shadow-lg" data-testid="digital-id-card">
        <div className="tribal-band" />
        <div className="tribal-pattern flex items-center gap-3 px-5 py-4">
          <div className="rounded-md bg-white p-1"><img src={site.settings?.logo_url} alt="" className="h-12 w-auto" /></div>
          <div className="text-[#f4e7d3]">
            <p className="font-display text-lg font-bold text-[var(--mustard)]">NERM Rider ID</p>
            <p className="text-xs opacity-80">Permanent rider identity</p>
          </div>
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
        <div className="grid grid-cols-2 gap-4 border-t px-5 py-4 text-sm sm:grid-cols-3">
          <div><p className="text-xs text-muted-foreground">Blood group</p><p className="font-semibold text-[#991b1b]">{user.blood_group || "—"}</p></div>
          <div><p className="text-xs text-muted-foreground">State</p><p className="font-medium">{meta.state?.name || "—"}</p></div>
          <div><p className="text-xs text-muted-foreground">Motorcycle</p><p className="font-medium">{bike ? `${bike.make} ${bike.model}` : "—"}</p></div>
          <div className="col-span-2"><p className="text-xs text-muted-foreground">Emergency contact</p><p className="font-medium">{ec ? `${ec.name} (${ec.relation}) · ${ec.phone}` : "—"}</p></div>
          <div className="row-span-2 flex justify-end sm:col-start-3 sm:row-start-1"><QRCodeSVG value={user.rider_code} size={84} fgColor="#2b1a0e" /></div>
        </div>
        <div className="tribal-thin" />
      </div>
      <div className="mt-6 flex justify-center print:hidden">
        <Button variant="outline" onClick={() => window.print()} data-testid="id-print"><Printer className="mr-2 h-4 w-4" />Print / save as PDF</Button>
      </div>
    </div>
  );
}
