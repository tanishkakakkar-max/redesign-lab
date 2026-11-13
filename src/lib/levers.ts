// Redesign levers. Each lever edits the product data, so the LCA is recalculated for
// real rather than estimated. Noticeability scores (0–3) are "assumed" until a research
// citation is saved (roadmap step 3). Apparel levers are guarded so they only apply to
// apparel; GENERIC_LEVERS work for every category. Footwear levers: footwearLevers.ts.

import { GRID } from "../data/factors.js";
import { BOM_CONFLICTS, BOM_VARIANTS } from "./bomLevers.js";
import { FOOTWEAR_CONFLICTS, FOOTWEAR_VARIANTS } from "./footwearLevers.js";
import { type ApparelProduct, isApparel, type Lever, type MaterialKey, type Product } from "./types.js";

const clone = (p: ApparelProduct): ApparelProduct => structuredClone(p);
const has = (p: ApparelProduct, m: MaterialKey) => p.materials.some((l) => l.material === m && l.percent > 0);

/** Wrap an apparel-only lever so it never applies to (or changes) another category. */
function apparel(l: Omit<Lever, "applies" | "apply"> & { applies: (p: ApparelProduct) => boolean; apply: (p: ApparelProduct) => ApparelProduct }): Lever {
  return { ...l, applies: (p: Product) => isApparel(p) && l.applies(p), apply: (p: Product) => (isApparel(p) ? l.apply(p) : p) };
}

