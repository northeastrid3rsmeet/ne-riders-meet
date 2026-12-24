import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Avatar, StatusPill } from "@/components/common";
import { api, fmtDate, publicFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";

let clubsReq = null;
const clubLogo = (id) => {
  clubsReq = clubsReq || api.get("/clubs").then((r) => r.data).catch(() => { clubsReq = null; return []; });
  return clubsReq.then((cs) => cs.find((c) => c.id === id)?.logo_path || null);
};

export default function PassCard({ reg, rider }) {
  const { site } = useAuth();
  const [logo, setLogo] = useState(null);
  useEffect(() => { if (reg.club_id) clubLogo(reg.club_id).then(setLogo); }, [reg.club_id]);
  const ev = reg.event || {};
  const active = ["CONFIRMED", "CHECKED_IN"].includes(reg.status) && reg.pass_token;
  return (
    <div className="mx-auto w-full max-w-sm overflow-hidden rounded-2xl border bg-white shadow-sm" data-testid={`pass-card-${reg.id}`}>
      <div className="tribal-band" />
      <div className="bg-[var(--chocolate)] px-5 py-4 text-[#f4e7d3]">
        <div className="flex items-center gap-3">
          <div className="rounded-md bg-white p-1"><img src={site.settings?.logo_url} alt="" className="h-10 w-auto" /></div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-bold leading-tight text-[var(--mustard)]">{ev.title}</p>
            <p className="text-xs opacity-80">{ev.venue}</p>
          </div>
          {logo && <div className="shrink-0 rounded-full bg-white p-1" data-testid="pass-club-logo"><img src={publicFile(logo)} alt={reg.club_name || ""} className="h-12 w-12 rounded-full object-contain" /></div>}
        </div>
      </div>
      <div className="flex items-center gap-3 px-5 pt-5">
        <Avatar path={rider?.photo_path} name={reg.rider_name} className="h-16 w-16 text-sm" />
        <div><p className="font-semibold">{reg.rider_name}</p><p className="tnum text-xs text-muted-foreground">NERM ID {reg.rider_code}</p><p className="tnum text-xs text-muted-foreground">Reg {reg.code}</p></div>
      </div>
      <div className="grid grid-cols-2 gap-3 px-5 py-4 text-sm">
        <div><p className="text-xs text-muted-foreground">Blood group</p><p className="font-semibold text-[#b91c1c]" data-testid="pass-blood-group">{rider?.blood_group || "—"}</p></div>
        <div><p className="text-xs text-muted-foreground">Driving licence no.</p><p className="tnum font-medium" data-testid="pass-dl">{rider?.dl_number || "—"}</p></div>
        <div><p className="text-xs text-muted-foreground">Club</p><p className="font-medium">{reg.club_name || "Independent"}</p></div>
        <div><p className="text-xs text-muted-foreground">Category</p><p className="font-medium">{reg.package_name}</p></div>
        <div><p className="text-xs text-muted-foreground">Dates</p><p className="font-medium">{ev.start_date ? `${fmtDate(ev.start_date)}` : "TBA"}</p></div>
        <div><p className="text-xs text-muted-foreground">Checked in</p><p className="font-medium">{reg.checked_in_at ? fmtDate(reg.checked_in_at, true) : "Not yet"}</p></div>
      </div>
      <div className="flex flex-col items-center border-t bg-secondary/40 px-5 py-6">
        {active ? (
          <div className="rounded-xl border-4 border-[var(--mustard)] bg-white p-3" data-testid="pass-qr">
            <QRCodeSVG value={reg.pass_token} size={200} level="M" fgColor="#1c1012" />
          </div>
        ) : (
          <div className="flex h-[220px] w-[220px] items-center justify-center rounded-xl border-2 border-dashed text-center text-sm text-muted-foreground">
            QR appears once your registration is confirmed
          </div>
        )}
        <p className="tnum mt-4 text-xl font-semibold tracking-wide" data-testid="pass-code">{reg.code}</p>
        <div className="mt-2"><StatusPill status={reg.status} testId="pass-status" /></div>
        {reg.pass_status === "revoked" && <p className="mt-2 text-sm font-medium text-destructive">This pass has been revoked</p>}
      </div>
      {ev.pass_instructions && <p className="px-5 py-3 text-center text-xs text-muted-foreground">{ev.pass_instructions}</p>}
    </div>
  );
}
