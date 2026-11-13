// Perceived value = perceived benefit − perceived sacrifice.
// Every term carries its formula so the UI can show exactly how the number was built.

import type { PerceptionDim, PvScore, PvSettings, SegmentWeights, Term } from "./types.js";

export interface PvInput {
  /** Average impact cut per wear, % (positive = better) */
  impactCut: number;
  pricePct: number;
  sacrifice: Partial<Record<PerceptionDim, number>>;
  benefit: Partial<Record<PerceptionDim, number>>;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function scorePerceivedValue(input: PvInput, w: SegmentWeights, s: PvSettings): PvScore {
  const benefitTerms: Term[] = [];
  const sacrificeTerms: Term[] = [];
  const jnd = Math.max(1, s.priceJnd);
  const claim = Math.max(1, s.claimThreshold);

  // Eco benefit only registers in proportion to how claimable the cut is (capped at 2× threshold).
  const ecoRatio = Math.max(0, Math.min(2, input.impactCut / claim));
  if (ecoRatio > 0) {
    benefitTerms.push({
      label: "eco claim",
      value: w.eco * ecoRatio,
      formula: `${w.eco} × min(2, ${r2(input.impactCut)}% ÷ ${claim}%)`,
    });
  }
  for (const [dim, pts] of Object.entries(input.benefit) as [PerceptionDim, number][]) {
    benefitTerms.push({ label: dim, value: w[dim] * pts, formula: `${w[dim]} × ${pts}` });
  }
  if (input.pricePct < 0) {
    benefitTerms.push({
      label: "lower price",
      value: w.price * (-input.pricePct / jnd),
      formula: `${w.price} × ${r2(-input.pricePct)}% ÷ ${jnd}%`,
    });
  }

  // Price increases below the JND are discounted; above it they are penalised.
  if (input.pricePct > 0) {
    const over = input.pricePct > jnd;
    const mult = over ? 1.5 : 0.5;
    sacrificeTerms.push({
      label: "price",
      value: w.price * (input.pricePct / jnd) * mult,
      formula: `${w.price} × ${r2(input.pricePct)}% ÷ ${jnd}% × ${mult} (${over ? "above" : "below"} JND)`,
    });
  }
  for (const [dim, pts] of Object.entries(input.sacrifice) as [PerceptionDim, number][]) {
    if (pts) sacrificeTerms.push({ label: dim, value: w[dim] * pts, formula: `${w[dim]} × ${pts}` });
  }

  const benefit = benefitTerms.reduce((a, t) => a + t.value, 0);
  const sacrifice = sacrificeTerms.reduce((a, t) => a + t.value, 0);
  return { benefit, sacrifice, value: benefit - sacrifice, benefitTerms, sacrificeTerms };
}

/** Plain-text equation, e.g. for export or the critique prompt. */
export function equationText(score: PvScore): string {
  const fmt = (ts: Term[]) => (ts.length ? ts.map((t) => `${t.value.toFixed(2)} [${t.label}: ${t.formula}]`).join("\n   + ") : "0");
  return [
    `PB = ${fmt(score.benefitTerms)}`,
    `   = ${score.benefit.toFixed(2)}`,
    `PS = ${fmt(score.sacrificeTerms)}`,
    `   = ${score.sacrifice.toFixed(2)}`,
    `PV = PB − PS = ${score.benefit.toFixed(2)} − ${score.sacrifice.toFixed(2)} = ${score.value >= 0 ? "+" : ""}${score.value.toFixed(2)}`,
  ].join("\n");
}
