// Adversarial critique loop.
//
// Each round, a critic (Claude playing the segment's customer personas plus business personas, or
// the offline critic) attacks the current bundle. It can:
//   - object:  adjust a lever's perceived-sacrifice score on one dimension
//   - veto:    (business personas only) remove a lever for cost / capacity / supply-chain reasons
//   - propose: a NEW variant of a parameterised lever (e.g. 15% recycled instead of 30%), which the
//              engine builds and evaluates with a real LCA like any other lever
// The bundle is re-recommended and the loop repeats until the design holds for two rounds in a
// row, or maxRounds. Every round is logged in full so the run can be downloaded as JSON.
//
// The critic is injected so the loop is testable without the network.

import type { Persona } from "../data/personas";
import { leversFor } from "./categories";
import { buildVariant, VARIANTS } from "./levers";
import { recommend } from "./recommend";
import type { Citation } from "./retrieval";
import type { Lever, PerceptionDim, Product, PvSettings, Recommendation, Segment } from "./types";

export interface Objection {
  persona: string;
  leverId: string;
  dimension: PerceptionDim;
  /** Change to the lever's score on that dimension (0–3 scale, can be negative). */
  delta: number;
  /** Which score the delta applies to. Default "sacrifice"; "benefit" corrects an overstated (or missing) benefit. */
  target?: "sacrifice" | "benefit";
  reason: string;
  /** Research passage the objection rests on, if any (validated server-side against retrieved passages). */
  citation?: Citation;
}

export interface Veto { persona: string; leverId: string; reason: string }

export interface VariantProposal { persona: string; baseLeverId: string; amount: number; reason: string }

export interface CritiqueRequest {
  round: number;
  product: Product;
  segment: Segment;
  settings: PvSettings;
  personas: Persona[];
  bundle: { id: string; name: string; note: string; pricePct: number; sacrifice: Lever["sacrifice"]; benefit: Lever["benefit"] }[];
  /** Parameterised levers the critic may propose variants of, with allowed ranges. */
  variants: { baseLeverId: string; param: string; unit: string; min: number; max: number }[];
  /** Levers already vetoed in earlier rounds. */
  vetoed: string[];
  impactCut: number;
  pricePct: number;
  perceivedValue: number;
  equation: string;
}

export interface CritiqueResponse {
  verdict: "holds" | "revise";
  summary: string;
  objections: Objection[];
  vetoes?: Veto[];
  variants?: VariantProposal[];
}

export type Critic = (req: CritiqueRequest) => Promise<CritiqueResponse>;

export interface RoundLog {
  round: number;
  bundleIds: string[];
  bundle: { id: string; name: string; pricePct: number; sacrifice: Lever["sacrifice"]; benefit: Lever["benefit"] }[];
  perceivedValue: number;
  impactCut: number;
  pricePct: number;
  equation: string;
  critique: CritiqueResponse;
  /** Vetoes and variants that were actually applied (after validation). */
  applied: { vetoed: string[]; addedVariants: string[]; rejectedVariants: VariantProposal[] };
  /** True if nothing in this round changed the design. */
  holds: boolean;
}

export interface LoopResult {
  final: Recommendation | null;
  rounds: RoundLog[];
  /** Levers with critic-adjusted scores and any added variants, for display */
  adjustedLevers: Lever[];
  vetoed: string[];
  stoppedBecause: "holds" | "max-rounds" | "no-bundle";
}

const DIMS: PerceptionDim[] = ["price", "quality", "look", "convenience", "eco", "longevity", "feel"];
const clamp = (n: number) => Math.max(0, Math.min(3, n));

/** Rounds in a row the design must hold before the loop stops. */
export const HOLD_ROUNDS = 2;

