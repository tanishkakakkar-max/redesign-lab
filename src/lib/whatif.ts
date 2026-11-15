// "What if?": evaluate any set of levers, and every partial adoption of the recommended bundle
// (each lever alone, each pair, ...), so a team can see what they keep if they only ship part of it.
// Every row is a real LCA via evaluateDesign, never an estimate. Pure.

import { evaluateDesign } from "./design.js";
import { conflicts } from "./levers.js";
import type { Lever, Product, PvSettings, SegmentWeights } from "./types.js";

export interface WhatIfRow {
  leverIds: string[];
  names: string[];
  /** % cut per use in the selected impact metric (positive = better). */
  impactCut: number;
  /** kg CO₂e per use. */
  co2PerUse: number;
  /** % change in CO₂e per use (positive = reduction). */
  co2Cut: number;
  pricePct: number;
  newPrice: number;
  perceivedValue: number;
  benefit: number;
  sacrifice: number;
  /** Sacrifices under their JND, or outweighed by an over-JND benefit (changeTable.jndCheck). */
  jndOk: boolean;
  /** Share of the full recommendation's impact cut this set keeps, % (null if the full cut is ~0). */
  shareOfFull: number | null;
  /** Levers that can't be combined, if any (the later one wins when applied). */
  conflict: string | null;
  /** Levers that no longer apply once the earlier ones are applied. */
  skipped: string[];
}

interface Ctx { product: Product; pool: Lever[]; weights: SegmentWeights; settings: PvSettings }

function row(ctx: Ctx, ids: string[], fullCut: number | null): WhatIfRow {
  const ev = evaluateDesign({ product: ctx.product, design: { leverIds: ids, priceOffsetPct: 0 }, pool: ctx.pool, weights: ctx.weights, settings: ctx.settings });
  const pairs = ids.flatMap((a, i) => ids.slice(i + 1).filter((b) => conflicts(a, b)).map((b) => [a, b]));
  const name = (id: string) => ctx.pool.find((l) => l.id === id)?.name ?? id;
  return {
    leverIds: ids, names: ids.map(name),
    impactCut: ev.impactCut, co2PerUse: ev.result.perWear.cc, co2Cut: ev.co2Cut,
    pricePct: ev.pricePct, newPrice: ev.newPrice,
    perceivedValue: ev.score.value, benefit: ev.score.benefit, sacrifice: ev.score.sacrifice,
    jndOk: ev.jnd.ok,
    shareOfFull: fullCut !== null && Math.abs(fullCut) > 1e-6 ? (ev.impactCut / fullCut) * 100 : null,
    conflict: pairs.length ? pairs.map(([a, b]) => `${name(a)} + ${name(b)}`).join("; ") : null,
    skipped: ev.skipped,
  };
}

/** Evaluate one chosen set of levers (in the order given). */
export function evaluateSelection(ctx: Ctx & { ids: string[]; fullIds?: string[] }): WhatIfRow {
  const full = ctx.fullIds?.length ? row(ctx, ctx.fullIds, null).impactCut : null;
  return row(ctx, ctx.ids, full);
}

/**
 * Every non-empty subset of the recommended levers, smallest first and best value first within a
 * size. Above `maxLevers` levers (2^n grows fast) only singles, pairs and the full set are shown.
 */
export function partialAdoption(ctx: Ctx & { recIds: string[]; maxLevers?: number }): WhatIfRow[] {
  const ids = ctx.recIds;
  if (!ids.length) return [];
  const fullCut = row(ctx, ids, null).impactCut;
  const n = ids.length;
  const subsets: string[][] = [];
  if (n <= (ctx.maxLevers ?? 6)) {
    for (let mask = 1; mask < 1 << n; mask++) subsets.push(ids.filter((_, i) => mask & (1 << i)));
  } else {
    for (let i = 0; i < n; i++) subsets.push([ids[i]]);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) subsets.push([ids[i], ids[j]]);
    subsets.push(ids);
  }
  return subsets
    .map((s) => row(ctx, s, fullCut))
    .sort((a, b) => a.leverIds.length - b.leverIds.length || b.perceivedValue - a.perceivedValue);
}

/** The best set of each size by perceived value, for a quick summary ("best single lever", "best pair"). */
export function bestBySize(rows: WhatIfRow[]): WhatIfRow[] {
  const out: WhatIfRow[] = [];
  for (const r of rows) if (!out.some((o) => o.leverIds.length === r.leverIds.length)) out.push(r);
  return out;
}
