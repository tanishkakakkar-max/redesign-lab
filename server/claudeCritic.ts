// Claude-backed critic: plays a panel of skeptical customer personas plus one business
// persona and returns structured objections the loop can apply.

import Anthropic from "@anthropic-ai/sdk";
import type { Critic, CritiqueResponse, Objection } from "../src/lib/critiqueLoop";
import type { PerceptionDim } from "../src/lib/types";

const DIMS: PerceptionDim[] = ["price", "quality", "look", "convenience", "eco", "longevity", "feel"];

const SYSTEM = `You are the critique panel for a product redesign tool. You play 4 skeptical personas who would buy the product in the given customer segment, plus 1 business persona (sourcing/cost/supply chain).

Your job: attack the proposed redesign bundle. For each lever, decide whether a real customer in this segment would NOTICE the change and DISLIKE it enough to change behaviour, using just-noticeable-difference (JND) thinking: changes under the threshold barely register; changes above it get compared to the reference product.

Rules:
- Only object when you have a concrete, psychologically grounded reason. Do not invent objections to look thorough.
- Express each objection as an adjustment ("delta") to that lever's perceived-sacrifice score on ONE dimension: ${DIMS.join(", ")}. Scale is 0–3. Typical deltas are 0.5 or 1. Use a negative delta if the current sacrifice score is overstated.
- If no persona has a material objection, return verdict "holds" with an empty objections list.
- Reply with ONLY a JSON object, no prose, matching:
{"verdict":"holds"|"revise","summary":string,"objections":[{"persona":string,"leverId":string,"dimension":string,"delta":number,"reason":string}]}`;

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("No JSON object in Claude reply");
  return JSON.parse(text.slice(start, end + 1));
}

function validate(raw: unknown, leverIds: Set<string>): CritiqueResponse {
  const r = raw as Partial<CritiqueResponse>;
  const objections: Objection[] = (Array.isArray(r.objections) ? r.objections : [])
    .filter((o): o is Objection =>
      !!o && leverIds.has(o.leverId) && DIMS.includes(o.dimension) && typeof o.delta === "number" && Number.isFinite(o.delta))
    .map((o) => ({ ...o, delta: Math.max(-2, Math.min(2, o.delta)) }));
  const verdict = r.verdict === "holds" || objections.length === 0 ? "holds" : "revise";
  return { verdict, summary: String(r.summary ?? ""), objections };
}

export const claudeCritic: Critic = async (req) => {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

  const user = {
    round: req.round,
    product: { name: req.product.name, retailPrice: req.product.retailPrice, materials: req.product.materials, dye: req.product.dye, expectedWears: req.product.expectedWears },
    segment: { name: req.segment.name, weights: req.segment.weights },
    priceJndPercent: req.settings.priceJnd,
    ecoClaimThresholdPercent: req.settings.claimThreshold,
    bundle: req.bundle,
    bundleImpactCutPercent: Number(req.impactCut.toFixed(1)),
    bundlePriceChangePercent: Number(req.pricePct.toFixed(1)),
    perceivedValue: Number(req.perceivedValue.toFixed(2)),
    equation: req.equation,
  };

  const msg = await client.messages.create({
    model,
    max_tokens: 1500,
    system: SYSTEM,
    messages: [{ role: "user", content: `Critique round ${req.round}. Current state:\n${JSON.stringify(user, null, 2)}` }],
  });
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return validate(extractJson(text), new Set(req.bundle.map((b) => b.id)));
};
