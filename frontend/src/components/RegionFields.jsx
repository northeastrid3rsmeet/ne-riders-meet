import { Field } from "@/components/common";
import { Input } from "@/components/ui/input";

const CODES = "AF AL DZ AD AO AR AM AU AT AZ BH BD BY BE BT BO BA BW BR BN BG KH CM CA CL CN CO CR HR CY CZ DK EG EE ET FJ FI FR GE DE GH GR GT HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KR KW KG LA LV LB LT LU MO MY MV MT MU MX MN ME MA MM NA NP NL NZ NG MK NO OM PK PA PG PY PE PH PL PT QA RO RU RW SA RS SG SK SI ZA ES LK SE CH TW TJ TZ TH TN TR TM UG UA AE GB US UY UZ VN YE ZM ZW".split(" ");
const names = new Intl.DisplayNames(["en"], { type: "region" });
export const COUNTRIES = CODES.map((c) => ({ code: c, name: names.of(c) })).sort((a, b) => a.name.localeCompare(b.name));
export const countryName = (code) => names.of(code || "IN");
const DISTRICTS = Array.from({ length: 99 }, (_, i) => String(i + 1).padStart(2, "0"));
const SEL = "h-10 w-full rounded-md border bg-background px-3 text-sm";

export function idPreview(f, states) {
  const cc = f.country_code || "IN";
  if (cc !== "IN") return `NERM-${cc}-00-XXXXX`;
  const st = states.find((s) => s.id === f.state_id);
  return `NERM-${st && st.code !== "OT" ? st.code : "XX"}-${f.district_code || "00"}-XXXXX`;
}

export function RegionFields({ f, setF, states, prefix = "rg" }) {
  const cc = f.country_code || "IN";
  const outside = states.find((s) => s.code === "OT");
  const setCountry = (code) => setF((x) => ({ ...x, country_code: code, country: countryName(code),
    ...(code !== "IN" ? { state_id: outside?.id || x.state_id, district_code: "00", district: "" } : {}) }));
  const indian = states.filter((s) => s.code !== "OT");
  return (
    <>
      <Field label="Country" id={`${prefix}-co`}><select id={`${prefix}-co`} value={cc} onChange={(e) => setCountry(e.target.value)} className={SEL} data-testid={`${prefix}-country-select`}>
        {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
      {cc === "IN" ? <>
        <Field label="State" id={`${prefix}-st`}><select id={`${prefix}-st`} value={f.state_id || ""} onChange={(e) => setF((x) => ({ ...x, state_id: e.target.value }))} required className={SEL} data-testid={`${prefix}-state-select`}>
          <option value="">Select</option>{indian.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</select></Field>
        <Field label="District RTO code" id={`${prefix}-dc`} hint="As on your licence, e.g. TR-01 for Agartala"><select id={`${prefix}-dc`} value={f.district_code && f.district_code !== "00" ? f.district_code : ""} onChange={(e) => setF((x) => ({ ...x, district_code: e.target.value }))} required className={SEL} data-testid={`${prefix}-district-code`}>
          <option value="">Select</option>{DISTRICTS.map((d) => <option key={d} value={d}>{d}</option>)}</select></Field>
        <Field label="District name" id={`${prefix}-dn`}><Input id={`${prefix}-dn`} value={f.district || ""} onChange={(e) => setF((x) => ({ ...x, district: e.target.value }))} placeholder="e.g. West Tripura" data-testid={`${prefix}-district-name`} /></Field>
      </> : <p className="self-end pb-2 text-xs text-muted-foreground">International riders are approved by their Country/District coordinator.</p>}
    </>
  );
}
