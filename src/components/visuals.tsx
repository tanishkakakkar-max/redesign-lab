import { createContext, useContext, useEffect, useRef, useState } from "react";
import { EF_CATEGORIES } from "../data/ef";
import { categoryOf } from "../lib/categories";
import { singleScore, stagesOf, weightedScores } from "../lib/lca";
import type { LcaResult, Product, Recommendation } from "../lib/types";
import { sci } from "./format";

/** Whether the page around a component is the one on screen. */
export const PageShown = createContext(true);

/** A figure that counts up when its page opens, and runs from old value to new when an input changes. */
export function Figure({ value, format }: { value: number; format: (v: number) => string }) {
  const [shown, setShown] = useState(value);
  const current = useRef(value);
  const pageShown = useContext(PageShown);
  const wasShown = useRef(false);
  useEffect(() => {
    if (pageShown && !wasShown.current) current.current = 0;
    wasShown.current = pageShown;
    if (!pageShown) { current.current = value; setShown(value); return; }
    const from = current.current;
    if (from === value) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { current.current = value; setShown(value); return; }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 600));
      current.current = t === 1 ? value : from + (value - from) * (1 - (1 - t) ** 3);
      setShown(current.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // Frames stop in a background tab: make sure the true value is what stays on screen.
    const settle = setTimeout(() => { cancelAnimationFrame(frame); current.current = value; setShown(value); }, 900);
    return () => { cancelAnimationFrame(frame); clearTimeout(settle); };
  }, [value, pageShown]);
  return <>{format(shown)}</>;
}

/** Horizontal bar, 0–100. The fill slides in, so its rounded end is never stretched. */
export function Bar({ pct, color }: { pct: number; color: string }) {
  return (
    <span className="track" aria-hidden="true">
      <span className="fill" style={{ background: color, transform: `translateX(${Math.min(100, Math.max(0, pct)) - 100}%)` }} />
    </span>
  );
}

export type Measure = "score" | "cc" | "water";
const MEASURES = [
  { id: "score", name: "Single score" },
  { id: "cc", name: "Climate" },
  { id: "water", name: "Water use" },
] as const;

/** Where the impact comes from: pick a measure, then a stage to see what drives it. */
export function StageExplorer({ product, result, measure, setMeasure }: { product: Product; result: LcaResult; measure: Measure; setMeasure: (m: Measure) => void }) {
  const [hovered, setHovered] = useState("");
  const [picked, setPicked] = useState("");
  const cat = categoryOf(product);
  const water = EF_CATEGORIES.find((c) => /water use/i.test(c.name))!;
  const valueOf = (i: LcaResult["total"]) => (measure === "score" ? singleScore(i) : i[measure === "cc" ? "cc" : water.key]);
  const total = valueOf(result.total) || 1;
  const rows = stagesOf(product).map((s) => ({ ...s, value: valueOf(result.byStage[s.key]), pct: (valueOf(result.byStage[s.key]) / total) * 100 }));
  const top = rows.reduce((a, b) => (b.pct > a.pct ? b : a));
  const active = rows.find((r) => r.key === hovered) ?? rows.find((r) => r.key === picked) ?? top;
  const max = Math.max(...rows.map((r) => r.pct), 1);
  const w = weightedScores(result.byStage[active.key]);
  const stageScore = singleScore(result.byStage[active.key]) || 1;
  const drivers = [...EF_CATEGORIES].sort((a, b) => w[b.key] - w[a.key]).slice(0, 3);
  const amount = measure === "score" ? `${(active.value * 1e6).toFixed(1)} µPt`
    : measure === "cc" ? `${active.value.toFixed(2)} kg CO₂e` : `${sci(active.value)} ${water.unit}`;

  return (
    <section className="panel sec" aria-labelledby="h-stages">
      <div className="sechead">
        <h2 id="h-stages">Where it comes from</h2>
        <div className="seg" role="group" aria-label="Measure">
          {MEASURES.map((m) => <button key={m.id} type="button" aria-pressed={m.id === measure} onClick={() => setMeasure(m.id)}>{m.name}</button>)}
        </div>
      </div>
      <div className="explorer">
        <div className="stages" role="group" aria-label="Life cycle stages" onPointerLeave={() => setHovered("")}>
          {rows.map((r) => (
            <button key={r.key} type="button" className="stage" aria-pressed={r.key === active.key} onPointerEnter={(e) => { if (e.pointerType === "mouse") setHovered(r.key); }} onClick={() => setPicked(r.key)}>
              <span className="stagename">{r.name}</span>
              <Bar pct={(r.pct / max) * 100} color="var(--accent)" />
              <span className="stagepct">{r.pct.toFixed(0)}%</span>
            </button>
          ))}
        </div>
        <div className="stageinfo" aria-live="polite">
          <h3>{active.name}</h3>
          <p className="big">{amount}</p>
          <p className="hint">per {cat.unit}, {active.pct.toFixed(0)}% of the total{active.key === top.key ? " and the largest stage" : ""}</p>
          <p className="hint mt8">What drives this stage’s single score:</p>
          <ul>
            {drivers.map((d) => <li key={d.key}>{d.name} <b>{((w[d.key] / stageScore) * 100).toFixed(0)}%</b></li>)}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** Today against the redesign, one small chart per measure (each has its own scale). */
export function BeforeAfter({ product, base, rec }: { product: Product; base: LcaResult; rec: Recommendation }) {
  const noun = categoryOf(product).useNoun;
  const co2 = (v: number) => `${(v * 1000).toFixed(Math.min(base.perWear.cc, rec.result.perWear.cc) < 0.01 ? 2 : 1)} g`;
  const charts = [
    { name: `CO₂e per ${noun}`, a: base.perWear.cc, b: rec.result.perWear.cc, f: co2 },
    { name: `Single score per ${noun}`, a: singleScore(base.perWear) * 1e6, b: singleScore(rec.result.perWear) * 1e6, f: (v: number) => `${v.toFixed(v < 1 ? 3 : 1)} µPt` },
    { name: "Retail price", a: product.retailPrice, b: rec.newPrice, f: (v: number) => `$${v.toFixed(2)}` },
  ];
  return (
    <div className="beforeafter">
      {charts.map((c) => {
        const max = Math.max(c.a, c.b) || 1;
        return (
          <div key={c.name}>
            <h3>{c.name}</h3>
            {([["Today", c.a, "var(--edge)"], ["Redesign", c.b, "var(--accent)"]] as const).map(([k, v, color]) => (
              <div className="barow" key={k}>
                <span>{k}</span><Bar pct={(v / max) * 100} color={color} /><b><Figure value={v} format={c.f} /></b>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
