// Fill the product form from an uploaded file (spec sheet, bill of materials, tech pack, supplier
// document, or an existing LCA report). Claude reads the file and returns candidate values, each
// with a quote from the document; this module validates them. Pure: no fetch, no React.
//
// Untrusted-output rules: every value must fit the category's schema (known countries, materials,
// ranges); when the file's text is available (PDF, CSV, text) the quote must actually appear in it.
// Nothing is applied until the user picks which values to use.

import { COMPONENTS } from "../data/components.js";
import { ADHESIVES, DYE, GRID, MATERIALS, PACKAGING, SOLES, TRANSPORT } from "../data/factors.js";
import { CATEGORY_DEFS } from "./categories/index.js";
import type { Product, ProductCategory } from "./types.js";

export type FieldKind = "text" | "number" | "share" | "country" | "enum" | "bool" | "lines" | "transport";

interface FieldSpec {
  label: string;
  kind: FieldKind;
  min?: number;
  max?: number;
  /** For enums and line items: allowed keys. */
  options?: string[];
  /** For line items: "percent" (sums to ~100) or "kg". */
  lineUnit?: "percent" | "kg";
}

const common: Record<string, FieldSpec> = {
  name: { label: "Product name", kind: "text" },
  retailPrice: { label: "Retail price ($)", kind: "number", min: 0.01, max: 100000 },
  factoryCountry: { label: "Factory country", kind: "country" },
  useCountry: { label: "Country of use", kind: "country" },
  expectedWears: { label: "Expected uses / wears", kind: "number", min: 1, max: 100000 },
  transport: { label: "Transport legs", kind: "transport" },
  eolLandfill: { label: "End of life: landfill share", kind: "share" },
  eolIncineration: { label: "End of life: incineration share", kind: "share" },
};

const textile: Record<string, FieldSpec> = {
  weightKg: { label: "Weight (kg)", kind: "number", min: 0.005, max: 50 },
  materials: { label: "Fibre composition", kind: "lines", lineUnit: "percent", options: Object.keys(MATERIALS).filter((k) => MATERIALS[k as keyof typeof MATERIALS].use !== "footwear") },
  dye: { label: "Dyeing", kind: "enum", options: Object.keys(DYE) },
  cutSewKwh: { label: "Cut & sew energy (kWh)", kind: "number", min: 0, max: 500 },
  cuttingWaste: { label: "Cutting waste share", kind: "share" },
  wearsPerWash: { label: "Uses per wash", kind: "number", min: 1, max: 100 },
  washTempC: { label: "Wash temperature (°C)", kind: "enum", options: ["30", "40", "60"] },
  tumbleDry: { label: "Tumble dried", kind: "bool" },
};

const footwear: Record<string, FieldSpec> = {
  "upper.weightKg": { label: "Upper weight (kg)", kind: "number", min: 0.01, max: 5 },
  "upper.materials": { label: "Upper materials", kind: "lines", lineUnit: "percent", options: Object.keys(MATERIALS) },
  "upper.cuttingWaste": { label: "Upper cutting waste share", kind: "share" },
  "sole.weightKg": { label: "Sole weight (kg)", kind: "number", min: 0.01, max: 5 },
  "sole.materials": { label: "Sole compounds", kind: "lines", lineUnit: "percent", options: Object.keys(SOLES) },
  assemblyKwh: { label: "Assembly energy (kWh)", kind: "number", min: 0, max: 500 },
  "adhesive.type": { label: "Adhesive", kind: "enum", options: Object.keys(ADHESIVES) },
  "adhesive.kg": { label: "Adhesive (kg)", kind: "number", min: 0, max: 1 },
};

const bom: Record<string, FieldSpec> = {
  parts: { label: "Parts (bill of materials)", kind: "lines", lineUnit: "kg", options: Object.keys(COMPONENTS) },
  processKwh: { label: "Process energy (kWh)", kind: "number", min: 0, max: 100000 },
  scrap: { label: "Material scrap share", kind: "share" },
};

/** The fields Claude may fill for a category. */
export function fieldSpecs(cat: ProductCategory): Record<string, FieldSpec> {
  const pack: FieldSpec = { label: "Packaging", kind: "enum", options: Object.keys(PACKAGING) };
  const specific = cat === "footwear" ? footwear : cat === "bags" || cat === "furniture" || cat === "packaged" ? bom : textile;
  return { ...common, packaging: pack, ...specific };
}

export interface ExtractedField {
  field: string;
  label: string;
  value: unknown;
  /** Readable value for the UI. */
  display: string;
  quote: string;
  confidence: "high" | "medium" | "low";
  /** True when the quote was found in the file's text; null when the file has no text layer (images). */
  quoteVerified: boolean | null;
}

