// Claude-backed critic: plays the segment's customer personas plus business personas (from
// src/data/personas.ts) and returns objections, business vetoes and lever variants. All output
// is validated before it touches scores.

import Anthropic from "@anthropic-ai/sdk";
import type { Persona } from "../src/data/personas";
import type { Critic, CritiqueRequest, CritiqueResponse, Objection, VariantProposal, Veto } from "../src/lib/critiqueLoop";
import type { PerceptionDim } from "../src/lib/types";
import { citationMatches, DIMENSION_QUERIES, type Hit } from "../src/lib/retrieval";
import { getRetriever } from "./research/store";

const DIMS: PerceptionDim[] = ["price", "quality", "look", "convenience", "eco", "longevity", "feel"];

const SYSTEM = `You are the critique panel for a product redesign tool. You play the personas listed in the request, staying in character (their priorities and the way they talk). Customer personas buy the product; business personas run sourcing, cost and supply chain.

Your job: attack the proposed redesign bundle. For each lever, decide whether a real customer in this segment would NOTICE the change and DISLIKE it enough to change behaviour, using just-noticeable-difference (JND) thinking: changes under the threshold barely register; changes above it get compared to the reference product.

You can do three things:
1. OBJECT (any persona): an adjustment ("delta") to one lever's score on ONE dimension: ${DIMS.join(", ")}. Scale 0–3. Typical deltas 0.5 or 1. "target" is "sacrifice" (default) or "benefit": to say a benefit is overstated, use target "benefit" with a negative delta, not a sacrifice.
2. VETO (business personas only): remove a lever from consideration for a concrete cost, capacity or supply-chain reason. Use sparingly.
3. PROPOSE A VARIANT (any persona): a different amount of one of the listed parameterised levers, within its range, e.g. a smaller recycled share that customers would not notice. The engine will run a real LCA on it.

Rules:
- Only act when you have a concrete, psychologically or commercially grounded reason. Do not invent objections to look thorough.
- Use the exact persona names and lever ids given.
- If nothing material is wrong, return verdict "holds" with empty lists.
- If research passages are provided and one supports an objection, cite it as {"paper": exact title, "page": number}. Never cite a paper or page that is not in the passages.
- Reply with ONLY a JSON object, no prose, matching:
{"verdict":"holds"|"revise","summary":string,
 "objections":[{"persona":string,"leverId":string,"dimension":string,"target":"sacrifice"|"benefit","delta":number,"reason":string,"citation"?:{"paper":string,"page":number}}],
 "vetoes":[{"persona":string,"leverId":string,"reason":string}],
 "variants":[{"persona":string,"baseLeverId":string,"amount":number,"reason":string}]}`;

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

export function validate(
  raw: unknown, leverIds: Set<string>, hits: Hit[] = [],
  ctx: { personas?: Persona[]; variants?: CritiqueRequest["variants"] } = {},
): CritiqueResponse {
  const r = raw as Partial<CritiqueResponse>;
  const personas = ctx.personas ?? [];
  const business = new Set(personas.filter((p) => p.kind === "business").map((p) => p.name));
  const objections: Objection[] = (Array.isArray(r.objections) ? r.objections : [])
    .filter((o): o is Objection =>
      !!o && leverIds.has(o.leverId) && DIMS.includes(o.dimension) && typeof o.delta === "number" && Number.isFinite(o.delta))
    .map((o) => {
      const c = o.citation;
      const citation = c && typeof c.paper === "string" && Number.isInteger(c.page) && citationMatches(c, hits) ? { paper: c.paper, page: c.page } : undefined;
      const target = o.target === "benefit" ? "benefit" as const : "sacrifice" as const;
      return { persona: String(o.persona), leverId: o.leverId, dimension: o.dimension, target, reason: String(o.reason ?? ""), delta: Math.max(-2, Math.min(2, o.delta)), ...(citation ? { citation } : {}) };
    });
  // Vetoes: only business personas, only levers in the bundle.
  const vetoes: Veto[] = (Array.isArray(r.vetoes) ? r.vetoes : [])
    .filter((v): v is Veto => !!v && business.has(v.persona) && leverIds.has(v.leverId))
    .map((v) => ({ persona: v.persona, leverId: v.leverId, reason: String(v.reason ?? "") }));
  // Variants: listed base lever, numeric amount within range.
  const variants: VariantProposal[] = (Array.isArray(r.variants) ? r.variants : [])
    .filter((v): v is VariantProposal => {
      const spec = ctx.variants?.find((x) => x.baseLeverId === v?.baseLeverId);
      return !!spec && typeof v.amount === "number" && v.amount >= spec.min && v.amount <= spec.max;
    })
    .map((v) => ({ persona: String(v.persona), baseLeverId: v.baseLeverId, amount: v.amount, reason: String(v.reason ?? "") }));
  const changes = objections.length + vetoes.length + variants.length;
  const verdict = changes === 0 ? "holds" : "revise";
  return { verdict, summary: String(r.summary ?? ""), objections, vetoes, variants };
}

export const claudeCritic: Critic = async (req) => {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

  const user = {
    round: req.round,
    product: { name: req.product.name, retailPrice: req.product.retailPrice, materials: req.product.materials, dye: req.product.dye, expectedWears: req.product.expectedWears },
    segment: { name: req.segment.name, weights: req.segment.weights },
    personas: req.personas.map((p) => ({ name: p.name, kind: p.kind, priorities: p.priorities, quote: p.quote })),
    parameterisedLevers: req.variants,
    alreadyVetoed: req.vetoed,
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
    max_tokens: 2000,
    system: SYSTEM,
    messages: [{ role: "user", content: `Critique round ${req.round}. Current state:\n${JSON.stringify(user, null, 2)}${research}` }],
  });
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return validate(extractJson(text), new Set(req.bundle.map((b) => b.id)), hits, { personas: req.personas, variants: req.variants });
};