export function applyObjections(levers: Lever[], objections: Objection[]): Lever[] {
  return levers.map((l) => {
    const mine = objections.filter((o) => o.leverId === l.id && DIMS.includes(o.dimension));
    if (!mine.length) return l;
    const sacrifice = { ...l.sacrifice };
    const benefit = { ...l.benefit };
    for (const o of mine) {
      const scores = o.target === "benefit" ? benefit : sacrifice;
      scores[o.dimension] = clamp((scores[o.dimension] ?? 0) + o.delta);
    }
    return { ...l, sacrifice, benefit };
  });
}

/** Valid vetoes: by a business persona, on a lever that exists. */
export function validVetoes(vetoes: Veto[] | undefined, personas: Persona[], leverIds: Set<string>): Veto[] {
  const business = new Set(personas.filter((p) => p.kind === "business").map((p) => p.name));
  return (vetoes ?? []).filter((v) => business.has(v.persona) && leverIds.has(v.leverId));
}

export async function runCritiqueLoop(opts: {
  product: Product;
  segment: Segment;
  settings: PvSettings;
  critic: Critic;
  equationOf: (r: Recommendation) => string;
  personas?: Persona[];
  maxRounds?: number;
  levers?: Lever[];
  onRound?: (log: RoundLog) => void;
}): Promise<LoopResult> {
  const max = opts.maxRounds ?? 6;
  const personas = opts.personas ?? [];
  let levers = opts.levers ?? leversFor(opts.product);
  const vetoed = new Set<string>();
  const rounds: RoundLog[] = [];
  let streak = 0;

  for (let round = 1; round <= max; round++) {
    const pool = levers.filter((l) => !vetoed.has(l.id));
    const rec = recommend(opts.product, opts.segment.weights, opts.settings, pool);
    if (!rec) return { final: null, rounds, adjustedLevers: levers, vetoed: [...vetoed], stoppedBecause: "no-bundle" };

    const equation = opts.equationOf(rec);
    const bundle = rec.levers.map((l) => ({ id: l.id, name: l.name, note: l.note, pricePct: l.pricePct, sacrifice: l.sacrifice, benefit: l.benefit }));
    const critique = await opts.critic({
      round, product: opts.product, segment: opts.segment, settings: opts.settings, personas, bundle,
      // Only variants of levers that apply to this product's category.
      variants: VARIANTS.filter((v) => v.build(v.min).applies(opts.product)).map((v) => ({ baseLeverId: v.baseId, param: v.param, unit: v.unit, min: v.min, max: v.max })),
      vetoed: [...vetoed],
      impactCut: rec.impactCut, pricePct: rec.pricePct, perceivedValue: rec.score.value, equation,
    });

    // Vetoes: business personas only, levers that exist.
    const vetoes = validVetoes(critique.vetoes, personas, new Set(levers.map((l) => l.id))).filter((v) => !vetoed.has(v.leverId));
    for (const v of vetoes) vetoed.add(v.leverId);

    // Variants: engine-built and LCA-evaluated like any other lever. Skip duplicates and vetoed ids.
    const added: string[] = [];
    const rejected: VariantProposal[] = [];
    for (const vp of critique.variants ?? []) {
      const l = buildVariant(vp.baseLeverId, vp.amount);
      if (!l) { rejected.push(vp); continue; }
      if (levers.some((x) => x.id === l.id) || vetoed.has(l.id)) continue;
      levers = [...levers, l];
      added.push(l.id);
    }

    const objections = critique.objections.filter((o) => levers.some((l) => l.id === o.leverId));
    const holds = critique.verdict === "holds" && objections.length === 0 && vetoes.length === 0 && added.length === 0;

    const log: RoundLog = {
      round, bundleIds: rec.levers.map((l) => l.id),
      bundle: bundle.map(({ note: _n, ...b }) => b),
      perceivedValue: rec.score.value, impactCut: rec.impactCut, pricePct: rec.pricePct, equation, critique,
      applied: { vetoed: vetoes.map((v) => v.leverId), addedVariants: added, rejectedVariants: rejected },
      holds,
    };
    rounds.push(log);
    opts.onRound?.(log);

    streak = holds ? streak + 1 : 0;
    if (streak >= HOLD_ROUNDS) {
      return { final: rec, rounds, adjustedLevers: levers, vetoed: [...vetoed], stoppedBecause: "holds" };
    }
    levers = applyObjections(levers, objections);
  }
  const final = recommend(opts.product, opts.segment.weights, opts.settings, levers.filter((l) => !vetoed.has(l.id)));
  return { final, rounds, adjustedLevers: levers, vetoed: [...vetoed], stoppedBecause: "max-rounds" };
}

