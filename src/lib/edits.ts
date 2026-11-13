// Structured product edits (roadmap step 5, category-aware since step 7). An AI-brainstormed idea
// is only accepted if it can be expressed as a list of these edits; it then becomes an ordinary
// Lever whose effect comes from a real LCA, never from the model's estimate. Pure.

import { COMPONENTS } from "../data/components.js";
import { ADHESIVES, DYE, GRID, MATERIALS, PACKAGING, SOLES, TRANSPORT } from "../data/factors.js";
import {
  type AdhesiveKey, type ApparelProduct, type BomLine, type BomProduct, type ComponentKey, type DyeKey, type FootwearProduct,
  isBom, isFootwear, isTextile, type Lever, type MaterialKey,
  type MaterialLine, type PackKey, type PerceptionDim, type Product, type ProductCategory, type SoleKey, type SoleLine,
  type TransportMode, type WashTemp,
} from "./types.js";

export type ProductEdit =
  // ---- any category ----
  | { op: "setPackaging"; packaging: PackKey }
  /** Change expected wears by `pct`% (e.g. +25 or −10). */
  | { op: "scaleWears"; pct: number }
  | { op: "setFactoryCountry"; country: string }
  | { op: "replaceTransportMode"; from: TransportMode; to: TransportMode }
  // ---- apparel ----
  /** Move `sharePct`% of the `from` material's ORIGINAL percentage (before any edits) to `to`. */
  | { op: "swapMaterial"; from: MaterialKey; to: MaterialKey; sharePct: number }
  | { op: "setDye"; dye: DyeKey }
  /** Change garment weight by `pct`%. */
  | { op: "scaleWeight"; pct: number }
  | { op: "setCuttingWaste"; pct: number }
  /** Change cut-and-sew electricity by `pct`%. */
  | { op: "scaleCutSewKwh"; pct: number }
  | { op: "setWashTemp"; tempC: WashTemp }
  | { op: "setTumbleDry"; value: boolean }
  | { op: "setWearsPerWash"; value: number }
  // ---- footwear ----
  /** Like swapMaterial, on the upper. */
  | { op: "swapUpperMaterial"; from: MaterialKey; to: MaterialKey; sharePct: number }
  /** Like swapMaterial, on the sole compound. */
  | { op: "swapSoleMaterial"; from: SoleKey; to: SoleKey; sharePct: number }
  | { op: "setAdhesive"; type: AdhesiveKey }
  | { op: "scaleAssemblyKwh"; pct: number }
  | { op: "scaleUpperWeight"; pct: number }
  | { op: "scaleSoleWeight"; pct: number }
  // ---- bags, furniture, packaged goods (bill of materials) ----
  /** Move `sharePct`% of the ORIGINAL kg of every part made of `from` to `to`. */
  | { op: "swapComponent"; from: ComponentKey; to: ComponentKey; sharePct: number }
  /** Change the weight of every part made of `component` by `pct`%. */
  | { op: "scaleComponentKg"; component: ComponentKey; pct: number }
  | { op: "scaleProcessKwh"; pct: number }
  | { op: "setScrap"; pct: number };

export interface Idea {
  name: string;
  note: string;
  edits: ProductEdit[];
  pricePct: number;
  sacrifice: Partial<Record<PerceptionDim, number>>;
  benefit: Partial<Record<PerceptionDim, number>>;
  rationale?: string;
}

const COMMON_OPS = ["setPackaging", "scaleWears", "setFactoryCountry", "replaceTransportMode"] as const;
const BOM_OPS = [...COMMON_OPS, "swapComponent", "scaleComponentKg", "scaleProcessKwh", "setScrap"];
/** Edit operations allowed for each product category. */
export const OPS_BY_CATEGORY: Record<ProductCategory, readonly string[]> = {
  apparel: [...COMMON_OPS, "swapMaterial", "setDye", "scaleWeight", "setCuttingWaste", "scaleCutSewKwh", "setWashTemp", "setTumbleDry", "setWearsPerWash"],
  footwear: [...COMMON_OPS, "swapUpperMaterial", "swapSoleMaterial", "setAdhesive", "scaleAssemblyKwh", "scaleUpperWeight", "scaleSoleWeight"],
  "home-textiles": [],
  bags: BOM_OPS,
  furniture: BOM_OPS,
  packaged: BOM_OPS,
};
OPS_BY_CATEGORY["home-textiles"] = OPS_BY_CATEGORY.apparel;
export const EDIT_OPS = [...new Set(Object.values(OPS_BY_CATEGORY).flat())];

