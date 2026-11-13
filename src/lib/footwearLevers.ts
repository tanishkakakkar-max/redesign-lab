// Footwear redesign levers (roadmap step 7). Each lever edits the product data, so the LCA is
// recalculated for real. Noticeability scores are placeholders ("assumed") like apparel's.
// Self-contained (no import from levers.ts) so levers.ts can register the variants.

import { isFootwear, type FootwearProduct, type Lever, type MaterialKey, type Product, type SoleKey } from "./types.js";

const r2 = (n: number) => Math.round(n * 100) / 100;
const clone = (p: FootwearProduct): FootwearProduct => structuredClone(p);
const upperHas = (p: FootwearProduct, m: MaterialKey) => p.upper.materials.some((l) => l.material === m && l.percent > 0);
const soleHas = (p: FootwearProduct, m: SoleKey) => p.sole.materials.some((l) => l.material === m && l.percent > 0);

/** Wrap a footwear-only lever so it never applies to (or changes) another category. */
function footwear(l: Omit<Lever, "applies" | "apply"> & { applies: (p: FootwearProduct) => boolean; apply: (p: FootwearProduct) => FootwearProduct }): Lever {
  return { ...l, applies: (p: Product) => isFootwear(p) && l.applies(p), apply: (p: Product) => (isFootwear(p) ? l.apply(p) : p) };
}

function moveSole(p: FootwearProduct, from: SoleKey, to: SoleKey, share: number): FootwearProduct {
  const q = clone(p);
  const i = q.sole.materials.findIndex((l) => l.material === from);
  const moved = q.sole.materials[i].percent * share;
  q.sole.materials[i] = { ...q.sole.materials[i], percent: q.sole.materials[i].percent - moved };
  const j = q.sole.materials.findIndex((l) => l.material === to);
  if (j >= 0) q.sole.materials[j] = { ...q.sole.materials[j], percent: q.sole.materials[j].percent + moved };
  else q.sole.materials.push({ material: to, percent: moved });
  q.sole.materials = q.sole.materials.filter((l) => l.percent > 1e-9);
  return q;
}

/** Replace `sharePct`% of the synthetic rubber outsole with recycled rubber. */
export function recycledRubber(sharePct: number): Lever {
  const dflt = sharePct === 30;
  return footwear({
    id: dflt ? "fw-recycled-rubber" : `fw-recycled-rubber@${sharePct}`,
    name: `${sharePct}% recycled rubber outsole`,
    note: "Ground rubber in the outsole compound. High shares can cut grip and wear life.",
    pricePct: r2(sharePct / 30), sacrifice: { quality: r2(Math.min(3, sharePct / 60)) }, benefit: {},
    applies: (p) => soleHas(p, "srubber"),
    apply: (p) => {
      const q = moveSole(p, "srubber", "rrubber", sharePct / 100);
      // Recycled compounds wear faster: up to −15% wears at 100%.
      q.expectedWears = Math.round(q.expectedWears * (1 - 0.15 * sharePct / 100));
      return q;
    },
  });
}

/** Cut assembly electricity by `cutPct`% (efficient moulding presses, heat recovery, LED). */
export function efficientAssembly(cutPct: number): Lever {
  const dflt = cutPct === 25;
  return footwear({
    id: dflt ? "fw-efficient-assembly" : `fw-efficient-assembly@${cutPct}`,
    name: `Factory efficiency: −${cutPct}% assembly energy`,
    note: "Invisible to customers. Capex for the supplier, partly passed through.",
    pricePct: r2(cutPct / 25), sacrifice: {}, benefit: {},
    applies: (p) => p.assemblyKwh > 0,
    apply: (p) => ({ ...clone(p), assemblyKwh: p.assemblyKwh * (1 - cutPct / 100) }),
  });
}

