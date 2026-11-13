// Adversarial critique loop.
//
// Each round, a critic (Claude playing skeptical customer + business personas, or the
// offline critic) attacks the current bundle. Its objections adjust the levers'
// perceived-sacrifice scores, the bundle is re-recommended, and the loop repeats until
// the critic says the design holds or maxRounds is reached. Every round is logged.
//
// The critic is injected so the loop is testable without the network.

import { LEVERS } from "./levers";
import { recommend } from "./recommend";
import type { Citation } from "./retrieval";
import type { Lever, PerceptionDim, Product, PvSettings, Recommendation, Segment } from "./types";

export interface Objection {
  persona: string;
  leverId: string;
  dimension: PerceptionDim;
  /** Change to the lever's sacrifice score on that dimension (0–3 scale, can be negative). */
  delta: number;
  reason: string;
  /** Research passage the objection rests on, if any (validated server-side against retrieved passages). */
  citation?: Citation;
}

export interface CritiqueRequest {
  round: number;
  product: Product;
  segment: Segment;
  settings: PvSettings;
  bundle: { id: string; name: string; note: string; pricePct: number; sacrifice: Lever["sacrifice"]; benefit: Lever["benefit"] }[];
  impactCut: number;
  pricePct: number;
  perceivedValue: number;
  equation: string;
}

export interface CritiqueResponse {
  verdict: "holds" | "revise";
  summary: string;
  objections: Objection[];
}

export type Critic = (req: CritiqueRequest) => Promise<CritiqueResponse>;

export interface RoundLog {
  round: number;
  bundleIds: string[];
  perceivedValue: number;
  impactCut: number;
  critique: CritiqueResponse;
}

export interface LoopResult {
  final: Recommendation | null;
  rounds: RoundLog[];
  /** Levers with critic-adjusted scores, for display */
  adjustedLevers: Lever[];
  stoppedBecause: "holds" | "max-rounds" | "no-bundle";
}

const DIMS: PerceptionDim[] = ["price", "quality", "look", "convenience", "eco", "longevity", "feel"];
const clamp = (n: number) => Math.max(0, Math.min(3, n));

export function applyObjections(levers: Lever[], objections: Objection[]): Lever[] {
  return levers.map((l) => {
    const mine = objections.filter((o) => o.leverId === l.id && DIMS.includes(o.dimension));
    if (!mine.length) return l;
    const sacrifice = { ...l.sacrifice };
    for (const o of mine) sacrifice[o.dimension] = clamp((sacrifice[o.dimension] ?? 0) + o.delta);
    return { ...l, sacrifice };
  });
}

export async function runCritiqueLoop(opts: {
  product: Product;
  segment: Segment;
  settings: PvSettings;
  critic: Critic;
  equationOf: (r: Recommendation) => string;
  maxRounds?: number;
  levers?: Lever[];
  onRound?: (log: RoundLog) => void;
}): Promise<LoopResult> {
  const max = opts.maxRounds ?? 4;
  let levers = opts.levers ?? LEVERS;
  const rounds: RoundLog[] = [];

  for (let round = 1; round <= max; round++) {
    const rec = recommend(opts.product, opts.segment.weights, opts.settings, levers);
    if (!rec) return { final: null, rounds, adjustedLevers: levers, stoppedBecause: "no-bundle" };

    const critique = await opts.critic({
      round,
      product: opts.product,
      segment: opts.segment,
      settings: opts.settings,
      bundle: rec.levers.map((l) => ({ id: l.id, name: l.name, note: l.note, pricePct: l.pricePct, sacrifice: l.sacrifice, benefit: l.benefit })),
      impactCut: rec.impactCut,
      pricePct: rec.pricePct,
      perceivedValue: rec.score.value,
      equation: opts.equationOf(rec),
    });
    const log: RoundLog = { round, bundleIds: rec.levers.map((l) => l.id), perceivedValue: rec.score.value, impactCut: rec.impactCut, critique };
    rounds.push(log);
    opts.onRound?.(log);

    if (critique.verdict === "holds" || critique.objections.length === 0) {
      return { final: rec, rounds, adjustedLevers: levers, stoppedBecause: "holds" };
    }
    levers = applyObjections(levers, critique.objections);
  }
  const final = recommend(opts.product, opts.segment.weights, opts.settings, levers);
  return { final, rounds, adjustedLevers: levers, stoppedBecause: "max-rounds" };
}

/**
 * Offline critic used when no API key is configured (and in tests).
 * Deterministic rules standing in for persona judgement.
 */
export const offlineCritic: Critic = async (req) => {
  const objections: Objection[] = [];
  for (const l of req.bundle) {
    if (l.id === "care-label" && (l.sacrifice.convenience ?? 0) < 2) {
      objections.push({ persona: "Busy parent", leverId: l.id, dimension: "convenience", delta: 1,
        reason: "I am not hand-sorting laundry or line drying. Most people will ignore the label, so the use-phase saving is overstated." });
    }
    if (l.id === "recycled-cotton-blend" && (l.sacrifice.quality ?? 0) < 1.5) {
      objections.push({ persona: "Basics loyalist", leverId: l.id, dimension: "quality", delta: 0.5,
        reason: "If it pills after a few washes I will notice, and I will not rebuy." });
    }
    if (l.id === "durability" && req.segment.id === "cheap" && (l.sacrifice.price ?? 0) < 1) {
      objections.push({ persona: "Student on a budget", leverId: l.id, dimension: "price", delta: 1,
        reason: "Lasting longer does not help me if I cannot afford it at the shelf." });
    }
  }
  return objections.length
    ? { verdict: "revise", summary: `${objections.length} objection(s) raised in round ${req.round}.`, objections }
    : { verdict: "holds", summary: "No persona found a change they would notice and dislike enough to reject the product.", objections };
};
