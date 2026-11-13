// Evaluate each lever alone, then build a bundle greedily (best perceived value first).

import { calculateLca, impactCut as cutOf } from "./lca.js";
import { leversFor } from "./categories/index.js";
import { conflicts } from "./levers.js";
import { scorePerceivedValue } from "./perceivedValue.js";
import type { Lever, LeverEvaluation, PerceptionDim, Product, PvSettings, Recommendation, SegmentWeights } from "./types.js";

/** A lever with PV at or above this may cross the price JND, and the UI says so. */
export const JUSTIFY_OVER_JND_PV = 1.0;

export function evaluateLevers(
  product: Product, weights: SegmentWeights, settings: PvSettings, levers: Lever[] = leversFor(product),
): LeverEvaluation[] {
  const base = calculateLca(product);
  return levers
    .filter((l) => l.applies(product))
    .map((lever) => {
      const q = lever.apply(product);
      const result = calculateLca(q);
      const impactCut = cutOf(result, base, settings.impactMetric);
      const co2Cut = base.perWear.cc ? (1 - result.perWear.cc / base.perWear.cc) * 100 : 0;
      const score = scorePerceivedValue(
        { impactCut, pricePct: lever.pricePct, sacrifice: lever.sacrifice, benefit: lever.benefit },
        weights, settings,
      );
      const aboveJnd = lever.pricePct > settings.priceJnd || Object.values(lever.sacrifice).some((v) => (v ?? 0) >= 1);
      return { lever, product: q, result, impactCut, co2Cut, score, aboveJnd };
    })
    .sort((a, b) => b.score.value - a.score.value);
}

function mergeDims(into: Partial<Record<PerceptionDim, number>>, add: Partial<Record<PerceptionDim, number>>) {
  for (const [k, v] of Object.entries(add) as [PerceptionDim, number][]) into[k] = (into[k] ?? 0) + v;
}

export function recommend(
  product: Product, weights: SegmentWeights, settings: PvSettings, levers: Lever[] = leversFor(product),
): Recommendation | null {
  const base = calculateLca(product);
  const ranked = evaluateLevers(product, weights, settings, levers);

  let current = product;
  let pricePct = 0;
  const chosen: Lever[] = [];
  const justified: string[] = [];
  const sacrifice: Partial<Record<PerceptionDim, number>> = {};
  const benefit: Partial<Record<PerceptionDim, number>> = {};

  for (const ev of ranked) {
    if (ev.score.value <= 0) continue;
    if (chosen.some((c) => conflicts(c.id, ev.lever.id))) continue;
    if (!ev.lever.applies(current)) continue;
    const nextPrice = pricePct + ev.lever.pricePct;
    const crosses = nextPrice > settings.priceJnd;
    if (crosses && ev.score.value < JUSTIFY_OVER_JND_PV) continue;

    current = ev.lever.apply(current);
    pricePct = nextPrice;
    chosen.push(ev.lever);
    if (crosses) justified.push(ev.lever.id);
    mergeDims(sacrifice, ev.lever.sacrifice);
    mergeDims(benefit, ev.lever.benefit);
  }
  if (!chosen.length) return null;

  const result = calculateLca(current);
  const impactCut = cutOf(result, base, settings.impactMetric);
  const score = scorePerceivedValue({ impactCut, pricePct, sacrifice, benefit }, weights, settings);
  return {
    levers: chosen, justifiedOverJnd: justified, product: current, result,
    impactCut, pricePct, newPrice: product.retailPrice * (1 + pricePct / 100), score,
  };
}