const DIMS: PerceptionDim[] = ["price", "quality", "look", "convenience", "eco", "longevity", "feel"];
const has = <T extends string>(obj: Record<string, unknown>, k: unknown): k is T => typeof k === "string" && k in obj;
const num = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const pctOk = (v: unknown, lo: number, hi: number, label = "pct") => (num(v, lo, hi) && v !== 0 ? null : `${label} must be ${lo}…${hi} and non-zero`);
const categoryId = (p: Product): ProductCategory => p.category ?? "apparel";

function checkSwap(x: Record<string, unknown>, lines: { material: string; percent: number }[], table: Record<string, { name: string }>, part: string): string | null {
  if (!has(table, x.from) || !has(table, x.to)) return `${part} material not in the factor database`;
  if (x.from === x.to) return "swaps a material for itself";
  if (!lines.some((m) => m.material === x.from && m.percent > 0)) return `${part} has no ${table[x.from as string].name}`;
  return num(x.sharePct, 1, 100) ? null : "sharePct must be 1–100";
}

/** Why an edit cannot be applied to this product, or null if it can. */
export function checkEdit(e: unknown, p: Product): string | null {
  const x = e as Record<string, unknown>;
  if (!x || typeof x !== "object" || !EDIT_OPS.includes(x.op as string)) return `unknown edit "${String(x?.op)}"`;
  const cat = categoryId(p);
  if (!OPS_BY_CATEGORY[cat].includes(x.op as string)) return `"${String(x.op)}" does not apply to ${cat}`;
  switch (x.op) {
    case "setPackaging": return has(PACKAGING, x.packaging) ? (x.packaging === p.packaging ? "packaging is already that" : null) : "unknown packaging";
    case "scaleWears": return pctOk(x.pct, -50, 150);
    case "setFactoryCountry": return has(GRID, x.country) ? (x.country === p.factoryCountry ? "already made there" : null) : `no grid data for "${String(x.country)}"`;
    case "replaceTransportMode":
      if (!has(TRANSPORT, x.from) || !has(TRANSPORT, x.to) || x.from === x.to) return "invalid transport modes";
      return p.transport.some((l) => l.mode === x.from) ? null : `product has no ${String(x.from)} leg`;
  }
  if (isBom(p)) {
    const parts = p.parts.map((l) => ({ material: l.component as string, percent: l.kg }));
    switch (x.op) {
      case "swapComponent": return checkSwap(x, parts, COMPONENTS, "product");
      case "scaleComponentKg":
        if (!has(COMPONENTS, x.component)) return "component not in the factor database";
        if (!p.parts.some((l) => l.component === x.component && l.kg > 0)) return `product has no ${COMPONENTS[x.component as ComponentKey].name}`;
        return pctOk(x.pct, -60, 100);
      case "scaleProcessKwh": return pctOk(x.pct, -80, 100);
      case "setScrap": return num(x.pct, 0, 60) ? null : "pct must be 0–60";
    }
  } else if (isTextile(p)) {
    switch (x.op) {
      case "swapMaterial": return checkSwap(x, p.materials, MATERIALS, "product");
      case "setDye": return has(DYE, x.dye) ? (x.dye === p.dye ? "dye is already that" : null) : "unknown dye process";
      case "scaleWeight": return pctOk(x.pct, -40, 40);
      case "setCuttingWaste": return num(x.pct, 0, 60) ? null : "pct must be 0–60";
      case "scaleCutSewKwh": return pctOk(x.pct, -80, 100);
      case "setWashTemp": return x.tempC === 30 || x.tempC === 40 || x.tempC === 60 ? null : "tempC must be 30, 40 or 60";
      case "setTumbleDry": return typeof x.value === "boolean" ? null : "value must be true or false";
      case "setWearsPerWash": return num(x.value, 1, 10) ? null : "value must be 1–10";
    }
  } else if (isFootwear(p)) {
    switch (x.op) {
      case "swapUpperMaterial": return checkSwap(x, p.upper.materials, MATERIALS, "upper");
      case "swapSoleMaterial": return checkSwap(x, p.sole.materials, SOLES, "sole");
      case "setAdhesive": return has(ADHESIVES, x.type) ? (x.type === p.adhesive.type ? "adhesive is already that" : null) : "unknown adhesive";
      case "scaleAssemblyKwh": return pctOk(x.pct, -80, 100);
      case "scaleUpperWeight": return pctOk(x.pct, -40, 40);
      case "scaleSoleWeight": return pctOk(x.pct, -40, 40);
    }
  }
  return "unknown edit";
}

