// Critique loop, following .claude/skills/redesign-critique-loop/SKILL.md as closely as an app can.
//
// The design under critique is explicit (levers + price adjustment, see design.ts). Each round:
//   1. Every persona of the five-role panel gives one objection and a verdict
//      (Accept / Accept with logged trade-off / Reject), optionally a score correction and a
//      behaviour estimate (care-label compliance, wears realised, adoption, customer loss).
//   2. The panel proposes ONE concrete revision that changes the design: a lever variant, removing
//      or adding a lever, or a price change. The engine evaluates it with a real LCA.
//   3. The loop pauses for the user (interactive) or accepts the revision (automatic).
// The honesty rules are enforced in code, not only in the prompt:
//   - No conceding to persuasion: a persona that rejected can only accept after the design changed
//     (or the user overruled it); otherwise its Accept is turned back into a Reject.
//   - No softening: after round 1, score corrections that make an unchanged design look better are dropped.
//   - Over-JND sacrifices block "satisfied" unless an over-JND benefit outweighs them (changeTable.jndCheck).
//   - "Not worth it" is a valid outcome; the round limit defaults to 5.
// The critic is injected so the loop is testable without the network. Pure: no fetch, no React.

import { personasFor, type Persona, type RoleId } from "../data/personas.js";
import { categoryOf } from "./categories/index.js";
import { type ChangeRow, NO_DATA } from "./changeTable.js";
import type { CitationStore } from "./citations.js";
import {
  BEHAVIOUR_INFO, type BehaviourKey, type BehaviourParam, type Design, designKey, type DesignEval, evaluateDesign,
} from "./design.js";
import { baseLeverId, buildVariant, conflicts, leverAmount, VARIANTS } from "./levers.js";
import { equationText } from "./perceivedValue.js";
import { recommend } from "./recommend.js";
import type { Citation } from "./retrieval.js";
import { isFootwear, type Lever, type PerceptionDim, type Product, type PvSettings, type Segment } from "./types.js";

export type Verdict = "accept" | "accept-tradeoff" | "reject";

export interface PanelEntry {
  role: RoleId;
  persona: string;
  verdict: Verdict;
  /** The persona's single strongest objection to the current version ("" if none). */
  objection: string;
  /** Lever or change-table row the objection is about. */
  leverId?: string;
  row?: string;
  /** For "accept-tradeoff": the trade-off being logged. */
  tradeoff?: string;
  /** Correction to one perception score (0–3 scale). */
  adjustment?: { dimension: PerceptionDim; target: "sacrifice" | "benefit"; delta: number };
  behaviour?: { key: BehaviourKey; value: number; confidence: "high" | "medium" | "low"; reason: string };
  citation?: Citation;
  /** Set by the loop when an honesty rule overrode the critic. */
  enforced?: string;
  /** Set when the user overruled this persona. */
  overruled?: string;
}

export type Revision =
  | { kind: "variant"; baseLeverId: string; amount: number; reason: string }
  | { kind: "remove"; leverId: string; reason: string }
  | { kind: "add"; leverId: string; reason: string }
  | { kind: "price"; pct: number; reason: string }
  | { kind: "none"; reason: string };

export interface CritiqueResponse {
  summary: string;
  panel: PanelEntry[];
  revision: Revision;
  /** The smallest real-world test that would check the weakest assumption. */
  nextTest?: string;
}

export interface CritiqueRequest {
  round: number;
  roundLimit: number;
  product: Product;
  segment: Segment;
  settings: PvSettings;
  personas: Persona[];
  design: {
    levers: { id: string; name: string; note: string; pricePct: number; sacrifice: Lever["sacrifice"]; benefit: Lever["benefit"] }[];
    priceOffsetPct: number; pricePct: number; newPrice: number; impactCut: number; perceivedValue: number; equation: string;
  };
  changeTable: ChangeRow[];
  jnd: { ok: boolean; reason: string };
  /** Levers that could be added, and parameterised levers that could be re-proposed at another amount. */
  availableLevers: { id: string; name: string; note: string; pricePct: number }[];
  variants: { baseLeverId: string; param: string; unit: string; min: number; max: number; current: number | null }[];
  /** What happened so far: verdicts per round, revisions, and the user's counterarguments. */
  history: { round: number; verdicts: { persona: string; verdict: Verdict; objection: string }[]; revision: string; accepted: boolean }[];
  counterarguments: string[];
  behaviour: { key: BehaviourKey; value: number; confidence: string }[];
}

export type Critic = (req: CritiqueRequest) => Promise<CritiqueResponse>;

