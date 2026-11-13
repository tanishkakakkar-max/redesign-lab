// Redesign levers for bill-of-materials products (bags, furniture, packaged goods). Each lever edits
// the parts list or process data, so the LCA is recalculated for real. Noticeability scores are
// "assumed" like every other lever. Self-contained (no import from levers.ts) so levers.ts can
// register the variants without an import cycle.

import { type BomCategory, type BomLine, type BomProduct, type ComponentKey, isBom, type Lever, type Product } from "./types.js";

const r2 = (n: number) => Math.round(n * 100) / 100;
const clone = (p: BomProduct): BomProduct => structuredClone(p);
const has = (p: BomProduct, c: ComponentKey) => p.parts.some((l) => l.component === c && l.kg > 0);
const CONTENTS: ComponentKey[] = ["beverage", "personalcare", "food"];

/** Wrap a lever so it only applies to the given bill-of-materials categories. */
function bom(cats: BomCategory[], l: Omit<Lever, "applies" | "apply"> & { applies: (p: BomProduct) => boolean; apply: (p: BomProduct) => BomProduct }): Lever {
  const ok = (p: Product): p is BomProduct => isBom(p) && cats.includes(p.category);
  return { ...l, applies: (p: Product) => ok(p) && l.applies(p), apply: (p: Product) => (ok(p) ? l.apply(p) : p) };
}

/** Swap every part of one component to another. */
function swapAll(p: BomProduct, from: ComponentKey, to: ComponentKey): BomProduct {
  const q = clone(p);
  q.parts = q.parts.map((l) => (l.component === from ? { ...l, component: to } : l));
  return q;
}

/** The heaviest part that isn't the product's contents. */
function heaviest(p: BomProduct): BomLine | undefined {
  return [...p.parts].filter((l) => !CONTENTS.includes(l.component)).sort((a, b) => b.kg - a.kg)[0];
}

const ALL: BomCategory[] = ["bags", "furniture", "packaged"];

/** Recycled-content swaps: [from, to, name, price %, sacrifice, categories]. */
const SWAPS: [ComponentKey, ComponentKey, string, number, Lever["sacrifice"], BomCategory[]][] = [
  ["steel", "rsteel", "Recycled steel", 1, {}, ALL],
  ["aluminium", "raluminium", "Recycled aluminium", 2, {}, ALL],
  ["pet", "rpetpack", "Recycled PET", 2, {}, ALL],
  ["pp", "rpp", "Recycled PP", 1, { look: 0.5 }, ALL],
  ["glass", "rglass", "High-recycled-content glass", 1, { look: 0.5 }, ALL],
  ["board", "rboard", "Recycled board", 0, {}, ALL],
  ["poly", "rpet", "Recycled polyester fabric", 3, {}, ["bags", "furniture"]],
  ["nylon", "rnylon", "Recycled nylon fabric", 4, {}, ["bags", "furniture"]],
  ["leather", "pu", "Leather → synthetic leather", -10, { quality: 1, feel: 1, longevity: 0.5 }, ["bags", "furniture"]],
  ["pufoam", "latex", "PU foam → natural latex", 6, { feel: 0.5 }, ["furniture"]],
];

/** Cut the heaviest non-contents part by `pct`%. */
export function lightweight(pct: number): Lever {
  const dflt = pct === 15;
  return bom(ALL, {
    id: dflt ? "bom-lightweight" : `bom-lightweight@${pct}`,
    name: `Lightweight the main part (−${pct}%)`,
    note: "Thinner gauge or less material in the heaviest part. Can feel less sturdy.",
    pricePct: r2(-pct / 10), sacrifice: { quality: r2(Math.min(3, pct / 30)) }, benefit: {},
    applies: (p) => !!heaviest(p),
    apply: (p) => {
      const q = clone(p);
      const h = heaviest(p)!;
      const i = q.parts.findIndex((l) => l.part === h.part && l.component === h.component);
      q.parts[i] = { ...q.parts[i], kg: q.parts[i].kg * (1 - pct / 100) };
      return q;
    },
  });
}

