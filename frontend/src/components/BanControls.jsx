import { useState } from "react";
import { toast } from "sonner";
import { Ban, RotateCcw } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export default function BanControls({ member, onDone }) {
  const currentYear = new Date().getFullYear();
  const existing = (member.ban_years || []).map(Number).filter(Boolean);
  const years = existing.length ? existing : [currentYear + 1];
  const options = [...new Set([currentYear, currentYear + 1, currentYear + 2, currentYear + 3, ...existing])].sort();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(years);
  const [reason, setReason] = useState(member.ban_reason || "");
  const [busy, setBusy] = useState(false);
  const banned = existing.length > 0;

  const toggle = (year, checked) => setPicked((list) => (checked ? [...new Set([...list, year])] : list.filter((y) => y !== year)));

  const ban = async () => {
    if (!picked.length) { toast.error("Select at least one year"); return; }
    setBusy(true);
    try {
      await api.post(`/admin/members/${member.id}/ban`, { years: picked, reason });
      toast.success(`Banned for ${picked.sort().join(", ")}`);
      setOpen(false);
      onDone?.();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const reinstate = async () => {
    if (!window.confirm(`Reinstate ${member.name}? They will be able to register again.`)) return;
    setBusy(true);
    try {
      await api.post(`/admin/members/${member.id}/reinstate`);
      toast.success(`${member.name} reinstated`);
      onDone?.();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2" data-testid={`ban-controls-${member.rider_code}`}>
      {banned ? (
        <>
          <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2.5 py-1 text-xs font-semibold text-destructive"><Ban className="h-3.5 w-3.5" />Banned: {existing.join(", ")}</span>
          <Button size="sm" variant="outline" onClick={reinstate} disabled={busy} data-testid={`member-reinstate-${member.rider_code}`}><RotateCcw className="mr-1 h-3.5 w-3.5" />Reinstate</Button>
        </>
      ) : (
        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { setPicked([currentYear + 1]); setReason(""); setOpen(true); }} data-testid={`member-ban-${member.rider_code}`}><Ban className="mr-1 h-3.5 w-3.5" />Ban</Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ban {member.name} year-wise</DialogTitle>
            <DialogDescription>Select the NERM edition year(s) this rider cannot register for. They will see a banned message on the registration page and can be reinstated any time.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div>
              <p className="mb-2 font-medium">Ban for year(s)</p>
              <div className="grid grid-cols-2 gap-2">
                {options.map((year) => (
                  <label key={year} className="flex items-center gap-2 rounded-md border px-3 py-2">
                    <Checkbox checked={picked.includes(year)} onCheckedChange={(v) => toggle(year, !!v)} data-testid={`ban-year-${year}`} />{year}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 font-medium">Reason (optional)</p>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Shown to the rider on the register page" maxLength={300} data-testid="ban-reason" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <Button variant="destructive" onClick={ban} disabled={busy || !picked.length} data-testid={`member-ban-confirm-${member.rider_code}`}>{busy ? "Saving…" : "Confirm ban"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </span>
  );
}
