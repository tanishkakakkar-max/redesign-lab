// Claude-backed critic for ONE round of the critique loop.
// Mirrors .claude/skills/redesign-critique-loop/SKILL.md: five roles, a JND change table, one
// objection and a verdict per persona, one concrete revision, behaviour estimates for the LCA.
// Keep this prompt in sync with the skill. All output is validated before it touches scores; the
// honesty rules are enforced again in code (src/lib/critiqueLoop.ts enforceHonesty).

import type { RoleId } from "../src/data/personas.js";
import type { Critic, CritiqueRequest, CritiqueResponse, PanelEntry, Revision } from "../src/lib/critiqueLoop.js";
import { BEHAVIOUR_INFO, type BehaviourKey } from "../src/lib/design.js";
import { citationMatches, DIMENSION_QUERIES, type Hit } from "../src/lib/retrieval.js";
import type { PerceptionDim } from "../src/lib/types.js";
import { askClaude, extractJson } from "./claude.js";
import { getRetriever } from "./research/store.js";

const DIMS: PerceptionDim[] = ["price", "quality", "look", "convenience", "eco", "longevity", "feel"];
const VERDICTS = ["accept", "accept-tradeoff", "reject"] as const;

const SYSTEM = `You run one round of a critique panel that stress-tests an eco redesign of an existing product. The goal is a redesign people will actually choose and use, not one that only looks good on paper.

THE PANEL: the request lists five personas, adapted to this product and segment. Play all five, in character:
1. Price-sensitive regular: reacts to any cost increase, compares to alternatives, asks "why am I paying more?"
2. Convenience-first user: counts extra steps, effort, care changes, waiting.
3. Habit-driven loyalist: notices and resents changes to the familiar sensory experience (feel, look, fit). Channels the paper-straw backlash.
4. Lapsed eco-intender: supports the redesign in principle but behaves inconsistently. Their job is to predict ACTUAL behaviour (the intention-behaviour gap), not stated attitudes.
5. Business-side critic: unit cost, supply-chain risk, operations, staff training, and "would customers feel tricked if they found out about this change?"

THE CHANGE TABLE in the request lists every attribute the redesign changes, with % change, benefit/sacrifice, the JND threshold, its source and over/under. JND is relative (Weber's law). Sacrifices should be UNDER their JND. Benefits only count if they are OVER their JND. Rows whose source is "No data - assumption" use an assumed threshold: treat them as uncertain and say so.

EACH PERSONA:
- States its single strongest objection to the CURRENT version, tied to a change-table row or lever where possible. Do not repeat an objection that has already been resolved (see history).
- Gives a verdict: "accept", "accept-tradeoff" (accept, logging the trade-off), or "reject".
- Optionally corrects one perception score of one lever in the design: {"dimension", "target": "sacrifice"|"benefit", "delta"} on the 0–3 scale (typical ±0.5 or 1).
- Optionally gives a behaviour estimate whenever its objection is really about how the product will be used. Keys: careCompliance (share 0–1 who follow a new care label), wearsRealised (share 0–1.2 of the redesign's EXTRA wears customers actually use; 0 = they replace it as soon as before), adoption (share 0–1 who choose the redesign), customerLoss (share 0–1 lost to competitors). Give a confidence: high, medium or low. These feed the LCA recalculation, so be realistic.

THEN propose ONE concrete revision that addresses the rejections. A revision must change the design; better wording is not a revision. Options:
- {"kind":"variant","baseLeverId","amount"}: a different amount of a parameterised lever (within its listed range)
- {"kind":"remove","leverId"} or {"kind":"add","leverId"} (from availableLevers)
- {"kind":"price","pct"}: change the price by pct percentage points (negative = absorb cost)
- {"kind":"none"} only if nothing needs to change.

RULES THAT KEEP THE LOOP HONEST:
- No conceding to persuasion: a persona that rejected earlier only accepts if the design actually changed to address its objection, or the user overruled it. Counterarguments from the user are arguments, not design changes: answer them, but they alone do not flip a verdict.
- No softening over time: later rounds are exactly as demanding as round 1.
- An over-JND sacrifice is only acceptable if an over-JND benefit clearly outweighs it in the value equation; otherwise it stays a reject.
- "Not worth it" is a valid outcome: if no revision can work, say so in the summary and propose removing the problem lever.
- Use only lever ids from the request. If research passages are provided and one supports an objection, cite it as {"paper": exact title, "page": number}; never cite anything else.

Also name the smallest real-world test (survey, pilot, A/B) that would check the weakest assumption so far.

Reply with ONLY JSON, no prose:
{"summary": string,
 "panel": [{"role": "price"|"convenience"|"loyalist"|"eco-intender"|"business", "verdict": "accept"|"accept-tradeoff"|"reject", "objection": string, "tradeoff"?: string, "leverId"?: string, "row"?: string,
            "adjustment"?: {"dimension": string, "target": "sacrifice"|"benefit", "delta": number},
            "behaviour"?: {"key": string, "value": number, "confidence": "high"|"medium"|"low", "reason": string},
            "citation"?: {"paper": string, "page": number}}],
 "revision": {"kind": ..., "reason": string, ...},
 "nextTest": string}`;

/** Top research passages for the levers in the design, deduplicated. */
function passagesFor(levers: { name: string; note: string; sacrifice: object }[]): Hit[] {
  const r = getRetriever();
  if (!r) return [];
  const seen = new Set<string>();
  const out: Hit[] = [];
  for (const l of levers) {
    const dims = Object.keys(l.sacrifice).filter((d) => d in DIMENSION_QUERIES);
    const q = `${l.name} ${l.note} ${dims.map((d) => DIMENSION_QUERIES[d]).join(" ")} ${DIMENSION_QUERIES.price}`;
    for (const h of r.search(q, 3)) if (!seen.has(h.chunk.id)) { seen.add(h.chunk.id); out.push(h); }
  }
  return out.slice(0, 10);
}

