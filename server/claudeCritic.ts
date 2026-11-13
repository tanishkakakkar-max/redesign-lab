// Claude-backed critic: plays a panel of skeptical customer personas plus one business
// persona and returns structured objections the loop can apply.

import Anthropic from "@anthropic-ai/sdk";
import type { Critic, CritiqueResponse, Objection } from "../src/lib/critiqueLoop";
import type { PerceptionDim } from "../src/lib/types";
import { citationMatches, DIMENSION_QUERIES, type Hit } from "../src/lib/retrieval";
import { getRetriever } from "./research/store";

const DIMS: PerceptionDim[] = ["price", "quality", "look", "convenience", "eco", "longevity", "feel"];

const SYSTEM = `You are the critique panel for a product redesign tool. You play 4 skeptical personas who would buy the product in the given customer segment, plus 1 business persona (sourcing/cost/supply chain).

Your job: attack the proposed redesign bundle. For each lever, decide whether a real customer in this segment would NOTICE the change and DISLIKE it enough to change behaviour, using just-noticeable-difference (JND) thinking: changes under the threshold barely register; changes above it get compared to the reference product.

Rules:
- Only object when you have a concrete, psychologically grounded reason. Do not invent objections to look thorough.
- Express each objection as an adjustment ("delta") to that lever's perceived-sacrifice score on ONE dimension: ${DIMS.join(", ")}. Scale is 0–3. Typical deltas are 0.5 or 1. Use a negative delta if the current sacrifice score is overstated.
- If no persona has a material objection, return verdict "holds" with an empty objections list.
- If research passages are provided and one supports an objection, cite it as {"paper": exact title, "page": number}. Never cite a paper or page that is not in the passages.
- Reply with ONLY a JSON object, no prose, matching:
{"verdict":"holds"|"revise","summary":string,"objections":[{"persona":string,"leverId":string,"dimension":string,"delta":number,"reason":string,"citation"?:{"paper":string,"page":number}}]}`;

/** Top research passages for each lever in the bundle, deduplicated. */
function passagesFor(bundle: { name: string; note: string; sacrifice: object }[]): Hit[] {
  const r = getRetriever();
  if (!r) return [];
  const seen = new Set<string>();
  const out: Hit[] = [];
  for (const l of bundle) {
    const dims = Object.keys(l.sacrifice).filter((d) => d in DIMENSION_QUERIES);
    const q = `${l.name} ${l.note} ${dims.map((d) => DIMENSION_QUERIES[d]).join(" ")} ${DIMENSION_QUERIES.price}`;
    for (const h of r.search(q, 3)) if (!seen.has(h.chunk.id)) { seen.add(h.chunk.id); out.push(h); }
  }
  return out.slice(0, 10);
}

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("No JSON object in Claude reply");
  return JSON.parse(text.slice(start, end + 1));
}

export function validate(raw: unknown, leverIds: Set<string>, hits: Hit[] = []): CritiqueResponse {
  const r = raw as Partial<CritiqueResponse>;
  const objections: Objection[] = (Array.isArray(r.objections) ? r.objections : [])
    .filter((o): o is Objection =>
      !!o && leverIds.has(o.leverId) && DIMS.includes(o.dimension) && typeof o.delta === "number" && Number.isFinite(o.delta))
    .map((o) => {
      const c = o.citation;
      const citation = c && typeof c.paper === "string" && Number.isInteger(c.page) && citationMatches(c, hits) ? { paper: c.paper, page: c.page } : undefined;
      return { persona: String(o.persona), leverId: o.leverId, dimension: o.dimension, reason: String(o.reason ?? ""), delta: Math.max(-2, Math.min(2, o.delta)), ...(citation ? { citation } : {}) };
    });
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

  const hits = passagesFor(req.bundle);
  const research = hits.length
    ? `\n\nResearch passages (cite only these):\n${hits.map((h) => `- ${h.chunk.title}, p. ${h.chunk.page}: ${h.chunk.text}`).join("\n")}`
    : "";

  const msg = await client.messages.create({
    model,
    max_tokens: 1500,
    system: SYSTEM,
    messages: [{ role: "user", content: `Critique round ${req.round}. Current state:\n${JSON.stringify(user, null, 2)}${research}` }],
  });
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return validate(extractJson(text), new Set(req.bundle.map((b) => b.id)), hits);
};