export interface Decision {
  /** Accept or reject the panel's proposed revision. */
  revision: "accept" | "reject";
  /** Overrule personas (their verdict counts as Accept; logged as unresolved). */
  overrules?: { role: RoleId; reason: string }[];
  /** A counterargument the panel must answer next round. */
  counter?: string;
  /** Change direction: replace the design with this one (wins over the revision). */
  direction?: Design;
  stop?: boolean;
  /** True when made by automatic mode rather than a person. */
  auto?: boolean;
}

export interface RoundLog {
  round: number;
  design: Design;
  designSummary: { levers: { id: string; name: string }[]; pricePct: number; newPrice: number; impactCut: number; perceivedValue: number };
  changeTable: ChangeRow[];
  jnd: { ok: boolean; reason: string };
  equation: string;
  behaviourNotes: string[];
  summary: string;
  panel: PanelEntry[];
  revision: Revision;
  revisionValid: boolean;
  revisionNote: string;
  decision?: Decision & { designChanged: boolean };
}

export type LoopStatus = "ready" | "awaiting-user" | "satisfied" | "round-limit" | "not-worth-it" | "stopped";

export interface LoopState {
  product: Product;
  segment: Segment;
  settings: PvSettings;
  personas: Persona[];
  roundLimit: number;
  citations?: CitationStore;
  /** Levers the design can use, with the panel's score corrections and any variants added. */
  pool: Lever[];
  design: Design;
  behaviour: BehaviourParam[];
  adjustments: { round: number; persona: string; leverId: string; dimension: PerceptionDim; target: "sacrifice" | "benefit"; delta: number }[];
  overrules: { round: number; role: RoleId; persona: string; reason: string }[];
  counterarguments: { round: number; text: string }[];
  rounds: RoundLog[];
  status: LoopStatus;
  statusReason: string;
  nextTest?: string;
}

export const DEFAULT_ROUND_LIMIT = 5;
const DIMS: PerceptionDim[] = ["price", "quality", "look", "convenience", "eco", "longevity", "feel"];
const clamp = (n: number) => Math.max(0, Math.min(3, n));
export const isDone = (s: LoopStatus) => s === "satisfied" || s === "round-limit" || s === "not-worth-it" || s === "stopped";

export function evaluate(state: LoopState): DesignEval {
  return evaluateDesign({
    product: state.product, design: state.design, pool: state.pool, weights: state.segment.weights,
    settings: state.settings, behaviour: state.behaviour, citations: state.citations,
  });
}

/** Start a loop on the recommended bundle (or a given design). */
export function startLoop(opts: {
  product: Product; segment: Segment; settings: PvSettings; pool: Lever[];
  personas?: Persona[]; roundLimit?: number; citations?: CitationStore; design?: Design;
}): LoopState {
  const personas = opts.personas ?? personasFor(categoryOf(opts.product).id, opts.segment.id);
  const rec = opts.design ? null : recommend(opts.product, opts.segment.weights, opts.settings, opts.pool);
  const design = opts.design ?? { leverIds: rec?.levers.map((l) => l.id) ?? [], priceOffsetPct: 0 };
  const empty = design.leverIds.length === 0;
  return {
    product: opts.product, segment: opts.segment, settings: opts.settings, personas,
    roundLimit: Math.max(1, Math.min(10, opts.roundLimit ?? DEFAULT_ROUND_LIMIT)), citations: opts.citations,
    pool: opts.pool, design, behaviour: [], adjustments: [], overrules: [], counterarguments: [], rounds: [],
    status: empty ? "not-worth-it" : "ready",
    statusReason: empty ? "No lever adds perceived value at these settings, so there is no redesign to critique. Keep the baseline or try another direction." : "",
  };
}

// ---------------------------------------------------------------------------------------------
// Revisions
// ---------------------------------------------------------------------------------------------

