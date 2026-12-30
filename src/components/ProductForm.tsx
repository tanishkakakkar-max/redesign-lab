import { useEffect, useState } from "react";
import { ADHESIVES, DYE, GRID, MATERIALS, PACKAGING, SOLES, TRANSPORT } from "../data/factors";
import { COMPONENT_GROUPS, COMPONENTS } from "../data/components";
import { pluralUse } from "../lib/units";
import { UploadPanel } from "./UploadPanel";
import { CATEGORY_DEFS, categoryOf } from "../lib/categories";
import {
  type AdhesiveKey, type ApparelProduct, type BaseProduct, type BomLine, type BomProduct, type ComponentKey, type DyeKey,
  type FootwearProduct, isBom, isFootwear, isTextile, type MaterialKey,
  type MaterialLine, type PackKey, type Product, type ProductCategory, type SoleKey, type SoleLine, type TransportMode, type WashTemp,
} from "../lib/types";

const COUNTRIES = Object.keys(GRID).sort();
const num = (v: string) => (v === "" ? 0 : Number(v));
const APPAREL_MATERIALS = Object.entries(MATERIALS).filter(([, f]) => (f.use ?? "both") !== "footwear");
const PACK_OPTIONS: Record<ProductCategory, PackKey[]> = {
  apparel: ["poly", "paper", "none"],
  "home-textiles": ["poly", "paper", "box", "none"],
  footwear: ["box", "rbox", "paper", "none"],
  bags: ["poly", "paper", "box", "rbox", "none"],
  furniture: ["carton", "rcarton", "none"],
  packaged: ["shrink", "box", "rbox", "none"],
};