/** Cut manufacturing electricity by `pct`%. */
export function efficientProcess(pct: number): Lever {
  const dflt = pct === 25;
  return bom(ALL, {
    id: dflt ? "bom-efficient-process" : `bom-efficient-process@${pct}`,
    name: `Factory efficiency: −${pct}% process energy`,
    note: "Invisible to customers. Supplier capex, partly passed through.",
    pricePct: r2(pct / 25), sacrifice: {}, benefit: {},
    applies: (p) => p.processKwh > 0,
    apply: (p) => ({ ...clone(p), processKwh: p.processKwh * (1 - pct / 100) }),
  });
}

/** Sturdier, repairable build: +`extraPct`% uses, +`extraPct/5`% material. */
export function longerLife(extraPct: number): Lever {
  const dflt = extraPct === 50;
  return bom(["bags", "furniture"], {
    id: dflt ? "bom-longer-life" : `bom-longer-life@${extraPct}`,
    name: dflt ? "Repairable, longer-lasting build" : `Longer-lasting build (+${extraPct}% uses)`,
    note: `Replaceable wear parts and stronger joints: +${extraPct}% uses, ${r2(extraPct / 5)}% more material.`,
    pricePct: r2(extraPct * 0.25), sacrifice: {}, benefit: { longevity: r2(Math.min(3, extraPct / 25)) },
    applies: () => true,
    apply: (p) => {
      const q = clone(p);
      q.expectedWears = Math.round(p.expectedWears * (1 + extraPct / 100));
      q.parts = q.parts.map((l) => ({ ...l, kg: l.kg * (1 + extraPct / 500) }));
      return q;
    },
  });
}

export const BOM_LEVERS: Lever[] = [
  ...SWAPS.map(([from, to, name, price, sacrifice, cats]) => bom(cats, {
    id: `bom-${from}-to-${to}`, name, note: "Same part, different material source.",
    pricePct: price, sacrifice, benefit: {},
    applies: (p) => has(p, from), apply: (p) => swapAll(p, from, to),
  })),
  lightweight(15),
  efficientProcess(25),
  longerLife(50),
  bom(["bags", "furniture"], {
    id: "bom-recycled-carton", name: "Recycled carton and pulp corners",
    note: "Same protection, no foam.", pricePct: 0, sacrifice: {}, benefit: {},
    applies: (p) => p.packaging === "carton", apply: (p) => ({ ...clone(p), packaging: "rcarton" }),
  }),
  bom(["packaged"], {
    id: "bom-no-multipack-film", name: "Drop the multipack film",
    note: "Sold loose or in a cardboard sleeve. Slightly less convenient to carry.",
    pricePct: 0, sacrifice: { convenience: 0.5 }, benefit: {},
    applies: (p) => p.packaging === "shrink", apply: (p) => ({ ...clone(p), packaging: "none" }),
  }),
  bom(["packaged"], {
    id: "bom-refill-pouch", name: "Refill pouch instead of a rigid container",
    note: "Container plastic −70%. Customers refill a bottle they already own.",
    pricePct: -5, sacrifice: { convenience: 1, look: 0.5 }, benefit: { eco: 0.5 },
    // Refills suit personal care (shampoo, soap), not drinks bought on the go.
    applies: (p) => p.parts.some((l) => l.component === "personalcare") && p.parts.some((l) => ["pet", "rpetpack", "hdpe", "pp", "rpp", "glass", "rglass"].includes(l.component)),
    apply: (p) => {
      const q = clone(p);
      q.parts = q.parts.map((l) => (["pet", "rpetpack", "hdpe", "pp", "rpp", "glass", "rglass"].includes(l.component)
        ? { ...l, component: ["glass", "rglass"].includes(l.component) ? "pp" as ComponentKey : l.component, kg: l.kg * 0.3 } : l));
      return q;
    },
  }),
];

export const BOM_CONFLICTS: [string, string][] = [];

export const BOM_VARIANTS = [
  { baseId: "bom-lightweight", param: "cut in the heaviest part's weight", unit: "%", min: 5, max: 40, default: 15, build: lightweight },
  { baseId: "bom-efficient-process", param: "cut in process electricity", unit: "%", min: 10, max: 50, default: 25, build: efficientProcess },
  { baseId: "bom-longer-life", param: "extra uses", unit: "%", min: 20, max: 200, default: 50, build: longerLife },
];
