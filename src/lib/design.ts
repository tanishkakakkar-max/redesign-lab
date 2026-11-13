// A redesign under critique (roadmap step 4, redesign-critique-loop skill): an explicit set of
// levers plus a price adjustment. Evaluating it applies the levers, runs a real LCA (adjusted for
// the behaviour parameters the panel predicted), scores perceived value and builds the JND change
// table. Pure.

import { categoryOf } from "./categories/index.js";
import { type ChangeRow, buildChangeTable, jndCheck, type JndCheck } from "./changeTable.js";
import type { CitationStore } from "./citations.js";
import { calculateLca, impactCut as cutOf } from "./lca.js";
import { scorePerceivedValue } from "./perceivedValue.js";
import {
  isApparel, type LcaResult, type Lever, type PerceptionDim, type Product, type PvScore, type PvSettings, type SegmentWeights,
} from "./types.js";

export interface Design {
  leverIds: string[];
  /** Added to the levers' combined price change, in percentage points (e.g. −3 = absorb 3 points). */
  priceOffsetPct: number;
}

export type BehaviourKey = "careCompliance" | "wearsRealised" | "adoption" | "customerLoss";

/** Behaviour the panel predicts. careCompliance and wearsRealised feed the LCA; the others are reported. */
export interface BehaviourParam {
  key: BehaviourKey;
  /** careCompliance, adoption, customerLoss: share 0–1. wearsRealised: share of the redesign's EXTRA wears customers actually use, 0–1.2. */
  value: number;
  confidence: "high" | "medium" | "low";
  reason: string;
  persona: string;
  round: number;
}

export const BEHAVIOUR_INFO: Record<BehaviourKey, { label: string; min: number; max: number; feedsLca: boolean }> = {
  careCompliance: { label: "Customers who follow the care label", min: 0, max: 1, feedsLca: true },
  wearsRealised: { label: "Share of the redesign's extra wears actually used", min: 0, max: 1.2, feedsLca: true },
  adoption: { label: "Customers who choose the redesign", min: 0, max: 1, feedsLca: false },
  customerLoss: { label: "Customers lost to competitors", min: 0, max: 1, feedsLca: false },
};

export interface DesignEval {
  design: Design;
  /** Levers actually applied, in order (with the panel's adjusted scores). */
  levers: Lever[];
  /** Levers in the design that no longer apply to the product. */
  skipped: string[];
  product: Product;
  /** Redesign LCA after behaviour adjustments. */
  result: LcaResult;
  base: LcaResult;
  impactCut: number;
  co2Cut: number;
  pricePct: number;
  newPrice: number;
  sacrifice: Partial<Record<PerceptionDim, number>>;
  benefit: Partial<Record<PerceptionDim, number>>;
  score: PvScore;
  changeTable: ChangeRow[];
  jnd: JndCheck;
  /** Plain notes on how behaviour changed the LCA. */
  behaviourNotes: string[];
}

export const designKey = (d: Design) => JSON.stringify([[...d.leverIds].sort(), Math.round(d.priceOffsetPct * 100) / 100]);

/** Weighted blend of two LCA results (all fields are linear in the inventory). */
export function blendLca(a: LcaResult, b: LcaResult, wA: number): LcaResult {
  const mix = <T extends Record<string, number>>(x: T, y: T): T =>
    Object.fromEntries(Object.keys(x).map((k) => [k, x[k] * wA + y[k] * (1 - wA)])) as T;
  const mixStages = <T extends Record<string, number>>(x: Record<string, T>, y: Record<string, T>) =>
    Object.fromEntries(Object.keys(x).map((s) => [s, mix(x[s], y[s])])) as Record<string, T>;
  return {
    byStage: mixStages(a.byStage, b.byStage), total: mix(a.total, b.total), perWear: mix(a.perWear, b.perWear),
    inventory: { byStage: mixStages(a.inventory.byStage, b.inventory.byStage), total: mix(a.inventory.total, b.inventory.total), perWear: mix(a.inventory.perWear, b.inventory.perWear) },
    wears: a.wears * wA + b.wears * (1 - wA),
  };
}

