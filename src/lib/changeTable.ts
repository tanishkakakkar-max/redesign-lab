// The skill's change table: for every attribute the redesign changes, baseline vs redesign, % change,
// benefit or sacrifice, the JND threshold and its source, and whether the change is over or under it.
// JND is relative (Weber's law), so % changes are computed from this product's own baseline.
// Pure.

import { categoryOf } from "./categories/index.js";
import { citationLabel, type CitationStore } from "./citations.js";
import { pluralUse } from "./units.js";
import { COMPONENTS } from "../data/components.js";
import { DYE, MATERIALS, PACKAGING, SOLES } from "../data/factors.js";
import { isBom, isFootwear, isTextile, type LcaResult, type Lever, type PerceptionDim, type Product, type PvScore, type PvSettings } from "./types.js";

export const NO_DATA = "No data - assumption";

/** Assumed JND thresholds where no research is cited yet. Each one is an assumption, flagged in the UI. */
export const ASSUMED_JND = {
  /** % change in expected wears customers would notice over the product's life. */
  wears: 20,
  /** % change in weight noticeable in the hand (Weber fraction for lifted weight is ~2–5%; garments are not lifted carefully). */
  weight: 10,
  /** Noticeability score at which a perception change counts as noticed (scale 0–3, 1 = noticed by some). */
  noticeability: 1,
};

export interface ChangeRow {
  key: string;
  attribute: string;
  baseline: string;
  redesign: string;
  /** Relative change, % (null for categorical or score rows). */
  changePct: number | null;
  direction: "benefit" | "sacrifice" | "neutral" | "invisible";
  /** Threshold in the row's own units (% or score); null when not applicable. */
  threshold: number | null;
  thresholdLabel: string;
  source: string;
  assumed: boolean;
  status: "over" | "under" | "n/a";
  leverId?: string;
}

const pct = (a: number, b: number) => (a ? ((b - a) / a) * 100 : 0);
const fmtPct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;

function blend(p: Product, which: "main" | "sole" = "main"): string {
  if (isFootwear(p)) {
    return which === "sole"
      ? p.sole.materials.map((m) => `${Math.round(m.percent)}% ${SOLES[m.material].name}`).join(", ")
      : p.upper.materials.map((m) => `${Math.round(m.percent)}% ${MATERIALS[m.material].name}`).join(", ");
  }
  if (isBom(p)) return p.parts.map((l) => `${l.part}: ${Math.round(l.kg * 1000)} g ${COMPONENTS[l.component].name}`).join(", ");
  return p.materials.map((m) => `${Math.round(m.percent)}% ${MATERIALS[m.material].name}`).join(", ");
}