/** Check a revision against the current design; returns the new design and pool, or why it is invalid. */
export function applyRevision(state: LoopState, r: Revision): { ok: true; design: Design; pool: Lever[] } | { ok: false; why: string } {
  const d = state.design;
  const inDesign = (id: string) => d.leverIds.includes(id);
  switch (r.kind) {
    case "none": return { ok: false, why: "No revision proposed." };
    case "remove":
      if (!inDesign(r.leverId)) return { ok: false, why: `"${r.leverId}" is not in the design.` };
      return { ok: true, design: { ...d, leverIds: d.leverIds.filter((x) => x !== r.leverId) }, pool: state.pool };
    case "add": {
      const l = state.pool.find((x) => x.id === r.leverId);
      if (!l) return { ok: false, why: `Unknown lever "${r.leverId}".` };
      if (inDesign(l.id)) return { ok: false, why: "That lever is already in the design." };
      if (!l.applies(evaluate(state).product)) return { ok: false, why: `"${l.name}" does not apply to this product.` };
      if (d.leverIds.some((x) => conflicts(x, l.id))) return { ok: false, why: `"${l.name}" conflicts with a lever in the design.` };
      return { ok: true, design: { ...d, leverIds: [...d.leverIds, l.id] }, pool: state.pool };
    }
    case "variant": {
      const v = buildVariant(r.baseLeverId, r.amount);
      if (!v) {
        const spec = VARIANTS.find((x) => x.baseId === r.baseLeverId);
        return { ok: false, why: spec ? `Amount must be ${spec.min}–${spec.max}${spec.unit}.` : `"${r.baseLeverId}" has no adjustable amount.` };
      }
      if (!v.applies(state.product)) return { ok: false, why: `"${v.name}" does not apply to this product.` };
      if (inDesign(v.id)) return { ok: false, why: "That variant is already the design; it would not change anything." };
      const pool = state.pool.some((x) => x.id === v.id) ? state.pool : [...state.pool, v];
      const kept = d.leverIds.filter((x) => baseLeverId(x) !== baseLeverId(v.id));
      if (kept.some((x) => conflicts(x, v.id))) return { ok: false, why: `"${v.name}" conflicts with a lever in the design.` };
      return { ok: true, design: { ...d, leverIds: [...kept, v.id] }, pool };
    }
    case "price": {
      if (!Number.isFinite(r.pct) || r.pct === 0 || Math.abs(r.pct) > 20) return { ok: false, why: "Price change must be non-zero and within ±20 points." };
      const offset = Math.round((d.priceOffsetPct + r.pct) * 100) / 100;
      const total = evaluate(state).pricePct + r.pct;
      if (total < -30) return { ok: false, why: "That would cut the price by more than 30%." };
      return { ok: true, design: { ...d, priceOffsetPct: offset }, pool: state.pool };
    }
  }
}

export function describeRevision(r: Revision, pool: Lever[]): string {
  const name = (id: string) => pool.find((l) => l.id === id)?.name ?? id;
  switch (r.kind) {
    case "variant": return `Change ${name(r.baseLeverId)} to ${buildVariant(r.baseLeverId, r.amount)?.name ?? `${r.amount}`}`;
    case "remove": return `Remove ${name(r.leverId)}`;
    case "add": return `Add ${name(r.leverId)}`;
    case "price": return `${r.pct > 0 ? "Raise" : "Lower"} the price by ${Math.abs(r.pct)} points`;
    case "none": return "No revision";
  }
}

// ---------------------------------------------------------------------------------------------
// One round
// ---------------------------------------------------------------------------------------------

export const effectiveVerdict = (p: PanelEntry): Verdict => (p.overruled ? "accept" : p.verdict);

export function buildRequest(state: LoopState, ev: DesignEval = evaluate(state)): CritiqueRequest {
  const inDesign = new Set(state.design.leverIds);
  return {
    round: state.rounds.length + 1,
    roundLimit: state.roundLimit,
    product: state.product, segment: state.segment, settings: state.settings, personas: state.personas,
    design: {
      levers: ev.levers.map((l) => ({ id: l.id, name: l.name, note: l.note, pricePct: l.pricePct, sacrifice: l.sacrifice, benefit: l.benefit })),
      priceOffsetPct: state.design.priceOffsetPct, pricePct: ev.pricePct, newPrice: ev.newPrice, impactCut: ev.impactCut,
      perceivedValue: ev.score.value, equation: equationText(ev.score),
    },
    changeTable: ev.changeTable,
    jnd: { ok: ev.jnd.ok, reason: ev.jnd.reason },
    availableLevers: state.pool.filter((l) => !inDesign.has(l.id) && !l.id.includes("@") && l.applies(ev.product))
      .map((l) => ({ id: l.id, name: l.name, note: l.note, pricePct: l.pricePct })),
    variants: VARIANTS.filter((v) => v.build(v.default).applies(state.product)).map((v) => {
      const cur = state.design.leverIds.find((id) => baseLeverId(id) === v.baseId);
      return { baseLeverId: v.baseId, param: v.param, unit: v.unit, min: v.min, max: v.max, current: cur ? leverAmount(cur) : null };
    }),
    history: state.rounds.map((r) => ({
      round: r.round,
      verdicts: r.panel.map((p) => ({ persona: p.persona, verdict: effectiveVerdict(p), objection: p.objection })),
      revision: describeRevision(r.revision, state.pool),
      accepted: !!r.decision?.designChanged,
    })),
    counterarguments: state.counterarguments.map((c) => `Round ${c.round}: ${c.text}`),
    behaviour: state.behaviour.map((b) => ({ key: b.key, value: b.value, confidence: b.confidence })),
  };
}