const latest = (b: BehaviourParam[], key: BehaviourKey) => [...b].reverse().find((x) => x.key === key);

export function evaluateDesign(opts: {
  product: Product; design: Design; pool: Lever[]; weights: SegmentWeights; settings: PvSettings;
  behaviour?: BehaviourParam[]; citations?: CitationStore;
}): DesignEval {
  const { product, design, pool, weights, settings } = opts;
  const behaviour = opts.behaviour ?? [];
  const base = calculateLca(product);

  let q = product;
  const applied: Lever[] = [], skipped: string[] = [];
  for (const id of design.leverIds) {
    const l = pool.find((x) => x.id === id);
    if (!l || !l.applies(q)) { skipped.push(id); continue; }
    q = l.apply(q);
    applied.push(l);
  }

  // Behaviour → LCA. wearsRealised says how much of the redesign's EXTRA life customers actually use
  // (people who replace on trend never reach the extra wears; they still wear it as long as before).
  // careCompliance blends the use phase between the new care routine and the customer's old habits.
  const notes: string[] = [];
  const wr = latest(behaviour, "wearsRealised");
  let modelled = q;
  if (wr && wr.value !== 1 && q.expectedWears > product.expectedWears) {
    const extra = q.expectedWears - product.expectedWears;
    modelled = { ...q, expectedWears: Math.max(1, Math.round(product.expectedWears + extra * wr.value)) };
    notes.push(`Wears ${q.expectedWears} → ${modelled.expectedWears}: ${Math.round(wr.value * 100)}% of the ${extra} extra wears are used (${wr.confidence} confidence).`);
  }
  let result = calculateLca(modelled);
  const cc = latest(behaviour, "careCompliance");
  if (cc && isApparel(modelled) && isApparel(product)) {
    const careChanged = modelled.washTempC !== product.washTempC || modelled.tumbleDry !== product.tumbleDry || modelled.wearsPerWash !== product.wearsPerWash;
    if (careChanged) {
      const oldHabits = { ...modelled, washTempC: product.washTempC, tumbleDry: product.tumbleDry, wearsPerWash: product.wearsPerWash };
      result = blendLca(result, calculateLca(oldHabits), cc.value);
      notes.push(`Use phase blended: ${Math.round(cc.value * 100)}% follow the new care label, the rest keep old habits (${cc.confidence} confidence).`);
    }
  }

  const sacrifice: Partial<Record<PerceptionDim, number>> = {}, benefit: Partial<Record<PerceptionDim, number>> = {};
  for (const l of applied) {
    for (const [k, v] of Object.entries(l.sacrifice) as [PerceptionDim, number][]) sacrifice[k] = (sacrifice[k] ?? 0) + v;
    for (const [k, v] of Object.entries(l.benefit) as [PerceptionDim, number][]) benefit[k] = (benefit[k] ?? 0) + v;
  }
  const pricePct = applied.reduce((a, l) => a + l.pricePct, 0) + design.priceOffsetPct;
  const impactCut = cutOf(result, base, settings.impactMetric);
  const score = scorePerceivedValue({ impactCut, pricePct, sacrifice, benefit }, weights, settings);
  // The table shows the behaviour-adjusted product, so it matches the LCA.
  const changeTable = buildChangeTable({ product, redesign: modelled, levers: applied, pricePct, impactCut, base, result, settings, citations: opts.citations, unit: categoryOf(product).unit });

  return {
    design, levers: applied, skipped, product: q, result, base, impactCut,
    co2Cut: base.perWear.cc ? (1 - result.perWear.cc / base.perWear.cc) * 100 : 0,
    pricePct, newPrice: product.retailPrice * (1 + pricePct / 100), sacrifice, benefit, score,
    changeTable, jnd: jndCheck(changeTable, score), behaviourNotes: notes,
  };
}
