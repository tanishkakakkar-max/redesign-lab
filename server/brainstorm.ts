// "Brainstorm more ideas": ask Claude for product-specific redesign ideas expressed as structured
// product edits. Every idea is validated with ideaToLever (src/lib/edits.ts); ideas that can't be
// expressed as edits are returned with the reason. Scores are Claude's proposal and labelled so.

import { askClaude, extractJson } from "./claude.js";
import { EF_CATEGORIES } from "../src/data/ef.js";
import { ADHESIVES, DYE, GRID, MATERIALS, PACKAGING, SOLES, TRANSPORT } from "../src/data/factors.js";
import { categoryOf } from "../src/lib/categories/index.js";
import { COMPONENTS } from "../src/data/components.js";
import { ideaToLever, OPS_BY_CATEGORY } from "../src/lib/edits.js";
import { calculateLca, hotspots, stagesOf, weightedScores } from "../src/lib/lca.js";
import { isBom, type Product } from "../src/lib/types.js";

/** One line of documentation per edit operation, shown to Claude for the product's category. */
const OP_DOCS: Record<string, string> = {
  setPackaging: '{"op":"setPackaging","packaging":PACKAGING}',
  scaleWears: '{"op":"scaleWears","pct":-50..150}        change expected wears by pct %',
  setFactoryCountry: '{"op":"setFactoryCountry","country":COUNTRY}',
  replaceTransportMode: '{"op":"replaceTransportMode","from":MODE,"to":MODE}',
  swapMaterial: '{"op":"swapMaterial","from":MATERIAL,"to":MATERIAL,"sharePct":1-100}   move that share of a material\'s ORIGINAL percentage to another (swaps of 70 and 30 from one material move all of it)',
  setDye: '{"op":"setDye","dye":DYE}',
  scaleWeight: '{"op":"scaleWeight","pct":-40..40}        change garment weight by pct %',
  setCuttingWaste: '{"op":"setCuttingWaste","pct":0-60}       absolute cutting waste %',
  scaleCutSewKwh: '{"op":"scaleCutSewKwh","pct":-80..100}',
  setWashTemp: '{"op":"setWashTemp","tempC":30|40|60}',
  setTumbleDry: '{"op":"setTumbleDry","value":true|false}',
  setWearsPerWash: '{"op":"setWearsPerWash","value":1-10}',
  swapUpperMaterial: '{"op":"swapUpperMaterial","from":MATERIAL,"to":MATERIAL,"sharePct":1-100}   same, on the shoe upper',
  swapSoleMaterial: '{"op":"swapSoleMaterial","from":SOLE,"to":SOLE,"sharePct":1-100}   same, on the sole/midsole compound',
  setAdhesive: '{"op":"setAdhesive","type":ADHESIVE}',
  scaleAssemblyKwh: '{"op":"scaleAssemblyKwh","pct":-80..100}   assembly electricity per pair',
  scaleUpperWeight: '{"op":"scaleUpperWeight","pct":-40..40}',
  scaleSoleWeight: '{"op":"scaleSoleWeight","pct":-40..40}',
  swapComponent: '{"op":"swapComponent","from":COMPONENT,"to":COMPONENT,"sharePct":1-100}   move that share of the ORIGINAL kg of every part made of one material to another',
  scaleComponentKg: '{"op":"scaleComponentKg","component":COMPONENT,"pct":-60..100}   change the weight of every part made of that material',
  scaleProcessKwh: '{"op":"scaleProcessKwh","pct":-80..100}   manufacturing / filling electricity per unit',
  setScrap: '{"op":"setScrap","pct":0-60}   absolute material scrap %',
};