/**
 * Enforce the honesty rules on a critic response for the current state. Exported for tests.
 * - Every role gets exactly one entry; a missing verdict counts as Reject.
 * - No conceding: Reject last round + no design change since + not overruled → Accept becomes Reject.
 * - No softening: after round 1 on an unchanged design, corrections that improve the design are dropped.
 */
export function enforceHonesty(state: LoopState, res: CritiqueResponse): PanelEntry[] {
  const prev = state.rounds[state.rounds.length - 1];
  const unchanged = !!prev && designKey(prev.design) === designKey(state.design);
  return state.personas.map((persona) => {
    const got = res.panel.find((p) => p.role === persona.role);
    const e: PanelEntry = got
      ? { ...got, persona: persona.name }
      : { role: persona.role, persona: persona.name, verdict: "reject", objection: "", enforced: "No verdict returned for this persona, so it counts as Reject." };
    const before = prev?.panel.find((p) => p.role === persona.role);
    if (before && unchanged && before.verdict === "reject" && !before.overruled && e.verdict !== "reject") {
      e.enforced = `No conceding to persuasion: this persona rejected in round ${prev.round} and the design has not changed since, so its ${e.verdict === "accept" ? "Accept" : "Accept with trade-off"} counts as Reject.`;
      e.verdict = "reject";
      if (!e.objection) e.objection = before.objection;
    }
    if (e.adjustment && prev && unchanged) {
      const softens = (e.adjustment.target === "sacrifice" && e.adjustment.delta < 0) || (e.adjustment.target === "benefit" && e.adjustment.delta > 0);
      if (softens) {
        e.enforced = [e.enforced, "No softening: a correction that makes the unchanged design look better was dropped."].filter(Boolean).join(" ");
        delete e.adjustment;
      }
    }
    return e;
  });
}

/** Ask the panel about the current design. Leaves the loop awaiting a decision. */
export async function critiqueRound(state: LoopState, critic: Critic): Promise<LoopState> {
  if (isDone(state.status)) return state;
  const ev = evaluate(state);
  const res = await critic(buildRequest(state, ev));
  const panel = enforceHonesty(state, res);
  const rev: Revision = res.revision ?? { kind: "none", reason: "" };
  const check = applyRevision(state, rev);
  const round: RoundLog = {
    round: state.rounds.length + 1,
    design: state.design,
    designSummary: { levers: ev.levers.map((l) => ({ id: l.id, name: l.name })), pricePct: ev.pricePct, newPrice: ev.newPrice, impactCut: ev.impactCut, perceivedValue: ev.score.value },
    changeTable: ev.changeTable, jnd: { ok: ev.jnd.ok, reason: ev.jnd.reason }, equation: equationText(ev.score), behaviourNotes: ev.behaviourNotes,
    summary: res.summary ?? "", panel, revision: rev,
    revisionValid: check.ok, revisionNote: check.ok ? "" : check.why,
  };
  return { ...state, rounds: [...state.rounds, round], status: "awaiting-user", statusReason: "", nextTest: res.nextTest || state.nextTest };
}

/** Apply score corrections to the pool. Never mutates. */
export function applyAdjustments(pool: Lever[], adj: { leverId: string; dimension: PerceptionDim; target: "sacrifice" | "benefit"; delta: number }[]): Lever[] {
  return pool.map((l) => {
    const mine = adj.filter((a) => a.leverId === l.id && DIMS.includes(a.dimension));
    if (!mine.length) return l;
    const sacrifice = { ...l.sacrifice }, benefit = { ...l.benefit };
    for (const a of mine) {
      const s = a.target === "benefit" ? benefit : sacrifice;
      s[a.dimension] = clamp((s[a.dimension] ?? 0) + a.delta);
    }
    return { ...l, sacrifice, benefit };
  });
}

