// LCA engine: impact = activity amount × characterization factor, summed by stage.
// Pure functions only, so it can move behind an API (or be replaced by Brightway) later.

import {
  CATEGORIES, DYE, ELECTRICITY_PROXY, gridIntensity, KNITTING, LAUNDRY, MATERIALS, PACKAGING, SPINNING, STAGES,
  TRANSPORT, TRANSPORT_PROXY,
} from "../data/factors";
import type { CategoryKey, Impacts, LcaResult, Product, StageKey } from "./types";

export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key) as CategoryKey[];

export function zeroImpacts(): Impacts {
  return { co2: 0, water: 0, land: 0, eutro: 0, tox: 0, fossil: 0 };
}

function addScaled(target: Impacts, factor: Partial<Impacts>, scale: number): void {
  for (const k of CATEGORY_KEYS) target[k] += (factor[k] ?? 0) * scale;
}

/** Electricity: CO₂ from the grid (Ember 2024); fossil energy and water are rough proxies. */
function electricity(kwh: number, country: string): Partial<Impacts> {
  const g = gridIntensity(country);
  return { co2: kwh * g, fossil: kwh * ELECTRICITY_PROXY.fossilMjPerKgCo2 * g, water: kwh * ELECTRICITY_PROXY.waterLPerKwh };
}

export function calculateLca(p: Product): LcaResult {
  const byStage = Object.fromEntries(STAGES.map((s) => [s.key, zeroImpacts()])) as Record<StageKey, Impacts>;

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

  // 4. Transport (tonne-km)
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

  const total = zeroImpacts();
  for (const s of STAGES) addScaled(total, byStage[s.key], 1);
  const wears = Math.max(1, p.expectedWears);
  const perWear = zeroImpacts();
  addScaled(perWear, total, 1 / wears);

  return { byStage, total, perWear, wears };
}

/** Largest stage per category, with its share of the total. */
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

/** % change per wear for each category (positive = reduction). */
export function cutsPerWear(after: LcaResult, before: LcaResult): Impacts {
  const out = zeroImpacts();
  for (const k of CATEGORY_KEYS) {
    out[k] = before.perWear[k] ? (1 - after.perWear[k] / before.perWear[k]) * 100 : 0;
  }
  return out;
}

/** Equal-weighted average cut across categories, per wear. Simple stand-in for EF 3.1 single score. */
export function averageCut(after: LcaResult, before: LcaResult): number {
  const c = cutsPerWear(after, before);
  return CATEGORY_KEYS.reduce((a, k) => a + c[k], 0) / CATEGORY_KEYS.length;
}
