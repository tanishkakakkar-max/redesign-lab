// Full report of one design (roadmap step 6): inputs, LCA by stage, the PV equation, critique
// rounds and every data source. Pure and JSON-serialisable: used for JSON/PDF export and saving.

import { EF_CATEGORIES, EF_SOURCE } from "../data/ef.js";
import { INDICATORS, isPlaceholder } from "../data/factors.js";
import { categoryOf } from "./categories/index.js";
import { citationLabel } from "./citations.js";
import { singleScore, stagesOf, weightedScores } from "./lca.js";
import { equationText } from "./perceivedValue.js";
import { citation, usedSources } from "./sources.js";
import type { LcaResult, Lever, Product, PvSettings, Recommendation, Segment } from "./types.js";

export const REPORT_DISCLAIMER = "Screening-level LCA, not verified. Not ISO 14040/44 compliant; do not use for public comparative claims.";

export interface DesignReport {
  title: string;
  createdAt: string;
  disclaimer: string;
  product: Product;
  /** Product category and a plain-language summary of the inputs. */
  category: string;
  inputs: string[];
  segment: { id: string; name: string };
  settings: PvSettings;
  lca: {
    functionalUnit: string;
    wears: number;
    singleScorePerWear_uPt: number;
    categories: { key: string; name: string; unit: string; basis: string; perUnit: number; perWear: number; scoreShare: number; byStage: Record<string, number> }[];
    inventoryPerUnit: Record<string, { value: number; unit: string }>;
  };
  levers: { id: string; name: string; pricePct: number; impactCut: number; perceivedValue: number; noticeability: Record<string, { score: number; source: string }> }[];
  recommendation: null | {
    levers: string[];
    impactCut: number;
    pricePct: number;
    newPrice: number;
    perceivedValue: number;
    equation: string;
  };
  critique: unknown | null;
  sources: { factor: string; stage: string; source: string; year: number | null; url?: string; placeholder: boolean; detail: string }[];
}

export function buildReport(opts: {
  product: Product; segment: Segment; settings: PvSettings; base: LcaResult;
  evals: { lever: Lever; impactCut: number; score: { value: number } }[];
  rec: Recommendation | null; critiqueLog?: unknown; createdAt?: string;
}): DesignReport {
  const { product, base, rec } = opts;
  const w = weightedScores(base.perWear);
  const stages = stagesOf(product);
  const cat = categoryOf(product);
  const score = singleScore(base.perWear) || 1;
  return {
    title: `${product.name}: redesign report`,
    createdAt: opts.createdAt ?? new Date().toISOString(),
    disclaimer: REPORT_DISCLAIMER,
    product,
    category: cat.name,
    inputs: cat.describe(product),
    segment: { id: opts.segment.id, name: opts.segment.name },
    settings: opts.settings,
    lca: {
      functionalUnit: `one ${cat.useNoun}`,
      wears: base.wears,
      singleScorePerWear_uPt: singleScore(base.perWear) * 1e6,
      categories: EF_CATEGORIES.map((c) => ({
        key: c.key, name: c.name, unit: c.unit, basis: c.basis,
        perUnit: base.total[c.key], perWear: base.perWear[c.key], scoreShare: w[c.key] / score,
        byStage: Object.fromEntries(stages.map((s) => [s.name, base.byStage[s.key][c.key]])),
      })),
      inventoryPerUnit: Object.fromEntries(INDICATORS.map((i) => [i.name, { value: base.inventory.total[i.key], unit: i.unit }])),
    },
    levers: opts.evals.map((e) => ({
      id: e.lever.id, name: e.lever.name, pricePct: e.lever.pricePct, impactCut: e.impactCut, perceivedValue: e.score.value,
      noticeability: Object.fromEntries(
        [...new Set([...Object.keys(e.lever.sacrifice), ...Object.keys(e.lever.citations ?? {})])].map((d) => [
          d, { score: e.lever.sacrifice[d as keyof typeof e.lever.sacrifice] ?? 0, source: citationLabel(e.lever.citations?.[d as keyof typeof e.lever.sacrifice]) },
        ]),
      ),
    })),
    recommendation: rec && {
      levers: rec.levers.map((l) => l.name),
      impactCut: rec.impactCut, pricePct: rec.pricePct, newPrice: rec.newPrice, perceivedValue: rec.score.value,
      equation: `PV = PB − PS   (segment: ${opts.segment.name}, price JND ${opts.settings.priceJnd}%)\n\n${equationText(rec.score)}`,
    },
    critique: opts.critiqueLog ?? null,
    sources: [
      ...usedSources(product).map((u) => ({
        factor: u.label, stage: stages.find((s) => s.key === u.stage)?.name ?? u.stage, source: u.ref.source, year: u.ref.year,
        ...(u.ref.url ? { url: u.ref.url } : {}), placeholder: isPlaceholder(u.ref), detail: citation(u.ref),
      })),
      { factor: "EF normalisation & weighting", stage: "Single score", source: EF_SOURCE.source, year: EF_SOURCE.year, url: EF_SOURCE.url, placeholder: false, detail: EF_SOURCE.source },
    ],
  };
}