/** Move a share of a material's ORIGINAL percentage to another, in place on `lines`. */
function moveShare<L extends { material: string; percent: number }>(lines: L[], original: L[], from: string, to: string, sharePct: number): L[] {
  const orig = original.filter((l) => l.material === from).reduce((a, l) => a + l.percent, 0);
  const i = lines.findIndex((m) => m.material === from);
  if (i < 0) return lines;
  const out = [...lines];
  const moved = Math.min(out[i].percent, orig * sharePct / 100);
  out[i] = { ...out[i], percent: out[i].percent - moved };
  const j = out.findIndex((m) => m.material === to);
  if (j >= 0) out[j] = { ...out[j], percent: out[j].percent + moved };
  else out.push({ material: to, percent: moved } as L);
  return out.filter((m) => m.percent > 1e-9);
}

/** Apply edits to a COPY of the product. Assumes checkEdit passed. */
export function applyEdits(p: Product, edits: ProductEdit[]): Product {
  const q: Product = structuredClone(p);
  for (const e of edits) {
    switch (e.op) {
      case "setPackaging": q.packaging = e.packaging; continue;
      case "scaleWears": q.expectedWears = Math.max(1, Math.round(q.expectedWears * (1 + e.pct / 100))); continue;
      case "setFactoryCountry": q.factoryCountry = e.country; continue;
      case "replaceTransportMode": q.transport = q.transport.map((l) => (l.mode === e.from ? { ...l, mode: e.to } : l)); continue;
    }
    if (isBom(q)) applyBom(q, p as BomProduct, e);
    else if (isFootwear(q)) applyFootwear(q, p as FootwearProduct, e);
    else applyApparel(q, p as ApparelProduct, e);
  }
  return q;
}

function applyApparel(q: ApparelProduct, p: ApparelProduct, e: ProductEdit): void {
  switch (e.op) {
    case "swapMaterial": q.materials = moveShare<MaterialLine>(q.materials, p.materials, e.from, e.to, e.sharePct); break;
    case "setDye": q.dye = e.dye; break;
    case "scaleWeight": q.weightKg = q.weightKg * (1 + e.pct / 100); break;
    case "setCuttingWaste": q.cuttingWaste = e.pct / 100; break;
    case "scaleCutSewKwh": q.cutSewKwh = q.cutSewKwh * (1 + e.pct / 100); break;
    case "setWashTemp": q.washTempC = e.tempC; break;
    case "setTumbleDry": q.tumbleDry = e.value; break;
    case "setWearsPerWash": q.wearsPerWash = Math.round(e.value); break;
  }
}

function applyFootwear(q: FootwearProduct, p: FootwearProduct, e: ProductEdit): void {
  switch (e.op) {
    case "swapUpperMaterial": q.upper.materials = moveShare<MaterialLine>(q.upper.materials, p.upper.materials, e.from, e.to, e.sharePct); break;
    case "swapSoleMaterial": q.sole.materials = moveShare<SoleLine>(q.sole.materials, p.sole.materials, e.from, e.to, e.sharePct); break;
    case "setAdhesive": q.adhesive = { ...q.adhesive, type: e.type }; break;
    case "scaleAssemblyKwh": q.assemblyKwh = q.assemblyKwh * (1 + e.pct / 100); break;
    case "scaleUpperWeight": q.upper.weightKg = q.upper.weightKg * (1 + e.pct / 100); break;
    case "scaleSoleWeight": q.sole.weightKg = q.sole.weightKg * (1 + e.pct / 100); break;
  }
}

function applyBom(q: BomProduct, p: BomProduct, e: ProductEdit): void {
  switch (e.op) {
    case "swapComponent": {
      // Split every part made of `from`: sharePct of its ORIGINAL kg becomes `to`.
      const out: BomLine[] = [];
      for (const l of q.parts) {
        if (l.component !== e.from) { out.push(l); continue; }
        const orig = p.parts.find((x) => x.part === l.part && x.component === e.from)?.kg ?? l.kg;
        const moved = Math.min(l.kg, orig * e.sharePct / 100);
        if (l.kg - moved > 1e-9) out.push({ ...l, kg: l.kg - moved });
        out.push({ part: l.part, component: e.to, kg: moved });
      }
      q.parts = out;
      break;
    }
    case "scaleComponentKg": q.parts = q.parts.map((l) => (l.component === e.component ? { ...l, kg: l.kg * (1 + e.pct / 100) } : l)); break;
    case "scaleProcessKwh": q.processKwh = q.processKwh * (1 + e.pct / 100); break;
    case "setScrap": q.scrap = e.pct / 100; break;
  }
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "idea";

function scores(v: unknown): Partial<Record<PerceptionDim, number>> | string {
  if (v == null) return {};
  if (typeof v !== "object") return "scores must be an object";
  const out: Partial<Record<PerceptionDim, number>> = {};
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    if (!DIMS.includes(k as PerceptionDim)) return `unknown dimension "${k}"`;
    if (!num(n, 0, 3)) return `score for ${k} must be 0–3`;
    if (n) out[k as PerceptionDim] = n as number;
  }
  return out;
}