/** Apply the user's (or automatic) decision to the round awaiting one, then check the stopping criteria. */
export function decide(state: LoopState, decision: Decision): LoopState {
  if (state.status !== "awaiting-user") return state;
  const r = state.rounds[state.rounds.length - 1];

  // Overrules: logged, and the persona's verdict counts as Accept.
  const overrules = (decision.overrules ?? []).filter((o) => r.panel.some((p) => p.role === o.role));
  const panel = r.panel.map((p) => {
    const o = overrules.find((x) => x.role === p.role);
    return o ? { ...p, overruled: o.reason || "Overruled by the user." } : p;
  });

  // Score corrections from non-overruled personas, on levers in the design.
  const newAdj = panel.flatMap((p) => (p.adjustment && !p.overruled && p.leverId && state.design.leverIds.includes(p.leverId)
    ? [{ round: r.round, persona: p.persona, leverId: p.leverId, ...p.adjustment, delta: Math.max(-2, Math.min(2, p.adjustment.delta)) }] : []));
  const pool0 = applyAdjustments(state.pool, newAdj);

  // Behaviour estimates (in range, latest wins).
  const behaviour = [...state.behaviour];
  for (const p of panel) {
    const b = p.behaviour;
    if (!b || !(b.key in BEHAVIOUR_INFO)) continue;
    const info = BEHAVIOUR_INFO[b.key];
    if (!Number.isFinite(b.value) || b.value < info.min || b.value > info.max) continue;
    if (b.key === "careCompliance" && isFootwear(state.product)) continue;
    behaviour.push({ ...b, persona: p.persona, round: r.round });
  }

  // Design change: the user's new direction, else the accepted revision. On the last allowed round
  // nothing is applied: the panel could never critique it, so the final output stays on the design
  // the panel actually judged, and the unevaluated revision is reported instead.
  let design = state.design, pool = pool0;
  const lastRound = state.rounds.length >= state.roundLimit;
  if (lastRound) {
    // leave the design as judged
  } else if (decision.direction) {
    design = { leverIds: [...new Set(decision.direction.leverIds)].filter((id) => pool.some((l) => l.id === id)), priceOffsetPct: decision.direction.priceOffsetPct };
  } else if (decision.revision === "accept" && r.revisionValid) {
    const c = applyRevision({ ...state, pool }, r.revision);
    if (c.ok) { design = c.design; pool = c.pool; }
  }
  const designChanged = designKey(design) !== designKey(state.design);

  const next: LoopState = {
    ...state, pool, design, behaviour,
    adjustments: [...state.adjustments, ...newAdj],
    overrules: [...state.overrules, ...overrules.map((o) => ({ round: r.round, role: o.role, persona: r.panel.find((p) => p.role === o.role)!.persona, reason: o.reason || "Overruled by the user." }))],
    counterarguments: decision.counter?.trim() ? [...state.counterarguments, { round: r.round, text: decision.counter.trim().slice(0, 1000) }] : state.counterarguments,
    rounds: [...state.rounds.slice(0, -1), { ...r, panel, decision: { ...decision, overrules, designChanged } }],
  };
  return withStatus(next, designChanged, !!decision.stop);
}

function withStatus(s: LoopState, designChanged: boolean, stop: boolean): LoopState {
  if (s.design.leverIds.length === 0) {
    return { ...s, status: "not-worth-it", statusReason: "Every lever was removed. Keep the baseline or try a different redesign direction." };
  }
  if (stop) return { ...s, status: "stopped", statusReason: "Stopped by the user." };
  const last = s.rounds[s.rounds.length - 1];
  const ev = evaluate(s);
  const allAccept = last.panel.every((p) => effectiveVerdict(p) !== "reject");
  if (!designChanged && allAccept && ev.impactCut <= 0) {
    return { ...s, status: "not-worth-it", statusReason: `The panel accepts, but with its behaviour estimates the redesign no longer cuts impact (${(-ev.impactCut).toFixed(1)}% per ${categoryOf(s.product).useNoun}). Keep the baseline or try a different direction.` };
  }
  if (!designChanged && allAccept && ev.jnd.ok && ev.score.value > 0) {
    return { ...s, status: "satisfied", statusReason: "Every persona accepts (or logged a trade-off), and every sacrifice is under its JND or outweighed by a benefit over its JND." };
  }
  if (s.rounds.length >= s.roundLimit) {
    return { ...s, status: "round-limit", statusReason: `Stopped at the ${s.roundLimit}-round limit with objections unresolved.` };
  }
  const why = !designChanged && allAccept
    ? (ev.jnd.ok ? "The panel accepts, but perceived value is not positive yet." : `The panel accepts, but the JND rule fails: ${ev.jnd.reason}`)
    : "";
  return { ...s, status: "ready", statusReason: why };
}

/** Automatic mode: run rounds and accept every valid revision until the loop stops. */
export async function runAuto(state: LoopState, critic: Critic, onRound?: (s: LoopState) => void): Promise<LoopState> {
  let s = state;
  while (!isDone(s.status)) {
    s = await critiqueRound(s, critic);
    s = decide(s, { revision: "accept", auto: true });
    onRound?.(s);
  }
  return s;
}

