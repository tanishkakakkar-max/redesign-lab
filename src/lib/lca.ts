// LCA engine: impact = activity amount × characterization factor, summed by stage.
// Inventory indicators (source units) are computed first, then characterised into the 16 EF 3.1
// categories (src/data/ef.ts). Pure functions only, so it can move behind an API (or be replaced
// by Brightway) later.

import { characterise, EF_CATEGORIES } from "../data/ef";
import {
  DYE, ELECTRICITY_PROXY, gridIntensity, INDICATORS, KNITTING, LAUNDRY, MATERIALS, PACKAGING, SPINNING, STAGES,
  TRANSPORT, TRANSPORT_PROXY,
} from "../data/factors";
import type { CategoryKey, ImpactMetric, Impacts, Inventory, InventoryKey, LcaResult, Product, StageKey } from "./types";

export const CATEGORY_KEYS = EF_CATEGORIES.map((c) => c.key) as CategoryKey[];
export const INVENTORY_KEYS = INDICATORS.map((c) => c.key) as InventoryKey[];

export function zeroInventory(): Inventory {
  return { co2: 0, water: 0, land: 0, eutro: 0, tox: 0, fossil: 0 };
}

export function zeroImpacts(): Impacts {
  return Object.fromEntries(CATEGORY_KEYS.map((k) => [k, 0])) as Impacts;
}

function addScaled(target: Inventory, factor: Partial<Inventory>, scale: number): void {
  for (const k of INVENTORY_KEYS) target[k] += (factor[k] ?? 0) * scale;
}

function scaleImpacts(i: Impacts, s: number): Impacts {
  return Object.fromEntries(CATEGORY_KEYS.map((k) => [k, i[k] * s])) as Impacts;
}

/** Electricity: CO₂ from the grid (Ember 2024); fossil energy and water are rough proxies. */
function electricity(kwh: number, country: string): Partial<Inventory> {
  const g = gridIntensity(country);
  return { co2: kwh * g, fossil: kwh * ELECTRICITY_PROXY.fossilMjPerKgCo2 * g, water: kwh * ELECTRICITY_PROXY.waterLPerKwh };
}

/** Inventory by stage, in source units. */
export function calculateInventory(p: Product): Record<StageKey, Inventory> {
  const byStage = Object.fromEntries(STAGES.map((s) => [s.key, zeroInventory()])) as Record<StageKey, Inventory>;

  // 1. Fibre & fabric. Cutting waste means more fabric is made than ends up in the garment.
  //    Fibre factors are cradle-to-fibre-gate; spinning and knitting are electricity at the factory grid.
  const totalPct = p.materials.reduce((a, m) => a + m.percent, 0) || 1;
  const fabricKg = p.weightKg / (1 - Math.min(Math.max(p.cuttingWaste, 0), 0.9));
  let naturalShare = 0;
  for (const m of p.materials) {
    const f = MATERIALS[m.material];
    const share = m.percent / totalPct;
    addScaled(byStage.mat, f, fabricKg * share);
    if (f.natural) naturalShare += share;
  }
  addScaled(byStage.mat, electricity(fabricKg * (SPINNING.kwhPerKg + KNITTING.kwhPerKg), p.factoryCountry), 1);

  // 2. Dyeing & finishing
  addScaled(byStage.dye, DYE[p.dye], fabricKg);

  // 3. Cut & sew
  addScaled(byStage.make, electricity(p.cutSewKwh, p.factoryCountry), 1);

  // 4. Transport (tonne-km, DESNZ 2024)
  for (const leg of p.transport) {
    const co2 = (p.weightKg * leg.km / 1000) * TRANSPORT[leg.mode].kgPerTkm;
    addScaled(byStage.trans, { co2, fossil: co2 * TRANSPORT_PROXY.fossilMjPerKgCo2, tox: co2 * TRANSPORT_PROXY.toxPerKgCo2 }, 1);
  }

  // 5. Packaging
  addScaled(byStage.pack, PACKAGING[p.packaging], 1);

  // 6. Use: this garment's share of each wash load
  const washes = p.expectedWears / Math.max(1, p.wearsPerWash);
  const loadShare = p.weightKg / LAUNDRY.loadKg;
  const kwh = washes * loadShare * (LAUNDRY.washKwh[p.washTempC] + (p.tumbleDry ? LAUNDRY.dryerKwhPerLoad : 0));
  addScaled(byStage.use, electricity(kwh, p.useCountry), 1);
  addScaled(byStage.use, { water: LAUNDRY.waterLPerLoad, eutro: 1.5, tox: 0.3 }, washes * loadShare);

  // 7. End of life. Natural fibres emit methane in landfill; synthetics emit fossil CO₂ when burned.
  const lf = p.weightKg * p.eolLandfill;
  const inc = p.weightKg * p.eolIncineration;
  addScaled(byStage.eol, {
    co2: lf * (naturalShare * 1.0 + (1 - naturalShare) * 0.05) + inc * (naturalShare * 0.1 + (1 - naturalShare) * 2.3),
    tox: 0.4 * (lf + inc),
    eutro: 2 * lf * naturalShare,
    fossil: 0.5 * inc,
  }, 1);

  // "I already have an LCA number": calibrate the climate result to it, keep stage shares.
  if (p.inputMode === "known" && (p.knownCo2e ?? 0) > 0) {
    const raw = STAGES.reduce((a, s) => a + byStage[s.key].co2, 0) || 1;
    const k = (p.knownCo2e as number) / raw;
    for (const s of STAGES) byStage[s.key].co2 *= k;
  }
  return byStage;
}

export function calculateLca(p: Product): LcaResult {
  const invByStage = calculateInventory(p);
  const invTotal = zeroInventory();
  for (const s of STAGES) addScaled(invTotal, invByStage[s.key], 1);
  const wears = Math.max(1, p.expectedWears);
  const invPerWear = zeroInventory();
  addScaled(invPerWear, invTotal, 1 / wears);

  const byStage = Object.fromEntries(STAGES.map((s) => [s.key, characterise(invByStage[s.key])])) as Record<StageKey, Impacts>;
  const total = characterise(invTotal);
  return {
    byStage, total, perWear: scaleImpacts(total, 1 / wears),
    inventory: { byStage: invByStage, total: invTotal, perWear: invPerWear },
    wears,
  };
}

/** Largest stage per EF category, with its share of the total. */
export function hotspots(r: LcaResult): { category: CategoryKey; stage: StageKey; share: number }[] {
  return CATEGORY_KEYS.map((category) => {
    let stage: StageKey = "mat";
    let best = -Infinity;
    for (const s of STAGES) {
      if (r.byStage[s.key][category] > best) { best = r.byStage[s.key][category]; stage = s.key; }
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