function systemPrompt(product: Product): string {
  const cat = categoryOf(product);
  const ops = OPS_BY_CATEGORY[cat.id].map((op) => `- ${OP_DOCS[op]}`).join("\n");
  return `You are a sustainable product designer brainstorming redesign levers for one specific product (${cat.name.toLowerCase()}, one ${cat.unit}).
You get the product data, its LCA hotspots, and the levers the tool already has. Propose NEW, product-specific ideas that target the hotspots and that a real brand could ship.

Every idea MUST be expressed as edits to the product data, using only these operations:
${ops}
Do not estimate the environmental effect: the tool runs a real LCA on the edited product.

For each idea also give the retail price change in % and how customers would perceive it, as 0–3 scores on these dimensions: price, quality, look, convenience, eco, longevity, feel ("sacrifice" = noticed and disliked, "benefit" = noticed and liked). Be honest about sacrifices.

If a good idea can't be expressed with these operations (take-back schemes, repair services, marketing), list it under "unexpressible" with why.

Reply with ONLY JSON:
{"ideas":[{"name":string,"note":string (≤ 25 words, what changes and the trade-off),"edits":[...],"pricePct":number,"sacrifice":{},"benefit":{},"rationale":string}],
 "unexpressible":[{"name":string,"why":string}]}
Propose 4–6 ideas. Do not repeat the existing levers.`;
}

export interface BrainstormResult {
  accepted: unknown[];
  rejected: { name: string; reason: string }[];
}

export async function brainstorm(product: Product, existing: { id: string; name: string }[]): Promise<BrainstormResult> {
  const r = calculateLca(product);
  const w = weightedScores(r.perWear);
  const top = [...EF_CATEGORIES].sort((a, b) => w[b.key] - w[a.key]).slice(0, 6);
  const hs = hotspots(r);
  const context = {
    product,
    hotspots: top.map((c) => {
      const h = hs.find((x) => x.category === c.key)!;
      return { category: c.name, shareOfSingleScore: Number((w[c.key] / top.reduce((a, x) => a + w[x.key], 0)).toFixed(2)), biggestStage: stagesOf(product).find((s) => s.key === h.stage)?.name ?? h.stage, stageShare: Number(h.share.toFixed(2)) };
    }),
    existingLevers: existing.map((l) => l.name),
    allowed: {
      ops: OPS_BY_CATEGORY[categoryOf(product).id],
      materials: Object.fromEntries(Object.entries(MATERIALS).map(([k, m]) => [k, m.name])),
      ...(categoryOf(product).id === "footwear"
        ? { soles: Object.fromEntries(Object.entries(SOLES).map(([k, m]) => [k, m.name])), adhesives: Object.keys(ADHESIVES) }
        : isBom(product) ? { components: Object.fromEntries(Object.entries(COMPONENTS).map(([k, m]) => [k, m.name])) }
        : { dyes: Object.keys(DYE) }),
      packaging: Object.keys(PACKAGING), countries: Object.keys(GRID), transportModes: Object.keys(TRANSPORT),
    },
  };

  const text = await askClaude({ system: systemPrompt(product), user: JSON.stringify(context, null, 2), effort: "medium" });
  const raw = extractJson(text) as { ideas?: unknown[]; unexpressible?: { name?: unknown; why?: unknown }[] };
  return validateBrainstorm(raw, product, existing);
}

export function validateBrainstorm(raw: { ideas?: unknown[]; unexpressible?: { name?: unknown; why?: unknown }[] }, product: Product, existing: { id: string }[]): BrainstormResult {
  const accepted: unknown[] = [];
  const rejected: BrainstormResult["rejected"] = [];
  const ids = new Set(existing.map((l) => l.id));
  for (const idea of (Array.isArray(raw.ideas) ? raw.ideas : []).slice(0, 10)) {
    const c = ideaToLever(idea, product);
    if (!c.ok) { rejected.push({ name: c.name, reason: c.reason }); continue; }
    if (ids.has(c.lever.id)) { rejected.push({ name: c.lever.name, reason: "duplicate of an existing lever" }); continue; }
    ids.add(c.lever.id);
    accepted.push(idea);
  }
  for (const u of (Array.isArray(raw.unexpressible) ? raw.unexpressible : []).slice(0, 10)) {
    rejected.push({ name: String(u?.name ?? "(unnamed)").slice(0, 80), reason: `can't be expressed as product edits: ${String(u?.why ?? "").slice(0, 200)}` });
  }
  return { accepted, rejected };
}
