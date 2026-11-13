// LCA engine: impact = activity amount × characterization factor, summed by stage.
// Inventory indicators (source units) are computed first, then characterised into the 16 EF 3.1
// categories (src/data/ef.ts). Pure functions only, so it can move behind an API (or be replaced
// by Brightway) later.

import { characterise, EF_CATEGORIES } from "../data/ef.js";
import { INDICATORS } from "../data/factors.js";
import { categoryOf } from "./categories/index.js";
import { addScaled, zeroInventory } from "./categories/shared.js";
import type { CategoryKey, ImpactMetric, Impacts, Inventory, InventoryKey, LcaResult, Product, StageKey } from "./types.js";

export { zeroInventory };
export const CATEGORY_KEYS = EF_CATEGORIES.map((c) => c.key) as CategoryKey[];
export const INVENTORY_KEYS = INDICATORS.map((c) => c.key) as InventoryKey[];

export function zeroImpacts(): Impacts {
  return Object.fromEntries(CATEGORY_KEYS.map((k) => [k, 0])) as Impacts;
}

function scaleImpacts(i: Impacts, s: number): Impacts {
  return Object.fromEntries(CATEGORY_KEYS.map((k) => [k, i[k] * s])) as Impacts;
}

/** Life cycle stages for this product's category, in order. */
export const stagesOf = (p: Product) => categoryOf(p).stages;

/** Inventory by stage, in source units. The product's category defines the stages and model. */
export function calculateInventory(p: Product): Record<StageKey, Inventory> {
  const cat = categoryOf(p);
  const byStage = cat.inventory(p);

  // "I already have an LCA number": calibrate the climate result to it, keep stage shares.
  if (p.inputMode === "known" && (p.knownCo2e ?? 0) > 0) {
    const raw = cat.stages.reduce((a, s) => a + byStage[s.key].co2, 0) || 1;
    const k = (p.knownCo2e as number) / raw;
    for (const s of cat.stages) byStage[s.key].co2 *= k;
  }
  return byStage;
}

export function calculateLca(p: Product): LcaResult {
  const invByStage = calculateInventory(p);
  const stages = stagesOf(p);
  const invTotal = zeroInventory();
  for (const s of stages) addScaled(invTotal, invByStage[s.key], 1);
  const wears = Math.max(1, p.expectedWears);
  const invPerWear = zeroInventory();
  addScaled(invPerWear, invTotal, 1 / wears);

  const byStage = Object.fromEntries(stages.map((s) => [s.key, characterise(invByStage[s.key])])) as Record<StageKey, Impacts>;
  const total = characterise(invTotal);
  return {
    byStage, total, perWear: scaleImpacts(total, 1 / wears),
    inventory: { byStage: invByStage, total: invTotal, perWear: invPerWear },
    wears,
  };
}

/** Largest stage per EF category, with its share of the total. */
export function hotspots(r: LcaResult): { category: CategoryKey; stage: StageKey; share: number }[] {
  const stages = Object.keys(r.byStage);
  return CATEGORY_KEYS.map((category) => {
    let stage: StageKey = stages[0];
    let best = -Infinity;
    for (const s of stages) {
      if (r.byStage[s][category] > best) { best = r.byStage[s][category]; stage = s; }
    }
    return { category, stage, share: r.total[category] ? best / r.total[category] : 0 };
  });
}

/** % change per wear for each EF category (positive = reduction). */
export function cutsPerWear(after: LcaResult, before: LcaResult): Impacts {
  const out = zeroImpacts();
  for (const k of CATEGORY_KEYS) {
    out[k] = before.perWear[k] ? (1 - after.perWear[k] / before.perWear[k]) * 100 : 0;
  }
  return out;
}

/** Normalised (person-equivalents) and weighted contribution of each category. */
export function weightedScores(i: Impacts): Impacts {
  const out = zeroImpacts();
  for (const c of EF_CATEGORIES) out[c.key] = i[c.key] * c.nf * c.weight;
  return out;
}

/** EF-style single score in points (Pt). Multiply by 1e6 for µPt. */
export function singleScore(i: Impacts): number {
  const w = weightedScores(i);
  return CATEGORY_KEYS.reduce((a, k) => a + w[k], 0);
}

/** % cut in the EF single score per wear (positive = better). */
export function singleScoreCut(after: LcaResult, before: LcaResult): number {
  const b = singleScore(before.perWear);
  return b ? (1 - singleScore(after.perWear) / b) * 100 : 0;
}

/** Legacy: equal-weighted average cut across the 6 inventory indicators, per wear. */
export function averageCut(after: LcaResult, before: LcaResult): number {
  const cut = (k: InventoryKey) => (before.inventory.perWear[k] ? (1 - after.inventory.perWear[k] / before.inventory.perWear[k]) * 100 : 0);
  return INVENTORY_KEYS.reduce((a, k) => a + cut(k), 0) / INVENTORY_KEYS.length;
}

/** The overall impact cut used by perceived value, in the selected metric. Defaults to the EF single score. */
export function impactCut(after: LcaResult, before: LcaResult, metric: ImpactMetric = "ef-single"): number {
  return metric === "average" ? averageCut(after, before) : singleScoreCut(after, before);
}