export function buildChangeTable(o: {
  product: Product; redesign: Product; levers: Lever[]; pricePct: number; impactCut: number;
  base: LcaResult; result: LcaResult; settings: PvSettings; citations?: CitationStore; unit: string;
}): ChangeRow[] {
  const { product: p, redesign: q, settings } = o;
  const th = o.citations?.thresholds ?? {};
  const rows: ChangeRow[] = [];

  // Price: sacrifice if up, benefit if down; threshold = price JND (cited or assumed).
  if (Math.abs(o.pricePct) > 1e-9) {
    const c = th.priceJnd;
    rows.push({
      key: "price", attribute: "Price", baseline: `$${p.retailPrice.toFixed(2)}`, redesign: `$${(p.retailPrice * (1 + o.pricePct / 100)).toFixed(2)}`,
      changePct: o.pricePct, direction: o.pricePct > 0 ? "sacrifice" : "benefit",
      threshold: settings.priceJnd, thresholdLabel: `${settings.priceJnd}%`, source: c ? citationLabel(c) : NO_DATA, assumed: !c,
      status: Math.abs(o.pricePct) > settings.priceJnd ? "over" : "under",
    });
  }

  // Eco claim: a benefit only counts if the impact cut is over the claim threshold.
  if (Math.abs(o.impactCut) > 1e-9) {
    const c = th.claimThreshold;
    rows.push({
      key: "eco", attribute: `Impact per ${categoryOf(p).useNoun} (${settings.impactMetric === "average" ? "6-indicator average" : "EF single score"})`,
      baseline: "baseline", redesign: fmtPct(-o.impactCut), changePct: -o.impactCut, direction: o.impactCut > 0 ? "benefit" : "sacrifice",
      threshold: settings.claimThreshold, thresholdLabel: `${settings.claimThreshold}% cut`, source: c ? citationLabel(c) : NO_DATA, assumed: !c,
      status: Math.abs(o.impactCut) > settings.claimThreshold ? "over" : "under",
    });
  }

  // Product life
  if (q.expectedWears !== p.expectedWears) {
    const d = pct(p.expectedWears, q.expectedWears);
    rows.push({
      key: "wears", attribute: `Expected ${pluralUse(categoryOf(p).useNoun)}`, baseline: String(p.expectedWears), redesign: String(q.expectedWears), changePct: d,
      direction: d > 0 ? "benefit" : "sacrifice", threshold: ASSUMED_JND.wears, thresholdLabel: `${ASSUMED_JND.wears}%`, source: NO_DATA, assumed: true,
      status: Math.abs(d) > ASSUMED_JND.wears ? "over" : "under",
    });
  }

  // Weight
  const cat = categoryOf(p);
  const [wa, wb] = [cat.massKg(p), cat.massKg(q)];
  if (Math.abs(wb - wa) > 1e-9) {
    const d = pct(wa, wb);
    rows.push({
      key: "weight", attribute: `Weight per ${o.unit}`, baseline: `${Math.round(wa * 1000)} g`, redesign: `${Math.round(wb * 1000)} g`, changePct: d,
      direction: "neutral", threshold: ASSUMED_JND.weight, thresholdLabel: `${ASSUMED_JND.weight}%`, source: NO_DATA, assumed: true,
      status: Math.abs(d) > ASSUMED_JND.weight ? "over" : "under",
    });
  }

  // Categorical changes the customer may or may not see (perception is scored in the rows below).
  const cat2 = (key: string, attribute: string, a: string, b: string, direction: ChangeRow["direction"] = "neutral") => {
    if (a !== b) rows.push({ key, attribute, baseline: a, redesign: b, changePct: null, direction, threshold: null, thresholdLabel: "see perception rows", source: "-", assumed: false, status: "n/a" });
  };
  cat2("materials", isFootwear(p) ? "Upper materials" : isBom(p) ? "Parts" : "Materials", blend(p), blend(q));
  if (isFootwear(p) && isFootwear(q)) {
    cat2("sole", "Sole compound", blend(p, "sole"), blend(q, "sole"));
    cat2("adhesive", "Adhesive", p.adhesive.type, q.adhesive.type, "invisible");
    if (Math.abs(p.assemblyKwh - q.assemblyKwh) > 1e-9) cat2("assembly", "Assembly energy", `${p.assemblyKwh} kWh`, `${Math.round(q.assemblyKwh * 10) / 10} kWh`, "invisible");
  } else if (isBom(p) && isBom(q)) {
    if (Math.abs(p.processKwh - q.processKwh) > 1e-9) cat2("process", "Process energy", `${p.processKwh} kWh`, `${Math.round(q.processKwh * 100) / 100} kWh`, "invisible");
  } else if (isTextile(p) && isTextile(q)) {
    cat2("dye", "Dyeing", DYE[p.dye].name, DYE[q.dye].name);
    cat2("care", "Care instructions", `${p.washTempC} °C${p.tumbleDry ? ", tumble dry" : ", line dry"}`, `${q.washTempC} °C${q.tumbleDry ? ", tumble dry" : ", line dry"}`);
  }
  cat2("packaging", "Packaging", PACKAGING[p.packaging].name, PACKAGING[q.packaging].name);
  cat2("factory", "Made in", p.factoryCountry, q.factoryCountry, "invisible");
  cat2("transport", "Freight", p.transport.map((l) => l.mode).join(" + "), q.transport.map((l) => l.mode).join(" + "), "invisible");

  // Perception rows: each lever's noticeability scores. 1 = noticed by some (the JND on this scale).
  for (const l of o.levers) {
    for (const [kind, scores] of [["sacrifice", l.sacrifice], ["benefit", l.benefit]] as const) {
      for (const [dim, v] of Object.entries(scores) as [PerceptionDim, number][]) {
        if (!v) continue;
        const c = l.citations?.[dim];
        rows.push({
          key: `${l.id}:${kind}:${dim}`, attribute: `${dim} (${l.name})`, baseline: "unchanged", redesign: `noticeability ${v}`, changePct: null,
          direction: kind, threshold: ASSUMED_JND.noticeability, thresholdLabel: `score ${ASSUMED_JND.noticeability}`,
          source: c ? citationLabel(c) : NO_DATA, assumed: !c, status: v >= ASSUMED_JND.noticeability ? "over" : "under", leverId: l.id,
        });
      }
    }
  }
  return rows;
}

export interface JndCheck {
  ok: boolean;
  overSacrifices: ChangeRow[];
  overBenefits: ChangeRow[];
  reason: string;
}

/**
 * Skill rule: sacrifices should be under the JND; an over-JND sacrifice is only acceptable if a
 * benefit over its JND clearly outweighs it in the value equation (here: PV = PB − PS > 0).
 */
export function jndCheck(rows: ChangeRow[], score: PvScore): JndCheck {
  const overSacrifices = rows.filter((r) => r.direction === "sacrifice" && r.status === "over");
  const overBenefits = rows.filter((r) => r.direction === "benefit" && r.status === "over");
  if (!overSacrifices.length) return { ok: true, overSacrifices, overBenefits, reason: "No sacrifice is over its JND." };
  if (overBenefits.length && score.value > 0) {
    return { ok: true, overSacrifices, overBenefits, reason: `Over-JND sacrifices (${overSacrifices.map((r) => r.attribute).join(", ")}) are outweighed by over-JND benefits (${overBenefits.map((r) => r.attribute).join(", ")}): PV ${score.value.toFixed(2)} > 0.` };
  }
  return {
    ok: false, overSacrifices, overBenefits,
    reason: `Over-JND sacrifices (${overSacrifices.map((r) => r.attribute).join(", ")}) are not outweighed: ${overBenefits.length ? `PV ${score.value.toFixed(2)} ≤ 0` : "no benefit is over its JND"}.`,
  };
}
