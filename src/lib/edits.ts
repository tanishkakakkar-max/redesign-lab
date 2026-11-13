// Structured product edits (roadmap step 5). An AI-brainstormed idea is only accepted if it can be
// expressed as a list of these edits; it then becomes an ordinary Lever whose effect comes from a
// real LCA, never from the model's estimate. Pure: no fetch, no React.

import { DYE, GRID, MATERIALS, PACKAGING, TRANSPORT } from "../data/factors";
import type { DyeKey, Lever, MaterialKey, PackKey, PerceptionDim, Product, TransportMode, WashTemp } from "./types";

export type ProductEdit =
  /** Move `sharePct`% of the `from` material's ORIGINAL percentage (before any edits) to `to`. */
  | { op: "swapMaterial"; from: MaterialKey; to: MaterialKey; sharePct: number }
  | { op: "setDye"; dye: DyeKey }
  | { op: "setPackaging"; packaging: PackKey }
  /** Change expected wears by `pct`% (e.g. +25 or −10). */
  | { op: "scaleWears"; pct: number }
  /** Change garment weight by `pct`%. */
  | { op: "scaleWeight"; pct: number }
  | { op: "setFactoryCountry"; country: string }
  | { op: "replaceTransportMode"; from: TransportMode; to: TransportMode }
  | { op: "setCuttingWaste"; pct: number }
  /** Change cut-and-sew electricity by `pct`%. */
  | { op: "scaleCutSewKwh"; pct: number }
  | { op: "setWashTemp"; tempC: WashTemp }
  | { op: "setTumbleDry"; value: boolean }
  | { op: "setWearsPerWash"; value: number };

export interface Idea {
  name: string;
  note: string;
  edits: ProductEdit[];
  pricePct: number;
  sacrifice: Partial<Record<PerceptionDim, number>>;
  benefit: Partial<Record<PerceptionDim, number>>;
  rationale?: string;
}

export const EDIT_OPS = [
  "swapMaterial", "setDye", "setPackaging", "scaleWears", "scaleWeight", "setFactoryCountry",
  "replaceTransportMode", "setCuttingWaste", "scaleCutSewKwh", "setWashTemp", "setTumbleDry", "setWearsPerWash",
] as const;

const DIMS: PerceptionDim[] = ["price", "quality", "look", "convenience", "eco", "longevity", "feel"];
const has = <T extends string>(obj: Record<string, unknown>, k: unknown): k is T => typeof k === "string" && k in obj;
const num = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

/** Why an edit cannot be applied to this product, or null if it can. */
export function checkEdit(e: unknown, p: Product): string | null {
  const x = e as Record<string, unknown>;
  if (!x || typeof x !== "object" || !EDIT_OPS.includes(x.op as (typeof EDIT_OPS)[number])) return `unknown edit "${String(x?.op)}"`;
  switch (x.op) {
    case "swapMaterial":
      if (!has<MaterialKey>(MATERIALS, x.from) || !has<MaterialKey>(MATERIALS, x.to)) return "material not in the factor database";
      if (x.from === x.to) return "swaps a material for itself";
      if (!p.materials.some((m) => m.material === x.from && m.percent > 0)) return `product has no ${MATERIALS[x.from].name}`;
      return num(x.sharePct, 1, 100) ? null : "sharePct must be 1–100";
    case "setDye": return has(DYE, x.dye) ? (x.dye === p.dye ? "dye is already that" : null) : "unknown dye process";
    case "setPackaging": return has(PACKAGING, x.packaging) ? (x.packaging === p.packaging ? "packaging is already that" : null) : "unknown packaging";
    case "scaleWears": return num(x.pct, -50, 150) && x.pct !== 0 ? null : "pct must be −50…150 and non-zero";
    case "scaleWeight": return num(x.pct, -40, 40) && x.pct !== 0 ? null : "pct must be −40…40 and non-zero";
    case "setFactoryCountry": return has(GRID, x.country) ? (x.country === p.factoryCountry ? "already made there" : null) : `no grid data for "${String(x.country)}"`;
    case "replaceTransportMode":
      if (!has(TRANSPORT, x.from) || !has(TRANSPORT, x.to) || x.from === x.to) return "invalid transport modes";
      return p.transport.some((l) => l.mode === x.from) ? null : `product has no ${String(x.from)} leg`;
    case "setCuttingWaste": return num(x.pct, 0, 60) ? null : "pct must be 0–60";
    case "scaleCutSewKwh": return num(x.pct, -80, 100) && x.pct !== 0 ? null : "pct must be −80…100 and non-zero";
    case "setWashTemp": return x.tempC === 30 || x.tempC === 40 || x.tempC === 60 ? null : "tempC must be 30, 40 or 60";
    case "setTumbleDry": return typeof x.value === "boolean" ? null : "value must be true or false";
    case "setWearsPerWash": return num(x.value, 1, 10) ? null : "value must be 1–10";
  }
  return "unknown edit";
}

/** Apply edits to a COPY of the product. Assumes checkEdit passed. */
export function applyEdits(p: Product, edits: ProductEdit[]): Product {
  const q: Product = structuredClone(p);
  // Shares in swapMaterial refer to the original blend, so "70% → organic, 30% → recycled" moves all of it.
  const original = (m: MaterialKey) => p.materials.filter((l) => l.material === m).reduce((a, l) => a + l.percent, 0);
  for (const e of edits) {
    switch (e.op) {
      case "swapMaterial": {
        const i = q.materials.findIndex((m) => m.material === e.from);
        if (i < 0) break;
        const moved = Math.min(q.materials[i].percent, original(e.from) * e.sharePct / 100);
        q.materials[i] = { ...q.materials[i], percent: q.materials[i].percent - moved };
        const j = q.materials.findIndex((m) => m.material === e.to);
        if (j >= 0) q.materials[j] = { ...q.materials[j], percent: q.materials[j].percent + moved };
        else q.materials.push({ material: e.to, percent: moved });
        q.materials = q.materials.filter((m) => m.percent > 1e-9);
        break;
      }
      case "setDye": q.dye = e.dye; break;
      case "setPackaging": q.packaging = e.packaging; break;
      case "scaleWears": q.expectedWears = Math.max(1, Math.round(q.expectedWears * (1 + e.pct / 100))); break;
      case "scaleWeight": q.weightKg = q.weightKg * (1 + e.pct / 100); break;
      case "setFactoryCountry": q.factoryCountry = e.country; break;
      case "replaceTransportMode": q.transport = q.transport.map((l) => (l.mode === e.from ? { ...l, mode: e.to } : l)); break;
      case "setCuttingWaste": q.cuttingWaste = e.pct / 100; break;
      case "scaleCutSewKwh": q.cutSewKwh = q.cutSewKwh * (1 + e.pct / 100); break;
      case "setWashTemp": q.washTempC = e.tempC; break;
      case "setTumbleDry": q.tumbleDry = e.value; break;
      case "setWearsPerWash": q.wearsPerWash = Math.round(e.value); break;
    }
  }
  return q;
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
  }
}