// ---------------------------------------------------------------------------------------------
// Final output (the skill's seven parts)
// ---------------------------------------------------------------------------------------------

export interface FinalOutput {
  outcome: LoopStatus;
  recommendation: string;
  finalRedesign: { levers: string[]; priceChangePct: number; newPrice: number; impactCut: number; changes: ChangeRow[] };
  changeTable: ChangeRow[];
  jnd: { ok: boolean; reason: string };
  behaviour: (BehaviourParam & { label: string; feedsLca: boolean })[];
  behaviourNotes: string[];
  valueEquation: { weights: Record<string, number>; equation: string; benefit: number; sacrifice: number; value: number; trace: { term: string; formula: string; adjustedBy: string[] }[] };
  decisionTrail: {
    round: number; levers: string[]; perceivedValue: number;
    objections: { persona: string; verdict: Verdict; objection: string; enforced?: string; overruled?: string }[];
    revision: string; revisionAccepted: boolean; verdictChanges: { persona: string; from: Verdict; to: Verdict }[]; counter?: string;
  }[];
  unresolved: { rejects: { persona: string; objection: string }[]; assumptions: string[]; overrules: string[]; jnd: string | null; skippedLevers: string[]; notEvaluated: string | null };
  nextTest: string;
}

export function finalOutput(state: LoopState): FinalOutput {
  const ev = evaluate(state);
  const last = state.rounds[state.rounds.length - 1];
  // An eco redesign that doesn't cut impact, or isn't worth more than it costs customers, isn't worth it.
  const notWorth = state.status === "not-worth-it" || ev.score.value <= 0 || !ev.jnd.ok || ev.impactCut <= 0;
  const latestBehaviour = (Object.keys(BEHAVIOUR_INFO) as BehaviourKey[])
    .map((k) => [...state.behaviour].reverse().find((b) => b.key === k))
    .filter((b): b is BehaviourParam => !!b)
    .map((b) => ({ ...b, label: BEHAVIOUR_INFO[b.key].label, feedsLca: BEHAVIOUR_INFO[b.key].feedsLca }));

  const trail = state.rounds.map((r, i) => {
    const before = state.rounds[i - 1];
    const counter = state.counterarguments.find((c) => c.round === r.round);
    return {
      round: r.round, levers: r.designSummary.levers.map((l) => l.name), perceivedValue: r.designSummary.perceivedValue,
      objections: r.panel.map((p) => ({ persona: p.persona, verdict: effectiveVerdict(p), objection: p.objection, ...(p.enforced ? { enforced: p.enforced } : {}), ...(p.overruled ? { overruled: p.overruled } : {}) })),
      revision: describeRevision(r.revision, state.pool) + (r.revisionValid ? "" : ` (invalid: ${r.revisionNote})`),
      revisionAccepted: !!r.decision?.designChanged,
      verdictChanges: before ? r.panel.flatMap((p) => {
        const b = before.panel.find((x) => x.role === p.role);
        return b && effectiveVerdict(b) !== effectiveVerdict(p) ? [{ persona: p.persona, from: effectiveVerdict(b), to: effectiveVerdict(p) }] : [];
      }) : [],
      ...(counter ? { counter: counter.text } : {}),
    };
  });

  const trace = [...ev.score.sacrificeTerms, ...ev.score.benefitTerms].map((t) => ({
    term: t.label, formula: t.formula,
    adjustedBy: state.adjustments.filter((a) => a.dimension === t.label && ev.levers.some((l) => l.id === a.leverId))
      .map((a) => `Round ${a.round}: ${a.persona} ${a.delta > 0 ? "+" : ""}${a.delta} ${a.target} on ${ev.levers.find((l) => l.id === a.leverId)?.name ?? a.leverId}`),
  }));

  const assumptions = [
    ...ev.changeTable.filter((r) => r.assumed && r.source === NO_DATA).map((r) => `${r.attribute}: threshold ${r.thresholdLabel} is an assumption (no JND research cited).`),
    ...latestBehaviour.filter((b) => b.confidence === "low").map((b) => `${b.label} = ${b.value} is a low-confidence estimate (${b.persona}).`),
  ];

  return {
    outcome: state.status,
    recommendation: notWorth
      ? "Not worth it: keep the baseline, or try a different redesign direction."
      : state.status === "satisfied" ? "Proceed: hand this redesign and the behaviour parameters to the LCA, then run the test below."
      : "Proceed with caution: unresolved objections remain (see below).",
    finalRedesign: {
      levers: ev.levers.map((l) => l.name), priceChangePct: ev.pricePct, newPrice: ev.newPrice, impactCut: ev.impactCut,
      changes: ev.changeTable.filter((r) => r.baseline !== r.redesign),
    },
    changeTable: ev.changeTable,
    jnd: { ok: ev.jnd.ok, reason: ev.jnd.reason },
    behaviour: latestBehaviour,
    behaviourNotes: ev.behaviourNotes,
    valueEquation: {
      weights: { ...state.segment.weights }, equation: equationText(ev.score),
      benefit: ev.score.benefit, sacrifice: ev.score.sacrifice, value: ev.score.value, trace,
    },
    decisionTrail: trail,
    unresolved: {
      rejects: last ? last.panel.filter((p) => effectiveVerdict(p) === "reject").map((p) => ({ persona: p.persona, objection: p.objection })) : [],
      assumptions,
      overrules: state.overrules.map((o) => `Round ${o.round}: ${o.persona} overruled (${o.reason})`),
      jnd: ev.jnd.ok ? null : ev.jnd.reason,
      skippedLevers: ev.skipped,
      notEvaluated: last && state.status === "round-limit" && (last.revisionValid || last.decision?.direction)
        ? `The round limit was reached before the panel could judge the last proposal (${last.decision?.direction ? "your change of direction" : describeRevision(last.revision, state.pool)}), so it was not applied.`
        : null,
    },
    nextTest: state.nextTest || smallestTest(ev, latestBehaviour),
  };
}