export type IdeaCheck = { ok: true; lever: Lever } | { ok: false; name: string; reason: string };

/** Validate an untrusted idea against the product and turn it into a Lever. */
export function ideaToLever(raw: unknown, p: Product): IdeaCheck {
  const r = raw as Partial<Idea> & Record<string, unknown>;
  const name = typeof r?.name === "string" && r.name.trim() ? r.name.trim().slice(0, 80) : "";
  if (!name) return { ok: false, name: "(unnamed)", reason: "missing name" };
  if (!Array.isArray(r.edits) || r.edits.length === 0) return { ok: false, name, reason: "no product edits: the idea can't be expressed as a change to the product data" };
  if (r.edits.length > 6) return { ok: false, name, reason: "too many edits for one lever" };
  for (const e of r.edits) {
    const why = checkEdit(e, p);
    if (why) return { ok: false, name, reason: why };
  }
  if (!num(r.pricePct, -30, 50)) return { ok: false, name, reason: "pricePct must be −30…50" };
  const sacrifice = scores(r.sacrifice), benefit = scores(r.benefit);
  if (typeof sacrifice === "string") return { ok: false, name, reason: `sacrifice: ${sacrifice}` };
  if (typeof benefit === "string") return { ok: false, name, reason: `benefit: ${benefit}` };
  const edits = r.edits as ProductEdit[];
  if (JSON.stringify(applyEdits(p, edits)) === JSON.stringify(p)) return { ok: false, name, reason: "the edits do not change the product" };

  return {
    ok: true,
    lever: {
      id: `ai:${slug(name)}`,
      name,
      note: typeof r.note === "string" ? r.note.slice(0, 200) : "",
      pricePct: Math.round((r.pricePct as number) * 10) / 10,
      sacrifice, benefit,
      // Only meaningful while every edit still applies to the product it is evaluated on.
      applies: (q) => edits.every((e) => checkEdit(e, q) === null),
      apply: (q) => applyEdits(q, edits),
      source: "AI brainstorm (scores proposed by Claude, unverified)",
      edits,
    },
  };
}

/** Plain description of an edit, for the UI. */
export function describeEdit(e: ProductEdit): string {
  switch (e.op) {
    case "swapMaterial": return `${e.sharePct}% of ${MATERIALS[e.from].name} → ${MATERIALS[e.to].name}`;
    case "setDye": return `dye: ${DYE[e.dye].name}`;
    case "setPackaging": return `packaging: ${PACKAGING[e.packaging].name}`;
    case "scaleWears": return `wears ${e.pct > 0 ? "+" : ""}${e.pct}%`;
    case "scaleWeight": return `weight ${e.pct > 0 ? "+" : ""}${e.pct}%`;
    case "setFactoryCountry": return `make in ${e.country}`;
    case "replaceTransportMode": return `${e.from} → ${e.to} freight`;
    case "setCuttingWaste": return `cutting waste ${e.pct}%`;
    case "scaleCutSewKwh": return `cut-and-sew energy ${e.pct > 0 ? "+" : ""}${e.pct}%`;
    case "setWashTemp": return `wash at ${e.tempC} °C`;
    case "setTumbleDry": return e.value ? "tumble dry" : "line dry";
    case "setWearsPerWash": return `${e.value} wears per wash`;
    case "swapUpperMaterial": return `upper: ${e.sharePct}% of ${MATERIALS[e.from].name} → ${MATERIALS[e.to].name}`;
    case "swapSoleMaterial": return `sole: ${e.sharePct}% of ${SOLES[e.from].name} → ${SOLES[e.to].name}`;
    case "setAdhesive": return `adhesive: ${ADHESIVES[e.type].name}`;
    case "scaleAssemblyKwh": return `assembly energy ${e.pct > 0 ? "+" : ""}${e.pct}%`;
    case "scaleUpperWeight": return `upper weight ${e.pct > 0 ? "+" : ""}${e.pct}%`;
    case "scaleSoleWeight": return `sole weight ${e.pct > 0 ? "+" : ""}${e.pct}%`;
    case "swapComponent": return `${e.sharePct}% of ${COMPONENTS[e.from].name} → ${COMPONENTS[e.to].name}`;
    case "scaleComponentKg": return `${COMPONENTS[e.component].name} weight ${e.pct > 0 ? "+" : ""}${e.pct}%`;
    case "scaleProcessKwh": return `process energy ${e.pct > 0 ? "+" : ""}${e.pct}%`;
    case "setScrap": return `scrap ${e.pct}%`;
  }
}