const str = (v: unknown, max = 600) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Validate an untrusted panel response against the request. Unknown roles, levers or values are dropped. */
export function validate(raw: unknown, req: CritiqueRequest, hits: Hit[] = []): CritiqueResponse {
  const r = (raw ?? {}) as Record<string, unknown>;
  const roles = new Set<RoleId>(req.personas.map((p) => p.role));
  const designIds = new Set(req.design.levers.map((l) => l.id));
  const rowKeys = new Set(req.changeTable.map((x) => x.key));

  const panel: PanelEntry[] = [];
  for (const e of Array.isArray(r.panel) ? r.panel : []) {
    const x = (e ?? {}) as Record<string, unknown>;
    const role = x.role as RoleId;
    if (!roles.has(role) || panel.some((p) => p.role === role)) continue;
    if (!VERDICTS.includes(x.verdict as (typeof VERDICTS)[number])) continue;
    const entry: PanelEntry = {
      role, persona: req.personas.find((p) => p.role === role)!.name,
      verdict: x.verdict as PanelEntry["verdict"], objection: str(x.objection),
    };
    if (str(x.tradeoff)) entry.tradeoff = str(x.tradeoff);
    if (typeof x.leverId === "string" && designIds.has(x.leverId)) entry.leverId = x.leverId;
    if (typeof x.row === "string" && rowKeys.has(x.row)) entry.row = x.row;
    const a = (x.adjustment ?? null) as Record<string, unknown> | null;
    const delta = num(a?.delta);
    if (a && entry.leverId && DIMS.includes(a.dimension as PerceptionDim) && delta !== null && delta !== 0) {
      entry.adjustment = { dimension: a.dimension as PerceptionDim, target: a.target === "benefit" ? "benefit" : "sacrifice", delta: Math.max(-2, Math.min(2, delta)) };
    }
    const b = (x.behaviour ?? null) as Record<string, unknown> | null;
    const bv = num(b?.value);
    if (b && typeof b.key === "string" && b.key in BEHAVIOUR_INFO && bv !== null) {
      const info = BEHAVIOUR_INFO[b.key as BehaviourKey];
      if (bv >= info.min && bv <= info.max) {
        entry.behaviour = { key: b.key as BehaviourKey, value: bv, confidence: b.confidence === "high" || b.confidence === "medium" ? b.confidence : "low", reason: str(b.reason, 300) };
      }
    }
    const c = (x.citation ?? null) as { paper?: unknown; page?: unknown } | null;
    if (c && typeof c.paper === "string" && Number.isInteger(c.page) && citationMatches({ paper: c.paper, page: c.page as number }, hits)) {
      entry.citation = { paper: c.paper, page: c.page as number };
    }
    panel.push(entry);
  }

  const rv = (r.revision ?? {}) as Record<string, unknown>;
  const reason = str(rv.reason, 400);
  let revision: Revision = { kind: "none", reason };
  if (rv.kind === "variant" && typeof rv.baseLeverId === "string" && num(rv.amount) !== null) revision = { kind: "variant", baseLeverId: rv.baseLeverId, amount: num(rv.amount)!, reason };
  else if (rv.kind === "remove" && typeof rv.leverId === "string") revision = { kind: "remove", leverId: rv.leverId, reason };
  else if (rv.kind === "add" && typeof rv.leverId === "string") revision = { kind: "add", leverId: rv.leverId, reason };
  else if (rv.kind === "price" && num(rv.pct) !== null) revision = { kind: "price", pct: num(rv.pct)!, reason };

  return { summary: str(r.summary, 800), panel, revision, nextTest: str(r.nextTest, 400) || undefined };
}

export const claudeCritic: Critic = async (req) => {
  const hits = passagesFor(req.design.levers);
  const research = hits.length
    ? `\n\nResearch passages (cite only these):\n${hits.map((h) => `- ${h.chunk.title}, p. ${h.chunk.page}: ${h.chunk.text}`).join("\n")}`
    : "";
  const context = {
    round: req.round, roundLimit: req.roundLimit,
    product: req.product,
    segment: { id: req.segment.id, name: req.segment.name, weights: req.segment.weights },
    priceJndPercent: req.settings.priceJnd, ecoClaimThresholdPercent: req.settings.claimThreshold,
    personas: req.personas.map((p) => ({ role: p.role, name: p.name, profile: p.profile, priorities: p.priorities, quote: p.quote })),
    design: req.design,
    changeTable: req.changeTable.map((r) => ({ key: r.key, attribute: r.attribute, baseline: r.baseline, redesign: r.redesign, changePct: r.changePct === null ? null : Number(r.changePct.toFixed(1)), direction: r.direction, threshold: r.thresholdLabel, source: r.source, status: r.status, leverId: r.leverId })),
    jndRule: req.jnd,
    availableLevers: req.availableLevers,
    parameterisedLevers: req.variants,
    history: req.history,
    userCounterarguments: req.counterarguments,
    behaviourSoFar: req.behaviour,
  };

  const text = await askClaude({
    system: SYSTEM,
    user: `Round ${req.round} of at most ${req.roundLimit}.\n${JSON.stringify(context, null, 2)}${research}`,
    effort: "medium",
  });
  return validate(extractJson(text), req, hits);
};