/** Fallback when the critic didn't name one: test the weakest assumption that matters most. */
function smallestTest(ev: DesignEval, behaviour: BehaviourParam[]): string {
  const low = behaviour.find((b) => b.confidence === "low" && BEHAVIOUR_INFO[b.key].feedsLca);
  if (low) return `${BEHAVIOUR_INFO[low.key].label} is a low-confidence guess (${low.value}) that changes the LCA. Measure it with a small pilot: give the redesign to 30–50 customers and survey them after a month.`;
  const row = ev.changeTable.filter((r) => r.assumed && r.direction === "sacrifice").sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0))[0];
  if (row) return `The JND for "${row.attribute}" is assumed. Run a paired-comparison test (baseline vs redesign, 30+ regular customers) to see whether people notice the change.`;
  if (ev.changeTable.some((r) => r.key === "price")) return "Run a price A/B test on the product page for two weeks to check whether the new price changes conversion.";
  return "Run a small sensory comparison (baseline vs redesign) with regular customers before committing.";
}

/** Full run as a JSON-serialisable log, for download and saving. */
export function loopLog(state: LoopState, ctx: { critic: string; mode: "auto" | "interactive" }) {
  return {
    tool: "Redesign Lab critique loop (redesign-critique-loop skill)",
    note: "Screening-level LCA, not verified.",
    createdAt: new Date().toISOString(),
    critic: ctx.critic,
    mode: ctx.mode,
    product: state.product,
    segment: state.segment,
    settings: state.settings,
    personas: state.personas,
    roundLimit: state.roundLimit,
    stoppedBecause: state.status,
    statusReason: state.statusReason,
    rounds: state.rounds,
    final: finalOutput(state),
  };
}

// ---------------------------------------------------------------------------------------------
// Offline critic: deterministic rules standing in for persona judgement (no API key, and tests).
// ---------------------------------------------------------------------------------------------

