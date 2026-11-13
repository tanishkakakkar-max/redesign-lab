import { DYE, GRID, MATERIALS, PACKAGING, TRANSPORT } from "../data/factors";
import type { DyeKey, MaterialKey, PackKey, Product, TransportMode, WashTemp } from "../lib/types";

const COUNTRIES = Object.keys(GRID).sort();

export function ProductForm({ product: p, onChange }: { product: Product; onChange: (p: Product) => void }) {
  const set = <K extends keyof Product>(k: K, v: Product[K]) => onChange({ ...p, [k]: v });
  const num = (v: string) => (v === "" ? 0 : Number(v));
  const matSum = p.materials.reduce((a, m) => a + m.percent, 0);

  return (
    <form className="panel inputs" onSubmit={(e) => e.preventDefault()} autoComplete="off">
      <fieldset>
        <legend>Product</legend>
        <label>Product name
          <input id="name" value={p.name} onChange={(e) => set("name", e.target.value)} />
        </label>
        <div className="row2">
          <label>Weight (g)
            <input id="weight" type="number" min={20} step={5} value={Math.round(p.weightKg * 1000)}
              onChange={(e) => set("weightKg", num(e.target.value) / 1000)} />
          </label>
          <label>Retail price ($)
            <input id="price" type="number" min={1} value={p.retailPrice} onChange={(e) => set("retailPrice", num(e.target.value))} />
          </label>
        </div>
        <div className="mode" role="radiogroup" aria-label="Input path">
          <label><input type="radio" name="mode" checked={p.inputMode === "calc"} onChange={() => set("inputMode", "calc")} />Calculate from data</label>
          <label><input type="radio" name="mode" checked={p.inputMode === "known"} onChange={() => set("inputMode", "known")} />I have an LCA number</label>
        </div>
        {p.inputMode === "known" && (
          <label>Your climate result (kg CO₂e per unit, cradle-to-grave)
            <input id="known" type="number" min={0} step={0.1} value={p.knownCo2e ?? 0} onChange={(e) => set("knownCo2e", num(e.target.value))} />
          </label>
        )}
      </fieldset>

      <fieldset>
        <legend>Materials (by weight)</legend>
        {p.materials.map((m, i) => (
          <div className="mrow" key={i}>
            <select aria-label={`Material ${i + 1}`} value={m.material}
              onChange={(e) => set("materials", p.materials.map((x, j) => (j === i ? { ...x, material: e.target.value as MaterialKey } : x)))}>
              {Object.entries(MATERIALS).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}
            </select>
            <input type="number" min={0} max={100} aria-label="Percent" value={m.percent}
              onChange={(e) => set("materials", p.materials.map((x, j) => (j === i ? { ...x, percent: num(e.target.value) } : x)))} />
            <button type="button" className="x" aria-label="Remove material" disabled={p.materials.length === 1}
              onClick={() => set("materials", p.materials.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <button type="button" className="add" onClick={() => set("materials", [...p.materials, { material: "poly", percent: 0 }])}>+ Add material</button>
        <p className={`hint ${matSum === 100 ? "" : "bad"}`}>
          {matSum === 100 ? "Total 100%" : `Total ${matSum}%. Percentages are normalised to 100.`}
        </p>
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
        <label>Packaging
          <select value={p.packaging} onChange={(e) => set("packaging", e.target.value as PackKey)}>
            {Object.entries(PACKAGING).map(([k, d]) => <option key={k} value={k}>{d.name}</option>)}
          </select>
        </label>
      </fieldset>

      <fieldset>
        <legend>Transport legs</legend>
        {p.transport.map((l, i) => (
          <div className="trow" key={i}>
            <select aria-label={`Mode ${i + 1}`} value={l.mode}
              onChange={(e) => set("transport", p.transport.map((x, j) => (j === i ? { ...x, mode: e.target.value as TransportMode } : x)))}>
              {Object.keys(TRANSPORT).map((m) => <option key={m}>{m}</option>)}
            </select>
            <input type="number" min={0} step={50} aria-label="Distance (km)" value={l.km}
              onChange={(e) => set("transport", p.transport.map((x, j) => (j === i ? { ...x, km: num(e.target.value) } : x)))} />
            <button type="button" className="x" aria-label="Remove leg" onClick={() => set("transport", p.transport.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <button type="button" className="add" onClick={() => set("transport", [...p.transport, { mode: "truck", km: 100 }])}>+ Add leg</button>
      </fieldset>

      <fieldset>
        <legend>Use and end of life</legend>
        <div className="row2">
          <label>Expected wears
            <input type="number" min={1} step={5} value={p.expectedWears} onChange={(e) => set("expectedWears", Math.max(1, num(e.target.value)))} />
          </label>
          <label>Wears per wash
            <input type="number" min={1} value={p.wearsPerWash} onChange={(e) => set("wearsPerWash", Math.max(1, num(e.target.value)))} />
          </label>
        </div>
        <div className="row2">
          <label>Wash temperature
            <select value={p.washTempC} onChange={(e) => set("washTempC", Number(e.target.value) as WashTemp)}>
              <option value={30}>30 °C</option><option value={40}>40 °C</option><option value={60}>60 °C</option>
            </select>
          </label>
          <label>Tumble dried
            <select value={p.tumbleDry ? "1" : "0"} onChange={(e) => set("tumbleDry", e.target.value === "1")}>
              <option value="1">Yes</option><option value="0">No</option>
            </select>
          </label>
        </div>
        <label>Where it's used
          <select value={p.useCountry} onChange={(e) => set("useCountry", e.target.value)}>
            {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <div className="row2">
          <label>Landfill (%)
            <input type="number" min={0} max={100} value={Math.round(p.eolLandfill * 100)} onChange={(e) => set("eolLandfill", num(e.target.value) / 100)} />
          </label>
          <label>Incinerated (%)
            <input type="number" min={0} max={100} value={Math.round(p.eolIncineration * 100)} onChange={(e) => set("eolIncineration", num(e.target.value) / 100)} />
          </label>
        </div>
        <p className="hint">The rest is assumed reused or recycled.</p>
      </fieldset>
    </form>
  );
}