export interface ExtractedLca {
  climateKgCo2e: number;
  perUnit: string;
  boundary: "cradle-to-grave" | "cradle-to-gate" | "other";
  method: string;
  quote: string;
  quoteVerified: boolean | null;
  /** Applied as "I have an LCA number" only when cradle-to-grave and per product. */
  applicable: boolean;
  reason: string;
}

export interface Extraction {
  category: ProductCategory;
  categoryDetected: boolean;
  fields: ExtractedField[];
  rejected: { field: string; reason: string }[];
  lca: ExtractedLca | null;
  notFound: string[];
  notes: string;
}

const CATS = Object.keys(CATEGORY_DEFS) as ProductCategory[];
const squash = (s: string) => s.toLowerCase().replace(/[\s ]+/g, " ").replace(/[“”"']/g, "").trim();

/** Check one value against its spec. Returns the cleaned value or an error. */
function check(spec: FieldSpec, v: unknown): { ok: true; value: unknown; display: string } | { ok: false; why: string } {
  const n = typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : v;
  switch (spec.kind) {
    case "text":
      return typeof v === "string" && v.trim() ? { ok: true, value: v.trim().slice(0, 120), display: v.trim().slice(0, 120) } : { ok: false, why: "empty text" };
    case "number":
      if (typeof n !== "number" || !Number.isFinite(n)) return { ok: false, why: "not a number" };
      if (n < (spec.min ?? -Infinity) || n > (spec.max ?? Infinity)) return { ok: false, why: `out of range (${spec.min}–${spec.max})` };
      return { ok: true, value: n, display: String(Math.round(n * 1000) / 1000) };
    case "share": {
      if (typeof n !== "number" || !Number.isFinite(n)) return { ok: false, why: "not a number" };
      const s = n > 1 && n <= 100 ? n / 100 : n;
      return s >= 0 && s <= 1 ? { ok: true, value: s, display: `${Math.round(s * 100)}%` } : { ok: false, why: "share must be 0–1 or 0–100%" };
    }
    case "country":
      return typeof v === "string" && v in GRID ? { ok: true, value: v, display: v } : { ok: false, why: `no grid data for "${String(v)}"` };
    case "enum": {
      const s = String(v);
      if (!spec.options!.includes(s)) return { ok: false, why: `must be one of ${spec.options!.join(", ")}` };
      return { ok: true, value: spec.label.startsWith("Wash") ? Number(s) : s, display: s };
    }
    case "bool":
      return typeof v === "boolean" ? { ok: true, value: v, display: v ? "yes" : "no" } : { ok: false, why: "must be true or false" };
    case "transport": {
      if (!Array.isArray(v) || !v.length) return { ok: false, why: "no transport legs" };
      const legs = v.map((l) => l as { mode?: unknown; km?: unknown });
      if (!legs.every((l) => typeof l.mode === "string" && l.mode in TRANSPORT && typeof l.km === "number" && l.km > 0 && l.km < 40000)) return { ok: false, why: "legs need a mode (sea, truck, rail, air) and 0–40,000 km" };
      return { ok: true, value: legs.map((l) => ({ mode: l.mode, km: l.km })), display: legs.map((l) => `${l.km} km ${l.mode}`).join(", ") };
    }
    case "lines": {
      if (!Array.isArray(v) || !v.length) return { ok: false, why: "no lines" };
      if (spec.lineUnit === "kg") {
        const lines = v as { part?: unknown; component?: unknown; kg?: unknown }[];
        if (!lines.every((l) => typeof l.component === "string" && spec.options!.includes(l.component) && typeof l.kg === "number" && l.kg > 0 && l.kg < 10000)) {
          return { ok: false, why: "each part needs a known material and a weight in kg" };
        }
        const clean = lines.map((l) => ({ part: typeof l.part === "string" && l.part.trim() ? l.part.trim().slice(0, 40) : String(l.component), component: l.component, kg: l.kg as number }));
        return { ok: true, value: clean, display: clean.map((l) => `${l.part}: ${Math.round(l.kg * 1000)} g ${l.component}`).join("; ") };
      }
      const lines = v as { material?: unknown; percent?: unknown }[];
      if (!lines.every((l) => typeof l.material === "string" && spec.options!.includes(l.material) && typeof l.percent === "number" && l.percent > 0 && l.percent <= 100)) {
        return { ok: false, why: "each line needs a known material and a percent" };
      }
      const sum = lines.reduce((a, l) => a + (l.percent as number), 0);
      if (sum < 90 || sum > 110) return { ok: false, why: `percentages add up to ${sum}, not ~100` };
      return { ok: true, value: lines.map((l) => ({ material: l.material, percent: l.percent })), display: lines.map((l) => `${l.percent}% ${l.material}`).join(", ") };
    }
  }
}

/**
 * Validate Claude's raw extraction. `currentCategory` is the form's category; `sourceText` is the
 * file's text when it has one (PDF text layer, CSV, plain text), used to verify quotes.
 */
export function validateExtraction(raw: unknown, currentCategory: ProductCategory, sourceText: string | null): Extraction {
  const r = (raw ?? {}) as Record<string, unknown>;
  const detected = typeof r.category === "string" && CATS.includes(r.category as ProductCategory) ? (r.category as ProductCategory) : null;
  const category = detected ?? currentCategory;
  const specs = fieldSpecs(category);
  const text = sourceText ? squash(sourceText) : null;
  const verify = (q: string): boolean | null => (text === null ? null : q.length >= 3 && text.includes(squash(q)));

  const fields: ExtractedField[] = [];
  const rejected: Extraction["rejected"] = [];
  for (const f of Array.isArray(r.fields) ? r.fields.slice(0, 40) : []) {
    const x = (f ?? {}) as Record<string, unknown>;
    const field = String(x.field ?? "");
    const spec = specs[field];
    if (!spec) { rejected.push({ field, reason: `not a ${CATEGORY_DEFS[category].name.toLowerCase()} field` }); continue; }
    if (fields.some((y) => y.field === field)) continue;
    const quote = typeof x.quote === "string" ? x.quote.slice(0, 300) : "";
    const verified = verify(quote);
    if (verified === false) { rejected.push({ field, reason: "the quoted text isn't in the file, so the value can't be trusted" }); continue; }
    const c = check(spec, x.value);
    if (!c.ok) { rejected.push({ field, reason: c.why }); continue; }
    const conf = x.confidence === "high" || x.confidence === "medium" ? x.confidence : "low";
    fields.push({ field, label: spec.label, value: c.value, display: c.display, quote, confidence: verified === null && conf === "high" ? "medium" : conf, quoteVerified: verified });
  }

  let lca: ExtractedLca | null = null;
  const l = (r.lca ?? null) as Record<string, unknown> | null;
  const val = typeof l?.climateKgCo2e === "number" ? l.climateKgCo2e : Number(l?.climateKgCo2e);
  if (l && Number.isFinite(val) && val > 0 && val < 100000) {
    const quote = typeof l.quote === "string" ? l.quote.slice(0, 300) : "";
    const verified = verify(quote);
    if (verified === false) {
      rejected.push({ field: "lca", reason: "the quoted LCA figure isn't in the file" });
    } else {
      const boundary = l.boundary === "cradle-to-grave" || l.boundary === "cradle-to-gate" ? l.boundary : "other";
      const perUnit = String(l.perUnit ?? "").slice(0, 120);
      const perProduct = l.perProduct === true;
      const applicable = boundary === "cradle-to-grave" && perProduct;
      lca = {
        climateKgCo2e: val, perUnit, boundary, method: String(l.method ?? "").slice(0, 160), quote, quoteVerified: verified, applicable,
        reason: applicable ? "Cradle-to-grave, per product: can calibrate the climate result."
          : boundary !== "cradle-to-grave" ? `Boundary is ${boundary}, but this tool's number is cradle-to-grave, so it isn't applied automatically.`
          : `The figure is per ${perUnit || "an unclear unit"}, not per product, so it isn't applied automatically.`,
      };
    }
  }

  return {
    category, categoryDetected: !!detected,
    fields, rejected,
    lca,
    notFound: (Array.isArray(r.notFound) ? r.notFound : []).map((x) => String(x).slice(0, 80)).slice(0, 20),
    notes: typeof r.notes === "string" ? r.notes.slice(0, 600) : "",
  };
}

/** Set a dotted path on a copy of an object. */
function setPath<T extends object>(o: T, path: string, v: unknown): T {
  const out = structuredClone(o) as Record<string, unknown>;
  const keys = path.split(".");
  let cur = out;
  for (const k of keys.slice(0, -1)) cur = (cur[k] = { ...(cur[k] as object) }) as Record<string, unknown>;
  cur[keys[keys.length - 1]] = v;
  return out as T;
}

/**
 * Apply the chosen values. If the file is a different category from the form, start from that
 * category's example and overwrite what the file provides. Never mutates `product`.
 */
export function applyExtraction(product: Product, ex: Extraction, chosen: string[], useLca: boolean): Product {
  let p: Product = (product.category ?? "apparel") === ex.category ? structuredClone(product) : structuredClone(CATEGORY_DEFS[ex.category].example);
  for (const f of ex.fields) if (chosen.includes(f.field)) p = setPath(p, f.field, f.value);
  if (useLca && ex.lca?.applicable) p = { ...p, inputMode: "known", knownCo2e: ex.lca.climateKgCo2e };
  return p;
}