export const offlineCritic: Critic = async (req) => {
  const name = (role: RoleId) => req.personas.find((p) => p.role === role)?.name ?? role;
  const rows = req.changeTable;
  const price = rows.find((r) => r.key === "price");
  const eco = rows.find((r) => r.key === "eco");
  const levers = req.design.levers;
  const careLever = levers.find((l) => (l.sacrifice.convenience ?? 0) >= 1);
  const sensory = rows.find((r) => r.direction === "sacrifice" && r.status === "over" && r.leverId && /^(feel|look|quality) /.test(r.attribute));
  const nearshore = levers.find((l) => l.id === "nearshore-portugal");
  const longevity = levers.find((l) => (l.benefit.longevity ?? 0) > 0);

  const panel: PanelEntry[] = [];
  // 1. Price-sensitive regular
  if (price && price.direction === "sacrifice" && price.status === "over") {
    panel.push({ role: "price", persona: name("price"), verdict: "reject", row: "price",
      objection: `Why am I paying ${price.changePct!.toFixed(1)}% more? That's over the ${price.thresholdLabel} I'd notice.`,
      behaviour: { key: "customerLoss", value: 0.1, confidence: "low", reason: "Some regulars switch to a cheaper alternative above the price JND." } });
  } else if (price && price.direction === "sacrifice") {
    panel.push({ role: "price", persona: name("price"), verdict: "accept-tradeoff", row: "price", objection: "",
      tradeoff: `A ${price.changePct!.toFixed(1)}% rise is under the ${price.thresholdLabel} JND; most regulars won't notice.` });
  } else panel.push({ role: "price", persona: name("price"), verdict: "accept", objection: "" });

  // 2. Convenience-first user
  if (careLever) {
    panel.push({ role: "convenience", persona: name("convenience"), verdict: "reject", leverId: careLever.id,
      objection: `"${careLever.name}" adds effort to my routine. I won't change how I do it.`,
      behaviour: { key: "careCompliance", value: 0.35, confidence: "low", reason: "Most customers ignore care labels; assume about a third comply." } });
  } else panel.push({ role: "convenience", persona: name("convenience"), verdict: "accept", objection: "" });

  // 3. Habit-driven loyalist
  if (sensory) {
    panel.push({ role: "loyalist", persona: name("loyalist"), verdict: "reject", leverId: sensory.leverId, row: sensory.key,
      objection: `I'd notice the change in ${sensory.attribute.split(" ")[0]}: ${sensory.redesign} is over the ${sensory.thresholdLabel} threshold.` });
  } else panel.push({ role: "loyalist", persona: name("loyalist"), verdict: "accept", objection: "" });

  // 4. Lapsed eco-intender: predicts behaviour, rarely blocks.
  if (longevity) {
    panel.push({ role: "eco-intender", persona: name("eco-intender"), verdict: "accept-tradeoff", leverId: longevity.id, objection: "",
      tradeoff: "I'll buy it, but I replace things when they look tired, not when they wear out.",
      behaviour: { key: "wearsRealised", value: 0.85, confidence: "medium", reason: "Style-driven replacement means not every extra wear is used." } });
  } else if (eco && eco.status === "under") {
    panel.push({ role: "eco-intender", persona: name("eco-intender"), verdict: "accept-tradeoff", row: "eco", objection: "",
      tradeoff: `The impact cut (${eco.redesign}) is under the claim threshold, so it won't change what I buy.` });
  } else panel.push({ role: "eco-intender", persona: name("eco-intender"), verdict: "accept", objection: "" });

  // 5. Business-side critic
  if (nearshore) {
    panel.push({ role: "business", persona: name("business"), verdict: "reject", leverId: nearshore.id,
      objection: "Moving production roughly doubles labour cost and restarts supplier qualification; we can't hit next season." });
  } else if (req.design.priceOffsetPct < 0) {
    panel.push({ role: "business", persona: name("business"), verdict: "accept-tradeoff", objection: "",
      tradeoff: `Absorbing ${Math.abs(req.design.priceOffsetPct)} points of price hits margin; acceptable for a launch, review after a season.` });
  } else panel.push({ role: "business", persona: name("business"), verdict: "accept", objection: "" });

  // One revision, in priority order: business blocker, sensory variant/removal, convenience, price.
  let revision: Revision = { kind: "none", reason: "No persona's objection needs a design change." };
  const smaller = (id: string) => {
    const spec = req.variants.find((v) => v.baseLeverId === baseLeverId(id));
    if (!spec || spec.current == null) return null;
    const amount = Math.max(spec.min, Math.round(spec.current / 2));
    return amount < spec.current ? amount : null;
  };
  if (nearshore) revision = { kind: "remove", leverId: nearshore.id, reason: "Business can't deliver it." };
  else if (sensory?.leverId) {
    const amt = smaller(sensory.leverId);
    revision = amt != null
      ? { kind: "variant", baseLeverId: baseLeverId(sensory.leverId), amount: amt, reason: "A smaller step should stay under the sensory JND." }
      : { kind: "remove", leverId: sensory.leverId, reason: "The sensory change is over the JND and can't be scaled down." };
  } else if (careLever) revision = { kind: "remove", leverId: careLever.id, reason: "Customers won't follow it; the use-phase saving is overstated." };
  else if (price && price.direction === "sacrifice" && price.status === "over") {
    revision = { kind: "price", pct: -Math.ceil(price.changePct! - req.settings.priceJnd + 0.5), reason: "Absorb enough cost to bring the rise under the price JND." };
  }

  const rejects = panel.filter((p) => p.verdict === "reject").length;
  return {
    summary: rejects ? `${rejects} persona(s) reject round ${req.round}.` : `The panel accepts round ${req.round}.`,
    panel, revision,
  };
};
