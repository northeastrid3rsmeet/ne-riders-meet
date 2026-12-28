import { useEffect, useState } from "react";
import { Plus, Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg } from "@/lib/api";
import { Field, StatusPill } from "@/components/common";
import { useAuth } from "@/context/AuthContext";
import { idPreview, RegionFields } from "@/components/RegionFields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const BLOOD = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const TSHIRT = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];

function Pick({ value, onChange, options, placeholder, testId }) {
  return (
    <Select value={value || ""} onValueChange={onChange}>
      <SelectTrigger data-testid={testId}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

function ListEditor({ title, items, setItems, fields, addLabel, testId }) {
  const upd = (i, k, v) => setItems(items.map((it, j) => (j === i ? { ...it, [k]: v } : it)));
  return (
    <div className="rounded-lg border p-4" data-testid={testId}>
      <div className="mb-3 flex items-center justify-between">
        <p className="font-semibold">{title}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => setItems([...items, {}])} data-testid={`${testId}-add`}>
          <Plus className="mr-1 h-4 w-4" />{addLabel}
        </Button>
      </div>
      {items.length === 0 && <p className="text-sm text-muted-foreground">None added yet.</p>}
      <div className="space-y-3">
        {items.map((it, i) => (
          <div key={it.id || i} className="grid items-end gap-3 rounded-md bg-secondary/60 p-3 sm:grid-cols-[repeat(4,1fr)_auto]">
            {fields.map(([k, label]) => (
              <Field key={k} label={label}><Input value={it[k] || ""} onChange={(e) => upd(i, k, e.target.value)} data-testid={`${testId}-${i}-${k}`} /></Field>
            ))}
            {fields.length < 4 && <div className="hidden sm:block" />}
            <Button type="button" variant="ghost" size="icon" aria-label="Remove" onClick={() => setItems(items.filter((_, j) => j !== i))} data-testid={`${testId}-${i}-remove`}>
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ProfileEditor({ profile, onSave, showConsent = true, adminMode = false }) {
  const [f, setF] = useState(profile);
  const [states, setStates] = useState([]);
  const { site } = useAuth();
  const [clubs, setClubs] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(profile); }, [profile]);
  useEffect(() => {
    api.get("/states").then((r) => setStates(r.data));
    api.get("/clubs").then((r) => setClubs(r.data));
  }, []);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v?.target ? v.target.value : v }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onSave({
        name: f.name, phone: f.phone, dob: f.dob || "", gender: f.gender || "", blood_group: f.blood_group || "",
        address: f.address || "", city: f.city || "", pincode: f.pincode || "", state_id: f.state_id || "",
        club_id: f.club_id || "", membership_ref: f.membership_ref || "", tshirt_size: f.tshirt_size || "", bio: f.bio || "",
        emergency_contacts: f.emergency_contacts || [], motorcycles: f.motorcycles || [], dl_number: f.dl_number || "", country: f.country || "India",
        country_code: f.country_code || "IN", ...(f.district_code ? { district_code: f.district_code } : {}), district: f.district || "",
        ...(showConsent ? { consent_accepted: !!f.consent_accepted } : {}),
      });
      toast.success("Profile saved");
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={save} className="space-y-6" data-testid="profile-editor">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Full name"><Input value={f.name || ""} onChange={set("name")} required data-testid="pf-name" /></Field>
        <Field label="Mobile"><Input value={f.phone || ""} onChange={set("phone")} required data-testid="pf-phone" /></Field>
        <Field label="Date of birth"><Input type="date" value={f.dob || ""} onChange={set("dob")} data-testid="pf-dob" /></Field>
        <Field label="Gender"><Pick value={f.gender} onChange={set("gender")} placeholder="Select" testId="pf-gender"
          options={["Male", "Female", "Other", "Prefer not to say"].map((v) => ({ value: v, label: v }))} /></Field>
        <Field label="Blood group"><Pick value={f.blood_group} onChange={set("blood_group")} placeholder="Select" testId="pf-blood"
          options={BLOOD.map((v) => ({ value: v, label: v }))} /></Field>
        <Field label="Driving licence number"><Input value={f.dl_number || ""} onChange={(e) => setF({ ...f, dl_number: e.target.value.toUpperCase() })} data-testid="pf-dl" /></Field>
        <Field label="T-shirt size"><Pick value={f.tshirt_size} onChange={set("tshirt_size")} placeholder="Select" testId="pf-tshirt"
          options={TSHIRT.map((v) => ({ value: v, label: v }))} /></Field>
        <RegionFields f={f} setF={setF} states={states} extraCountries={site?.settings?.extra_countries} prefix="pf" />
        <p className="self-end pb-2 text-xs text-muted-foreground" data-testid="pf-id-preview">Your NERM ID follows this: <b>{idPreview(f, states).replace("XXXXX", (f.rider_code || "").split("-").pop() || "XXXXX")}</b></p>
        <Field label="City / town"><Input value={f.city || ""} onChange={set("city")} data-testid="pf-city" /></Field>
        <Field label="PIN code"><Input value={f.pincode || ""} onChange={set("pincode")} data-testid="pf-pincode" /></Field>
      </div>
      <Field label="Address"><Textarea rows={2} value={f.address || ""} onChange={set("address")} data-testid="pf-address" /></Field>
      <div className="rounded-lg border p-4">
        <div className="mb-3 flex items-center gap-3"><p className="font-semibold">Club affiliation</p>{f.club_id && <StatusPill status={f.club_status || "pending"} testId="pf-club-status" />}</div>
        {!adminMode ? (
          <p className="text-sm" data-testid="pf-club-info">{f.club_id ? `${clubs.find((c) => c.id === f.club_id)?.name || "Your club"} – ` : "You are not in a club yet. "}
            <a href="/clubs" className="font-medium text-primary underline">{f.club_id ? "change club" : "Find your club and send a join request"}</a>. Only approved club members can register for NERM.</p>
        ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Club" hint="Admin edit: changing the club resets membership to pending.">
            <Pick value={f.club_id || "none"} onChange={(v) => set("club_id")(v === "none" ? "" : v)} placeholder="Select club" testId="pf-club"
              options={[{ value: "none", label: "Independent rider (no club)" }, ...clubs.map((c) => ({ value: c.id, label: `${c.name}${c.club_type === "NON_NEAR" ? " (Non-NEAR)" : ""}` }))]} />
          </Field>
          <Field label="Club membership number (optional)"><Input value={f.membership_ref || ""} onChange={set("membership_ref")} data-testid="pf-membership" /></Field>
        </div>
        )}
      </div>
      <ListEditor title="Emergency contacts" testId="pf-emergency" addLabel="Add contact" items={f.emergency_contacts || []}
        setItems={set("emergency_contacts")} fields={[["name", "Name"], ["relation", "Relation"], ["phone", "Phone"]]} />
      <ListEditor title="Motorcycles" testId="pf-bikes" addLabel="Add motorcycle" items={f.motorcycles || []}
        setItems={set("motorcycles")} fields={[["make", "Make"], ["model", "Model"], ["reg_no", "Registration no."], ["year", "Year"]]} />
      <Field label="About you (optional)"><Textarea rows={2} value={f.bio || ""} onChange={set("bio")} data-testid="pf-bio" /></Field>
      {showConsent && (
        <label className="flex items-start gap-3 rounded-lg bg-secondary/60 p-3 text-sm">
          <Checkbox checked={!!f.consent_accepted} onCheckedChange={(v) => set("consent_accepted")(!!v)} data-testid="pf-consent" />
          <span>I agree that my details are used by the NERM team, my club moderator and state SPOC for event registration, verification and rider safety.</span>
        </label>
      )}
      <div className="sticky bottom-0 -mx-1 flex justify-end bg-card/95 px-1 py-3">
        <Button type="submit" disabled={busy} data-testid="pf-save">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save profile</Button>
      </div>
    </form>
  );
}
