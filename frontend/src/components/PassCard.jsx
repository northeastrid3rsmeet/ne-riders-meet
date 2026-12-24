import { QRCodeSVG } from "qrcode.react";
import { Avatar, StatusPill } from "@/components/common";
import { fmtDate } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";

export default function PassCard({ reg, rider }) {
  const { site } = useAuth();
  const ev = reg.event || {};
  const active = ["CONFIRMED", "CHECKED_IN"].includes(reg.status) && reg.pass_token;
  return (
    <div className="mx-auto w-full max-w-sm overflow-hidden rounded-2xl border bg-white shadow-sm" data-testid={`pass-card-${reg.id}`}>
      <div className="tribal-band" />
      <div className="bg-[var(--chocolate)] px-5 py-4 text-[#f4e7d3]">
        <div className="flex items-center gap-3">
          <div className="rounded-md bg-white p-1"><img src={site.settings?.logo_url} alt="" className="h-10 w-auto" /></div>
          <div>
            <p className="font-display text-lg font-bold leading-tight text-[var(--mustard)]">{ev.title}</p>
            <p className="text-xs opacity-80">{ev.venue}</p>
          </div>
        </div>
      </div>
      <div className="flex flex-col items-center px-5 py-6">
        {active ? (
          <div className="rounded-xl border-4 border-[var(--mustard)] bg-white p-3" data-testid="pass-qr">
            <QRCodeSVG value={reg.pass_token} size={210} level="M" fgColor="#2b1a0e" />
          </div>
        ) : (
          <div className="flex h-[240px] w-[240px] items-center justify-center rounded-xl border-2 border-dashed text-center text-sm text-muted-foreground">
            QR appears once your registration is confirmed
          </div>
        )}
        <p className="tnum mt-4 text-xl font-semibold tracking-wide" data-testid="pass-code">{reg.code}</p>
        <div className="mt-2"><StatusPill status={reg.status} testId="pass-status" /></div>
        {reg.pass_status === "revoked" && <p className="mt-2 text-sm font-medium text-destructive">This pass has been revoked</p>}
      </div>
      <div className="grid grid-cols-2 gap-3 border-t bg-secondary/50 px-5 py-4 text-sm">
        <div className="col-span-2 flex items-center gap-3">
          <Avatar path={rider?.photo_path} name={reg.rider_name} className="h-16 w-16 text-sm" />
          <div><p className="font-semibold">{reg.rider_name}</p><p className="text-xs text-muted-foreground">NERM ID {reg.rider_code} · Reg {reg.code}</p></div>
        </div>
        <div><p className="text-xs text-muted-foreground">Blood group</p><p className="font-semibold text-[#b91c1c]" data-testid="pass-blood-group">{rider?.blood_group || "—"}</p></div>
        <div><p className="text-xs text-muted-foreground">Category</p><p className="font-medium">{reg.package_name}</p></div>
        <div><p className="text-xs text-muted-foreground">Club</p><p className="font-medium">{reg.club_name || "Independent"}</p></div>
        <div><p className="text-xs text-muted-foreground">Dates</p><p className="font-medium">{ev.start_date ? `${fmtDate(ev.start_date)}` : "TBA"}</p></div>
        <div><p className="text-xs text-muted-foreground">Checked in</p><p className="font-medium">{reg.checked_in_at ? fmtDate(reg.checked_in_at, true) : "Not yet"}</p></div>
      </div>
      {ev.pass_instructions && <p className="px-5 py-3 text-center text-xs text-muted-foreground">{ev.pass_instructions}</p>}
    </div>
  );
}