export function ProductForm({ product: p, onChange }: { product: Product; onChange: (p: Product) => void }) {
  const category: ProductCategory = p.category ?? "apparel";
  const cat = categoryOf(p);
  const setBase = <K extends keyof BaseProduct>(k: K, v: BaseProduct[K]) => onChange({ ...p, [k]: v } as Product);

  return (
    <form className="inputs" onSubmit={(e) => e.preventDefault()} autoComplete="off">
      <div className="types">
        <div id="category" className="tiles" role="group" aria-label="Product type">
          {Object.values(CATEGORY_DEFS).map((c) => (
            <button key={c.id} type="button" aria-pressed={c.id === category}
              onClick={() => { if (c.id !== category) onChange(structuredClone(CATEGORY_DEFS[c.id as ProductCategory].example)); }}>{c.name}</button>
          ))}
        </div>
        <p className="hint">Switching type loads that category’s example product.</p>
      </div>
      <UploadPanel product={p} onChange={onChange} />
      <fieldset>
        <legend>Basics</legend>
        <label>Product name
          <input id="name" value={p.name} onChange={(e) => setBase("name", e.target.value)} />
        </label>
        <div className="row2">
          {isTextile(p) ? (
            <label>Weight (g)
              <input id="weight" type="number" min={20} step={5} value={Math.round(p.weightKg * 1000)}
                onChange={(e) => onChange({ ...p, weightKg: num(e.target.value) / 1000 })} />
            </label>
          ) : <span />}
          <PriceField price={p.retailPrice} onChange={(v) => setBase("retailPrice", v)} />
        </div>
        <div className="mode" role="radiogroup" aria-label="Input path">
          <label><input type="radio" name="mode" checked={p.inputMode === "calc"} onChange={() => setBase("inputMode", "calc")} />Calculate from data</label>
          <label><input type="radio" name="mode" checked={p.inputMode === "known"} onChange={() => setBase("inputMode", "known")} />I have an LCA number</label>
        </div>
        {p.inputMode === "known" && (
          <label>Your climate result (kg CO₂e per {cat.unit}, cradle-to-grave)
            <input id="known" type="number" min={0} step={0.1} value={p.knownCo2e ?? 0} onChange={(e) => setBase("knownCo2e", num(e.target.value))} />
          </label>
        )}
      </fieldset>

      {isFootwear(p) ? <FootwearFields p={p} onChange={onChange} />
        : isBom(p) ? <BomFields p={p} onChange={onChange} options={PACK_OPTIONS[p.category]} />
        : <ApparelFields p={p as ApparelProduct} onChange={onChange} options={PACK_OPTIONS[category]} />}

      <fieldset>
        <legend>Transport legs</legend>
        {p.transport.map((l, i) => (
          <div className="trow" key={i}>
            <select aria-label={`Mode ${i + 1}`} value={l.mode}
              onChange={(e) => setBase("transport", p.transport.map((x, j) => (j === i ? { ...x, mode: e.target.value as TransportMode } : x)))}>
              {Object.keys(TRANSPORT).map((m) => <option key={m}>{m}</option>)}
            </select>
            <input type="number" min={0} step={50} aria-label="Distance (km)" value={l.km}
              onChange={(e) => setBase("transport", p.transport.map((x, j) => (j === i ? { ...x, km: num(e.target.value) } : x)))} />
            <button type="button" className="x" aria-label="Remove leg" onClick={() => setBase("transport", p.transport.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <button type="button" className="add" onClick={() => setBase("transport", [...p.transport, { mode: "truck", km: 100 }])}>+ Add leg</button>
      </fieldset>

      <fieldset>
        <legend>Use and end of life</legend>
        <div className="row2">
          <label>Expected {pluralUse(cat.useNoun)}
            <input type="number" min={1} step={p.expectedWears >= 10 ? 5 : 1} value={p.expectedWears} onChange={(e) => setBase("expectedWears", Math.max(1, num(e.target.value)))} />
          </label>
          {isTextile(p) ? (
            <label>{cat.useNoun === "wear" ? "Wears" : "Uses"} per wash
              <input type="number" min={1} value={p.wearsPerWash} onChange={(e) => onChange({ ...p, wearsPerWash: Math.max(1, num(e.target.value)) })} />
            </label>
          ) : <span />}
        </div>
        {isTextile(p) && (
          <div className="row2">
            <label>Wash temperature
              <select value={p.washTempC} onChange={(e) => onChange({ ...p, washTempC: Number(e.target.value) as WashTemp })}>
                <option value={30}>30 °C</option><option value={40}>40 °C</option><option value={60}>60 °C</option>
              </select>
            </label>
            <label>Tumble dried
              <select value={p.tumbleDry ? "1" : "0"} onChange={(e) => onChange({ ...p, tumbleDry: e.target.value === "1" })}>
                <option value="1">Yes</option><option value="0">No</option>
              </select>
            </label>
          </div>
        )}
        <label>Where it’s used
          <select value={p.useCountry} onChange={(e) => setBase("useCountry", e.target.value)}>
            {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        {isFootwear(p) && <p className="hint">Shoe care (cleaning) is negligible at screening level, so footwear has no use stage.</p>}
        <div className="row2">
          <label>Landfill (%)
            <input type="number" min={0} max={100} value={Math.round(p.eolLandfill * 100)} onChange={(e) => setBase("eolLandfill", num(e.target.value) / 100)} />
          </label>
          <label>Incinerated (%)
            <input type="number" min={0} max={100} value={Math.round(p.eolIncineration * 100)} onChange={(e) => setBase("eolIncineration", num(e.target.value) / 100)} />
          </label>
        </div>
        <p className="hint">The rest is assumed reused or recycled.</p>
      </fieldset>
    </form>
  );
}

/** Keeps the last valid price while the field is empty or zero, so results never use a $0 baseline. */
function PriceField({ price, onChange }: { price: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  // A price set from elsewhere (new product, loaded design, file) replaces whatever was being typed.
  useEffect(() => setDraft((d) => (d !== null && Number(d) === price ? d : null)), [price]);
  const invalid = draft !== null && !(Number(draft) > 0);
  return (
    <label>Retail price ($)
      <input id="price" type="number" min={0.01} step="any" value={draft ?? price} aria-invalid={invalid} aria-describedby={invalid ? "price-error" : undefined}
        onChange={(e) => { setDraft(e.target.value); if (Number(e.target.value) > 0) onChange(Number(e.target.value)); }}
        onBlur={() => setDraft(null)} />
      {invalid && <span id="price-error" className="bad" role="status">Enter a price above $0. Still using ${price}.</span>}
    </label>
  );
}

function Lines<K extends string>({ lines, options, label, onChange, addDefault }: {
  lines: { material: K; percent: number }[]; options: [string, { name: string }][]; label: string;
  onChange: (l: { material: K; percent: number }[]) => void; addDefault: K;
}) {
  const sum = lines.reduce((a, m) => a + m.percent, 0);
  return (
    <>
      {lines.map((m, i) => (
        <div className="mrow" key={i}>
          <select aria-label={`${label} ${i + 1}`} value={m.material}
            onChange={(e) => onChange(lines.map((x, j) => (j === i ? { ...x, material: e.target.value as K } : x)))}>
            {options.map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}
          </select>
          <input type="number" min={0} max={100} aria-label="Percent" value={m.percent}
            onChange={(e) => onChange(lines.map((x, j) => (j === i ? { ...x, percent: num(e.target.value) } : x)))} />
          <button type="button" className="x" aria-label={`Remove ${label.toLowerCase()}`} disabled={lines.length === 1}
            onClick={() => onChange(lines.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="add" onClick={() => onChange([...lines, { material: addDefault, percent: 0 }])}>+ Add {label.toLowerCase()}</button>
      <p className={`hint ${sum === 100 ? "" : "bad"}`}>{sum === 100 ? "Total 100%" : `Total ${sum}%. Percentages are normalised to 100.`}</p>
    </>
  );
}

function ApparelFields({ p, onChange, options }: { p: ApparelProduct; onChange: (p: Product) => void; options: PackKey[] }) {
  const set = <K extends keyof ApparelProduct>(k: K, v: ApparelProduct[K]) => onChange({ ...p, [k]: v });
  return (
    <>
      <fieldset>
        <legend>Materials (by weight)</legend>
        <Lines<MaterialKey> lines={p.materials} options={APPAREL_MATERIALS} label="Material" addDefault="poly"
          onChange={(l) => set("materials", l as MaterialLine[])} />
      </fieldset>
      <fieldset>
        <legend>Making</legend>
        <div className="row2">
          <label>Dyeing
            <select value={p.dye} onChange={(e) => set("dye", e.target.value as DyeKey)}>
              {Object.entries(DYE).map(([k, d]) => <option key={k} value={k}>{d.name}</option>)}
            </select>
          </label>
          <label>Factory country
            <select value={p.factoryCountry} onChange={(e) => set("factoryCountry", e.target.value)}>
              {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
        </div>
        <div className="row2">
          <label>Cut-and-sew energy (kWh)
            <input type="number" min={0} step={0.1} value={p.cutSewKwh} onChange={(e) => set("cutSewKwh", num(e.target.value))} />
          </label>
          <label>Cutting waste (%)
            <input type="number" min={0} max={60} value={Math.round(p.cuttingWaste * 100)} onChange={(e) => set("cuttingWaste", num(e.target.value) / 100)} />
          </label>
        </div>
        <Packaging p={p} options={options} onChange={onChange} />
      </fieldset>
    </>
  );
}

function FootwearFields({ p, onChange }: { p: FootwearProduct; onChange: (p: Product) => void }) {
  const set = <K extends keyof FootwearProduct>(k: K, v: FootwearProduct[K]) => onChange({ ...p, [k]: v });
  return (
    <>
      <fieldset>
        <legend>Upper</legend>
        <Lines<MaterialKey> lines={p.upper.materials} options={Object.entries(MATERIALS)} label="Material" addDefault="poly"
          onChange={(l) => set("upper", { ...p.upper, materials: l as MaterialLine[] })} />
        <div className="row2">
          <label>Upper weight per pair (g)
            <input type="number" min={10} step={5} value={Math.round(p.upper.weightKg * 1000)} onChange={(e) => set("upper", { ...p.upper, weightKg: num(e.target.value) / 1000 })} />
          </label>
          <label>Cutting waste (%)
            <input type="number" min={0} max={60} value={Math.round(p.upper.cuttingWaste * 100)} onChange={(e) => set("upper", { ...p.upper, cuttingWaste: num(e.target.value) / 100 })} />
          </label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Sole and midsole</legend>
        <Lines<SoleKey> lines={p.sole.materials} options={Object.entries(SOLES)} label="Compound" addDefault="eva"
          onChange={(l) => set("sole", { ...p.sole, materials: l as SoleLine[] })} />
        <label>Sole weight per pair (g)
          <input type="number" min={10} step={5} value={Math.round(p.sole.weightKg * 1000)} onChange={(e) => set("sole", { ...p.sole, weightKg: num(e.target.value) / 1000 })} />
        </label>
      </fieldset>
      <fieldset>
        <legend>Making</legend>
        <div className="row2">
          <label>Factory country
            <select value={p.factoryCountry} onChange={(e) => set("factoryCountry", e.target.value)}>
              {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label>Assembly energy (kWh / pair)
            <input type="number" min={0} step={0.5} value={p.assemblyKwh} onChange={(e) => set("assemblyKwh", num(e.target.value))} />
          </label>
        </div>
        <div className="row2">
          <label>Adhesive
            <select value={p.adhesive.type} onChange={(e) => set("adhesive", { ...p.adhesive, type: e.target.value as AdhesiveKey })}>
              {Object.entries(ADHESIVES).map(([k, a]) => <option key={k} value={k}>{a.name}</option>)}
            </select>
          </label>
          <label>Adhesive (g / pair)
            <input type="number" min={0} step={5} value={Math.round(p.adhesive.kg * 1000)} onChange={(e) => set("adhesive", { ...p.adhesive, kg: num(e.target.value) / 1000 })} />
          </label>
        </div>
        <Packaging p={p} options={PACK_OPTIONS.footwear} onChange={onChange} />
      </fieldset>
    </>
  );
}

function Packaging({ p, options, onChange }: { p: Product; options: PackKey[]; onChange: (p: Product) => void }) {
  return (
    <label>Packaging
      <select value={p.packaging} onChange={(e) => onChange({ ...p, packaging: e.target.value as PackKey } as Product)}>
        {options.map((k) => <option key={k} value={k}>{PACKAGING[k].name}</option>)}
      </select>
    </label>
  );
}

function BomFields({ p, onChange, options }: { p: BomProduct; onChange: (p: Product) => void; options: PackKey[] }) {
  const set = <K extends keyof BomProduct>(k: K, v: BomProduct[K]) => onChange({ ...p, [k]: v });
  const setPart = (i: number, patch: Partial<BomLine>) => set("parts", p.parts.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const total = p.parts.reduce((a, l) => a + l.kg, 0);
  return (
    <>
      <fieldset>
        <legend>Parts (bill of materials)</legend>
        {p.parts.map((l, i) => (
          <div className="brow" key={i}>
            <input aria-label={`Part ${i + 1} name`} value={l.part} onChange={(e) => setPart(i, { part: e.target.value })} />
            <select aria-label={`Part ${i + 1} material`} value={l.component} onChange={(e) => setPart(i, { component: e.target.value as ComponentKey })}>
              {COMPONENT_GROUPS.map((g) => (
                <optgroup key={g.group} label={g.name}>
                  {(Object.entries(COMPONENTS) as [ComponentKey, (typeof COMPONENTS)[ComponentKey]][]).filter(([, f]) => f.group === g.group)
                    .map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}
                </optgroup>
              ))}
            </select>
            <input type="number" min={0} step={1} aria-label={`Part ${i + 1} grams`} value={Math.round(l.kg * 1000)} onChange={(e) => setPart(i, { kg: num(e.target.value) / 1000 })} />
            <button type="button" className="x" aria-label="Remove part" disabled={p.parts.length === 1}
              onClick={() => set("parts", p.parts.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <button type="button" className="add" onClick={() => set("parts", [...p.parts, { part: "New part", component: "steel", kg: 0.1 }])}>+ Add part</button>
        <p className="hint">Each row: part name, material, grams. Total {Math.round(total * 1000).toLocaleString()} g.</p>
      </fieldset>
      <fieldset>
        <legend>Making</legend>
        <div className="row2">
          <label>Factory country
            <select value={p.factoryCountry} onChange={(e) => set("factoryCountry", e.target.value)}>
              {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label>Process energy (kWh / unit)
            <input type="number" min={0} step={0.1} value={p.processKwh} onChange={(e) => set("processKwh", num(e.target.value))} />
          </label>
        </div>
        <label>Material scrap (%)
          <input type="number" min={0} max={60} value={Math.round(p.scrap * 100)} onChange={(e) => set("scrap", num(e.target.value) / 100)} />
        </label>
        <Packaging p={p} options={options} onChange={onChange} />
      </fieldset>
    </>
  );
}
