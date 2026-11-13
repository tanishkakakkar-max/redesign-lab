// Redesign levers. Each lever edits the product data, so the LCA is recalculated for
// real rather than estimated. Noticeability scores (0–3) are placeholders until the
// JND research corpus is wired in (docs/ROADMAP.md, step 3).

import { GRID } from "../data/factors";
import type { Lever, MaterialKey, Product } from "./types";

const clone = (p: Product): Product => structuredClone(p);
const has = (p: Product, m: MaterialKey) => p.materials.some((l) => l.material === m && l.percent > 0);

function swap(p: Product, from: MaterialKey, to: MaterialKey): Product {
  const q = clone(p);
  q.materials = q.materials.map((l) => (l.material === from ? { ...l, material: to } : l));
  return q;
}

export const LEVERS: Lever[] = [
  {
    id: "organic-cotton", name: "Switch to organic cotton",
    note: "Same hand feel. Cuts water, pesticides and fertiliser runoff.",
    pricePct: 8, sacrifice: {}, benefit: {},
    applies: (p) => has(p, "cotton"),
    apply: (p) => swap(p, "cotton", "ocotton"),
  },
  {
    id: "recycled-cotton-blend", name: "Blend in 30% recycled cotton",
    note: "Shorter fibres: slightly rougher and pills sooner, so fewer wears.",
    pricePct: 3, sacrifice: { quality: 1 }, benefit: {},
    applies: (p) => has(p, "cotton") || has(p, "ocotton"),
    apply: (p) => {
      const q = clone(p);
      const i = q.materials.findIndex((l) => l.material === "cotton" || l.material === "ocotton");
      const take = q.materials[i].percent * 0.3;
      q.materials[i] = { ...q.materials[i], percent: q.materials[i].percent - take };
      q.materials.push({ material: "rcotton", percent: take });
      q.expectedWears = Math.round(q.expectedWears * 0.92);
      return q;
    },
  },
  {
    id: "recycled-polyester", name: "Recycled polyester",
    note: "Visually identical to virgin polyester.",
    pricePct: 3, sacrifice: {}, benefit: {},
    applies: (p) => has(p, "poly"), apply: (p) => swap(p, "poly", "rpet"),
  },
  {
    id: "recycled-nylon", name: "Recycled nylon",
    note: "Performance matches virgin nylon.",
    pricePct: 5, sacrifice: {}, benefit: {},
    applies: (p) => has(p, "nylon"), apply: (p) => swap(p, "nylon", "rnylon"),
  },
  {
    id: "lyocell", name: "Viscose → lyocell",
    note: "Closed-loop solvent process; slightly smoother drape.",
    pricePct: 6, sacrifice: {}, benefit: { feel: 1 },
    applies: (p) => has(p, "visc"), apply: (p) => swap(p, "visc", "lyo"),
  },
  {
    id: "halve-elastane", name: "Halve the elastane",
    note: "Less stretch recovery. Noticeable in fitted styles, minor in tees.",
    pricePct: -1, sacrifice: { quality: 1 }, benefit: {},
    applies: (p) => has(p, "elast") && p.materials.length > 1,
    apply: (p) => {
      const q = clone(p);
      const i = q.materials.findIndex((l) => l.material === "elast");
      const half = q.materials[i].percent / 2;
      q.materials[i] = { ...q.materials[i], percent: half };
      const j = q.materials.findIndex((_, idx) => idx !== i);
      q.materials[j] = { ...q.materials[j], percent: q.materials[j].percent + half };
      return q;
    },
  },
  {
    id: "low-impact-dye", name: "Low-impact dyeing",
    note: "Brights can read a touch less saturated.",
    pricePct: 2, sacrifice: { look: 0.5 }, benefit: {},
    applies: (p) => p.dye === "conv", apply: (p) => ({ ...clone(p), dye: "low" }),
  },
  {
    id: "undyed", name: "Undyed natural colourway",
    note: "Biggest dye saving, but removes the colour range.",
    pricePct: -2, sacrifice: { look: 2.5 }, benefit: {},
    applies: (p) => p.dye !== "none", apply: (p) => ({ ...clone(p), dye: "none" }),
  },
  {
    id: "sea-freight", name: "Air freight → sea freight",
    note: "Adds 3–5 weeks lead time (a business cost, invisible to the customer).",
    pricePct: -2, sacrifice: {}, benefit: {},
    applies: (p) => p.transport.some((l) => l.mode === "air"),
    apply: (p) => ({ ...clone(p), transport: p.transport.map((l) => (l.mode === "air" ? { mode: "sea", km: l.km * 1.2 } : l)) }),
  },
  {
    id: "paper-mailer", name: "Recycled paper mailer",
    note: "Plastic-free unboxing is a small visible plus.",
    pricePct: 0.5, sacrifice: {}, benefit: { feel: 0.5 },
    applies: (p) => p.packaging === "poly", apply: (p) => ({ ...clone(p), packaging: "paper" }),
  },
  {
    id: "durability", name: "Durability upgrade",
    note: "Denser knit and reinforced seams: +40% wears, +8% weight.",
    pricePct: 10, sacrifice: {}, benefit: { longevity: 2 },
    applies: () => true,
    apply: (p) => ({ ...clone(p), expectedWears: Math.round(p.expectedWears * 1.4), weightKg: p.weightKg * 1.08 }),
  },
  {
    id: "care-label", name: "Cold wash + line dry care label",
    note: "Use phase only drops if customers follow it; clothes also last longer.",
    pricePct: 0, sacrifice: { convenience: 1 }, benefit: { longevity: 0.5 },
    applies: (p) => p.washTempC > 30 || p.tumbleDry,
    apply: (p) => ({ ...clone(p), washTempC: 30, tumbleDry: false }),
  },
  {
    id: "nearshore-portugal", name: "Move cut-and-sew to Portugal",
    note: "Cleaner grid and shorter route, much higher labour cost.",
    pricePct: 15, sacrifice: {}, benefit: {},
    applies: (p) => p.factoryCountry !== "Portugal" && (GRID[p.factoryCountry]?.kgPerKwh ?? 0) > 0.3,
    apply: (p) => ({ ...clone(p), factoryCountry: "Portugal", transport: [{ mode: "truck", km: 2200 }] }),
  },
];

/** Pairs that cannot be combined in one redesign. */
export const CONFLICTS: [string, string][] = [
  ["low-impact-dye", "undyed"],
];

export function conflicts(a: string, b: string): boolean {
  return CONFLICTS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}