/** Resoleable construction: +`extraPct`% wears, heavier sole. */
export function resoleable(extraPct: number): Lever {
  const dflt = extraPct === 50;
  return footwear({
    id: dflt ? "fw-resoleable" : `fw-resoleable@${extraPct}`,
    name: dflt ? "Resoleable, longer-lasting build" : `Longer-lasting build (+${extraPct}% wears)`,
    note: `Stitched or cupsole construction: +${extraPct}% wears, sole ${r2(extraPct / 5)}% heavier, a bit bulkier.`,
    pricePct: r2(extraPct * 0.3), sacrifice: { look: r2(Math.min(3, extraPct / 100)) }, benefit: { longevity: r2(Math.min(3, extraPct / 25)) },
    applies: () => true,
    apply: (p) => {
      const q = clone(p);
      q.expectedWears = Math.round(p.expectedWears * (1 + extraPct / 100));
      q.sole.weightKg = p.sole.weightKg * (1 + extraPct / 500);
      return q;
    },
  });
}

export const FOOTWEAR_LEVERS: Lever[] = [
  recycledRubber(30),
  footwear({
    id: "fw-bio-eva", name: "Bio-based EVA midsole",
    note: "Sugarcane-based EVA. Same cushioning; land and water use rise.",
    pricePct: 3, sacrifice: {}, benefit: {},
    applies: (p) => soleHas(p, "eva"), apply: (p) => moveSole(p, "eva", "beva", 1),
  }),
  footwear({
    id: "fw-rpet-upper", name: "Recycled polyester upper",
    note: "Visually identical to virgin polyester mesh.",
    pricePct: 2, sacrifice: {}, benefit: {},
    applies: (p) => upperHas(p, "poly"),
    apply: (p) => { const q = clone(p); q.upper.materials = q.upper.materials.map((l) => (l.material === "poly" ? { ...l, material: "rpet" } : l)); return q; },
  }),
  footwear({
    id: "fw-water-adhesive", name: "Water-based adhesives",
    note: "Cuts solvent emissions in the factory. Needs process changes; bond strength is comparable.",
    pricePct: 1, sacrifice: {}, benefit: {},
    applies: (p) => p.adhesive.type === "solvent" && p.adhesive.kg > 0,
    apply: (p) => ({ ...clone(p), adhesive: { ...p.adhesive, type: "water" } }),
  }),
  efficientAssembly(25),
  resoleable(50),
  footwear({
    id: "fw-recycled-box", name: "Recycled-board shoebox",
    note: "Looks the same on the shelf.",
    pricePct: 0, sacrifice: {}, benefit: {},
    applies: (p) => p.packaging === "box", apply: (p) => ({ ...clone(p), packaging: "rbox" }),
  }),
  footwear({
    id: "fw-no-box", name: "Ship in a mailer, no shoebox",
    note: "Less material, but loses the unboxing and a storage box.",
    pricePct: -1, sacrifice: { look: 1, convenience: 0.5 }, benefit: {},
    applies: (p) => p.packaging === "box" || p.packaging === "rbox", apply: (p) => ({ ...clone(p), packaging: "paper" }),
  }),
  footwear({
    id: "fw-leather-to-pu", name: "Leather → synthetic leather upper",
    note: "Lower footprint per kg, but feels and ages differently and wears out sooner.",
    pricePct: -8, sacrifice: { quality: 1, feel: 1, longevity: 0.5 }, benefit: {},
    applies: (p) => upperHas(p, "leather"),
    apply: (p) => {
      const q = clone(p);
      q.upper.materials = q.upper.materials.map((l) => (l.material === "leather" ? { ...l, material: "pu" } : l));
      q.expectedWears = Math.round(p.expectedWears * 0.85);
      return q;
    },
  }),
];

export const FOOTWEAR_CONFLICTS: [string, string][] = [["fw-recycled-box", "fw-no-box"]];

export const FOOTWEAR_VARIANTS = [
  { baseId: "fw-recycled-rubber", param: "recycled share of the rubber outsole", unit: "%", min: 10, max: 100, default: 30, build: recycledRubber },
  { baseId: "fw-efficient-assembly", param: "cut in assembly electricity", unit: "%", min: 10, max: 50, default: 25, build: efficientAssembly },
  { baseId: "fw-resoleable", param: "extra wears", unit: "%", min: 20, max: 150, default: 50, build: resoleable },
];