function swap(p: ApparelProduct, from: MaterialKey, to: MaterialKey): ApparelProduct {
  const q = clone(p);
  q.materials = q.materials.map((l) => (l.material === from ? { ...l, material: to } : l));
  return q;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

// ---- Parameterised levers. The default amount reproduces the original lever exactly. ----

/** Swap `sharePct`% of the conventional cotton to organic. */
function organicCotton(sharePct: number): Lever {
  const full = sharePct >= 100;
  return apparel({
    id: full ? "organic-cotton" : `organic-cotton@${sharePct}`,
    name: full ? "Switch to organic cotton" : `Switch ${sharePct}% of the cotton to organic`,
    note: "Same hand feel. Cuts water, pesticides and fertiliser runoff.",
    pricePct: r2(0.08 * sharePct), sacrifice: {}, benefit: {},
    applies: (p) => has(p, "cotton"),
    apply: (p) => {
      if (full) return swap(p, "cotton", "ocotton");
      const q = clone(p);
      const i = q.materials.findIndex((l) => l.material === "cotton");
      const moved = q.materials[i].percent * sharePct / 100;
      q.materials[i] = { ...q.materials[i], percent: q.materials[i].percent - moved };
      q.materials.push({ material: "ocotton", percent: moved });
      return q;
    },
  });
}

/** Replace `sharePct`% of the cotton with recycled cotton. Shorter fibres: fewer wears. */
function recycledCottonBlend(sharePct: number): Lever {
  const dflt = sharePct === 30;
  return apparel({
    id: dflt ? "recycled-cotton-blend" : `recycled-cotton-blend@${sharePct}`,
    name: `Blend in ${sharePct}% recycled cotton`,
    note: "Shorter fibres: slightly rougher and pills sooner, so fewer wears.",
    pricePct: r2(0.1 * sharePct), sacrifice: { quality: r2(Math.min(3, sharePct / 30)) }, benefit: {},
    applies: (p) => has(p, "cotton") || has(p, "ocotton"),
    apply: (p) => {
      const q = clone(p);
      const i = q.materials.findIndex((l) => l.material === "cotton" || l.material === "ocotton");
      const take = q.materials[i].percent * sharePct / 100;
      q.materials[i] = { ...q.materials[i], percent: q.materials[i].percent - take };
      q.materials.push({ material: "rcotton", percent: take });
      q.expectedWears = Math.round(q.expectedWears * (1 - 0.08 * sharePct / 30));
      return q;
    },
  });
}

/** Cut the elastane share by `cutPct`%, moving it to the main fibre. */
function reduceElastane(cutPct: number): Lever {
  const dflt = cutPct === 50;
  return apparel({
    id: dflt ? "halve-elastane" : `halve-elastane@${cutPct}`,
    name: dflt ? "Halve the elastane" : `Cut the elastane by ${cutPct}%`,
    note: "Less stretch recovery. Noticeable in fitted styles, minor in tees.",
    pricePct: r2(-cutPct / 50), sacrifice: { quality: r2(Math.min(3, cutPct / 50)) }, benefit: {},
    applies: (p) => has(p, "elast") && p.materials.length > 1,
    apply: (p) => {
      const q = clone(p);
      const i = q.materials.findIndex((l) => l.material === "elast");
      const moved = q.materials[i].percent * cutPct / 100;
      q.materials[i] = { ...q.materials[i], percent: q.materials[i].percent - moved };
      const j = q.materials.findIndex((_, idx) => idx !== i);
      q.materials[j] = { ...q.materials[j], percent: q.materials[j].percent + moved };
      return q;
    },
  });
}

/** Denser knit and reinforced seams: +`extraPct`% wears, +0.2 × extraPct % weight. */
function durability(extraPct: number): Lever {
  const dflt = extraPct === 40;
  return apparel({
    id: dflt ? "durability" : `durability@${extraPct}`,
    name: dflt ? "Durability upgrade" : `Durability upgrade (+${extraPct}% wears)`,
    note: `Denser knit and reinforced seams: +${extraPct}% wears, +${r2(0.2 * extraPct)}% weight.`,
    pricePct: r2(extraPct / 4), sacrifice: {}, benefit: { longevity: r2(Math.min(3, extraPct / 20)) },
    applies: () => true,
    apply: (p) => ({ ...clone(p), expectedWears: Math.round(p.expectedWears * (1 + extraPct / 100)), weightKg: p.weightKg * (1 + 0.002 * extraPct) }),
  });
}

export interface VariantSpec {
  baseId: string;
  param: string;
  unit: string;
  min: number;
  max: number;
  /** The amount the standard lever uses. */
  default: number;
  build: (amount: number) => Lever;
}

/** Amount of a lever id: "durability@20" -> 20, "durability" -> its default. Null if not parameterised. */
export function leverAmount(id: string): number | null {
  const [base, amt] = id.split("@");
  const v = VARIANTS.find((x) => x.baseId === base);
  if (!v) return null;
  return amt === undefined ? v.default : Number(amt);
}

/** Levers the critic may re-propose at a different amount (roadmap step 4). */
export const VARIANTS: VariantSpec[] = [
  ...FOOTWEAR_VARIANTS,
  ...BOM_VARIANTS,
  { baseId: "organic-cotton", param: "share of cotton switched to organic", unit: "%", min: 10, max: 100, default: 100, build: organicCotton },
  { baseId: "recycled-cotton-blend", param: "recycled cotton share", unit: "%", min: 5, max: 60, default: 30, build: recycledCottonBlend },
  { baseId: "halve-elastane", param: "cut in elastane share", unit: "%", min: 10, max: 100, default: 50, build: reduceElastane },
  { baseId: "durability", param: "extra wears", unit: "%", min: 10, max: 80, default: 40, build: durability },
];

/** Build a variant if the base exists and the amount is in range; otherwise null. */
export function buildVariant(baseId: string, amount: number): Lever | null {
  const v = VARIANTS.find((x) => x.baseId === baseId);
  if (!v || !Number.isFinite(amount) || amount < v.min || amount > v.max) return null;
  return v.build(Math.round(amount));
}

/** "recycled-cotton-blend@15" → "recycled-cotton-blend". */
export const baseLeverId = (id: string) => id.split("@")[0];

export const LEVERS: Lever[] = [
  organicCotton(100),
  recycledCottonBlend(30),
  apparel({
    id: "recycled-polyester", name: "Recycled polyester",
    note: "Visually identical to virgin polyester.",
    pricePct: 3, sacrifice: {}, benefit: {},
    applies: (p) => has(p, "poly"), apply: (p) => swap(p, "poly", "rpet"),
  }),
  apparel({
    id: "recycled-nylon", name: "Recycled nylon",
    note: "Performance matches virgin nylon.",
    pricePct: 5, sacrifice: {}, benefit: {},
    applies: (p) => has(p, "nylon"), apply: (p) => swap(p, "nylon", "rnylon"),
  }),
  apparel({
    id: "lyocell", name: "Viscose → lyocell",
    note: "Closed-loop solvent process; slightly smoother drape.",
    pricePct: 6, sacrifice: {}, benefit: { feel: 1 },
    applies: (p) => has(p, "visc"), apply: (p) => swap(p, "visc", "lyo"),
  }),
  reduceElastane(50),
  apparel({
    id: "low-impact-dye", name: "Low-impact dyeing",
    note: "Brights can read a touch less saturated.",
    pricePct: 2, sacrifice: { look: 0.5 }, benefit: {},
    applies: (p) => p.dye === "conv", apply: (p) => ({ ...clone(p), dye: "low" }),
  }),
  apparel({
    id: "undyed", name: "Undyed natural colourway",
    note: "Biggest dye saving, but removes the colour range.",
    pricePct: -2, sacrifice: { look: 2.5 }, benefit: {},
    applies: (p) => p.dye !== "none", apply: (p) => ({ ...clone(p), dye: "none" }),
  }),
  {
    id: "sea-freight", name: "Air freight → sea freight",
    note: "Adds 3–5 weeks lead time (a business cost, invisible to the customer).",
    pricePct: -2, sacrifice: {}, benefit: {},
    applies: (p) => p.transport.some((l) => l.mode === "air"),
    apply: (p) => ({ ...structuredClone(p), transport: p.transport.map((l) => (l.mode === "air" ? { mode: "sea" as const, km: l.km * 1.2 } : l)) }),
  },
  apparel({
    id: "paper-mailer", name: "Recycled paper mailer",
    note: "Plastic-free unboxing is a small visible plus.",
    pricePct: 0.5, sacrifice: {}, benefit: { feel: 0.5 },
    applies: (p) => p.packaging === "poly", apply: (p) => ({ ...clone(p), packaging: "paper" }),
  }),
  durability(40),
  apparel({
    id: "care-label", name: "Cold wash + line dry care label",
    note: "Use phase only drops if customers follow it; clothes also last longer.",
    pricePct: 0, sacrifice: { convenience: 1 }, benefit: { longevity: 0.5 },
    applies: (p) => p.washTempC > 30 || p.tumbleDry,
    apply: (p) => ({ ...clone(p), washTempC: 30, tumbleDry: false }),
  }),
  {
    id: "nearshore-portugal", name: "Move production to Portugal",
    note: "Cleaner grid and shorter route, much higher labour cost.",
    pricePct: 15, sacrifice: {}, benefit: {},
    applies: (p) => p.factoryCountry !== "Portugal" && (GRID[p.factoryCountry]?.kgPerKwh ?? 0) > 0.3,
    apply: (p) => ({ ...structuredClone(p), factoryCountry: "Portugal", transport: [{ mode: "truck" as const, km: 2200 }] }),
  },
];

/** Levers that apply to any product category. */
export const GENERIC_LEVERS: Lever[] = LEVERS.filter((l) => l.id === "sea-freight" || l.id === "nearshore-portugal");

/** Pairs that cannot be combined in one redesign. */
export const CONFLICTS: [string, string][] = [
  ["low-impact-dye", "undyed"],
  ...FOOTWEAR_CONFLICTS,
  ...BOM_CONFLICTS,
];

/** Two levers conflict if they are variants of the same base, or their bases are listed in CONFLICTS. */
export function conflicts(a: string, b: string): boolean {
  if (a === b) return false;
  const [x0, y0] = [baseLeverId(a), baseLeverId(b)];
  if (x0 === y0) return true;
  return CONFLICTS.some(([x, y]) => (x === x0 && y === y0) || (x === y0 && y === x0));
}
