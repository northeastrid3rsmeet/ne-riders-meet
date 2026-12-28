import { Field } from "@/components/common";

const CODES = "AF AX AL DZ AS AD AO AI AG AR AM AW AU AT AZ BS BH BD BB BY BE BZ BJ BM BT BO BA BW BR BN BG BF BI CV KH CM CA KY CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM PK PW PS PA PG PY PE PH PL PT PR QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW".split(" ");
const names = new Intl.DisplayNames(["en"], { type: "region" });
export const COUNTRIES = CODES.map((c) => ({ code: c, name: names.of(c) })).sort((a, b) => a.name.localeCompare(b.name));
export function parseExtraCountries(text) {
  return (text || "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [code, ...rest] = l.split("|");
    const name = rest.join("|").trim();
    const c = (code || "").trim().toUpperCase();
    return /^[A-Z]{2}$/.test(c) && name ? { code: c, name } : null;
  }).filter(Boolean);
}
export function countryName(code, extra = []) {
  return extra.find((c) => c.code === (code || "IN"))?.name || names.of(code || "IN");
}
function countryList(extraText) {
  const extra = parseExtraCountries(extraText);
  const map = new Map(COUNTRIES.map((c) => [c.code, c]));
  for (const c of extra) map.set(c.code, c);
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}
const SEL = "h-10 w-full rounded-md border bg-background px-3 text-sm";

export function idPreview(f, states) {
  const cc = f.country_code || "IN";
  if (cc !== "IN") return `NERM-${cc}00-XXXXX`;
  const dl = (f.dl_number || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 4);
  if (/^[A-Z]{2}\d{2}$/.test(dl)) return `NERM-${dl}-XXXXX`;
  const st = states.find((s) => s.id === f.state_id);
  return `NERM-${st && st.code !== "OT" ? st.code : "XX"}00-XXXXX`;
}

export function RegionFields({ f, setF, states, extraCountries = "", prefix = "rg" }) {
  const cc = f.country_code || "IN";
  const extra = parseExtraCountries(extraCountries);
  const countries = countryList(extraCountries);
  const outside = states.find((s) => s.code === "OT");
  const setCountry = (code) => setF((x) => ({ ...x, country_code: code, country: countryName(code, extra), ...(code !== "IN" ? { state_id: outside?.id || x.state_id } : {}) }));
  return (
    <>
      <Field label="Country" id={`${prefix}-co`}><select id={`${prefix}-co`} value={cc} onChange={(e) => setCountry(e.target.value)} className={SEL} data-testid={`${prefix}-country-select`}>
        {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
      {cc === "IN" ? <Field label="State" id={`${prefix}-st`}><select id={`${prefix}-st`} value={f.state_id || ""} onChange={(e) => setF((x) => ({ ...x, state_id: e.target.value }))} required className={SEL} data-testid={`${prefix}-state-select`}>
        <option value="">Select</option>{states.filter((s) => s.code !== "OT").map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</select></Field>
        : <p className="self-end pb-2 text-xs text-muted-foreground">International riders are approved by their Country/District coordinator.</p>}
    </>
  );
}