/** Full run as a JSON-serialisable log, for download. */
export function loopLog(res: LoopResult, ctx: { product: Product; segment: Segment; settings: PvSettings; personas: Persona[]; critic: string }) {
  return {
    tool: "Redesign Lab critique loop",
    note: "Screening-level LCA, not verified.",
    createdAt: new Date().toISOString(),
    critic: ctx.critic,
    product: ctx.product,
    segment: ctx.segment,
    settings: ctx.settings,
    personas: ctx.personas,
    stoppedBecause: res.stoppedBecause,
    vetoed: res.vetoed,
    rounds: res.rounds,
    final: res.final && {
      levers: res.final.levers.map((l) => ({ id: l.id, name: l.name, pricePct: l.pricePct, sacrifice: l.sacrifice, benefit: l.benefit })),
      impactCut: res.final.impactCut, pricePct: res.final.pricePct, newPrice: res.final.newPrice,
      perceivedValue: res.final.score.value, score: res.final.score,
    },
  };
}

/**
 * Offline critic used when no API key is configured (and in tests).
 * Deterministic rules standing in for persona judgement.
 */
export const offlineCritic: Critic = async (req) => {
  const objections: Objection[] = [];
  const vetoes: Veto[] = [];
  const variants: VariantProposal[] = [];
  const name = (id: string, fallback: string) => req.personas.find((p) => p.id === id)?.name ?? fallback;
  const business = req.personas.find((p) => p.kind === "business");

  for (const l of req.bundle) {
    if (l.id === "care-label" && (l.sacrifice.convenience ?? 0) < 2) {
      objections.push({ persona: name("main-parent", "Busy parent"), leverId: l.id, dimension: "convenience", delta: 1,
        reason: "I am not hand-sorting laundry or line drying. Most people will ignore the label, so the use-phase saving is overstated." });
    }
    if (l.id === "recycled-cotton-blend" && (l.sacrifice.quality ?? 0) < 1.5) {
      objections.push({ persona: name("main-basics", "Basics loyalist"), leverId: l.id, dimension: "quality", delta: 0.5,
        reason: "If it pills after a few washes I will notice, and I will not rebuy." });
      variants.push({ persona: name("main-basics", "Basics loyalist"), baseLeverId: "recycled-cotton-blend", amount: 15,
        reason: "A smaller recycled share should keep the hand feel I am used to." });
    }
    if (l.id === "durability" && req.segment.id === "cheap" && (l.sacrifice.price ?? 0) < 1) {
      objections.push({ persona: name("cheap-student", "Student on a budget"), leverId: l.id, dimension: "price", delta: 1,
        reason: "Lasting longer does not help me if I cannot afford it at the shelf." });
      variants.push({ persona: name("cheap-student", "Student on a budget"), baseLeverId: "durability", amount: 20,
        reason: "A smaller durability step would keep the price rise small." });
    }
    if (business && l.id === "nearshore-portugal") {
      vetoes.push({ persona: business.name, leverId: l.id, reason: "Portuguese capacity for this volume is not available next season, and labour cost wipes out the margin." });
    }
  }
  const changes = objections.length + vetoes.length + variants.length;
  return changes
    ? { verdict: "revise", summary: `${objections.length} objection(s), ${vetoes.length} veto(es), ${variants.length} variant(s) in round ${req.round}.`, objections, vetoes, variants }
    : { verdict: "holds", summary: "No persona found a change they would notice and dislike enough to reject the product.", objections, vetoes, variants };
};
