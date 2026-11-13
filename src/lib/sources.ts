// Which data sources a product's LCA rests on. Pure: used by the UI tooltips and exports.

import {
  DYE, ELECTRICITY_PROXY, END_OF_LIFE, GRID, isPlaceholder, KNITTING, LAUNDRY, MATERIALS, PACKAGING,
  SPINNING, type SourceRef, TRANSPORT, TRANSPORT_PROXY,
} from "../data/factors";
import { EF_CATEGORIES } from "../data/ef";
import type { CategoryKey, InventoryKey, Product, StageKey } from "./types";

export interface UsedSource {
  id: string;
  /** What the factor is, e.g. "Cotton, conventional (fibre)". */
  label: string;
  stage: StageKey;
  ref: SourceRef;
  /** Inventory indicators this factor feeds. */
  categories: InventoryKey[];
}

const ALL: InventoryKey[] = ["co2", "water", "land", "eutro", "tox", "fossil"];

/** Is this factor's value for a category a placeholder? */
export function isPlaceholderFor(ref: SourceRef, c: InventoryKey): boolean {
  return isPlaceholder(ref) || (ref.placeholderFor?.includes(c) ?? false);
}

export function usedSources(p: Product): UsedSource[] {
  const out: UsedSource[] = [];
  const seen = new Set<string>();
  const add = (u: UsedSource) => { if (!seen.has(u.id)) { seen.add(u.id); out.push(u); } };

  for (const m of p.materials) {
    if (m.percent <= 0) continue;
    const f = MATERIALS[m.material];
    add({ id: `mat:${m.material}`, label: `${f.name} (fibre)`, stage: "mat", ref: f, categories: ALL });
  }
  add({ id: "spinning", label: "Spinning electricity", stage: "mat", ref: SPINNING, categories: ["co2", "fossil", "water"] });
  add({ id: "knitting", label: "Knitting electricity", stage: "mat", ref: KNITTING, categories: ["co2", "fossil", "water"] });
  add({ id: `grid:${p.factoryCountry}`, label: `Grid, ${p.factoryCountry}`, stage: "make", ref: GRID[p.factoryCountry] ?? { source: "unknown country", year: null }, categories: ["co2"] });
  add({ id: `dye:${p.dye}`, label: `Dyeing: ${DYE[p.dye].name}`, stage: "dye", ref: DYE[p.dye], categories: ALL });
  for (const leg of p.transport) {
    add({ id: `trans:${leg.mode}`, label: `Freight: ${leg.mode}`, stage: "trans", ref: TRANSPORT[leg.mode], categories: ["co2"] });
  }
  if (p.transport.length) add({ id: "trans-proxy", label: "Freight fossil & toxicity proxy", stage: "trans", ref: TRANSPORT_PROXY, categories: ["fossil", "tox"] });
  if (p.packaging !== "none") add({ id: `pack:${p.packaging}`, label: `Packaging: ${PACKAGING[p.packaging].name}`, stage: "pack", ref: PACKAGING[p.packaging], categories: ALL });
  add({ id: "laundry", label: "Washing & drying energy", stage: "use", ref: LAUNDRY, categories: ["co2", "water", "eutro", "tox", "fossil"] });
  add({ id: `grid:${p.useCountry}`, label: `Grid, ${p.useCountry}`, stage: "use", ref: GRID[p.useCountry] ?? { source: "unknown country", year: null }, categories: ["co2"] });
  add({ id: "elec-proxy", label: "Electricity fossil & water proxy", stage: "use", ref: ELECTRICITY_PROXY, categories: ["fossil", "water"] });
  add({ id: "eol", label: "End-of-life emissions", stage: "eol", ref: END_OF_LIFE, categories: ["co2", "tox", "eutro", "fossil"] });
  return out;
}

/** For each inventory indicator: which inputs to it are placeholders? */
export function placeholderCategories(p: Product): Record<InventoryKey, UsedSource[]> {
  const out = Object.fromEntries(ALL.map((c) => [c, [] as UsedSource[]])) as Record<InventoryKey, UsedSource[]>;
  for (const u of usedSources(p)) for (const c of u.categories) if (isPlaceholderFor(u.ref, c)) out[c].push(u);
  return out;
}

/** Which inventory indicator each EF category is computed from (see characterise in ef.ts). */
export const EF_INPUT: Record<CategoryKey, InventoryKey> = {
  cc: "co2", od: "co2", pof: "co2", pm: "co2", ac: "co2", ir: "co2", rumm: "co2",
  ruf: "fossil", wu: "water", euf: "eutro", eum: "eutro", eut: "eutro", lu: "land",
  ecof: "tox", htc: "tox", htnc: "tox",
};

/** Data quality of each EF category for a product: its characterisation basis plus placeholder inputs. */
export function efQuality(p: Product): Record<CategoryKey, { basis: "direct" | "converted" | "proxy"; placeholderInputs: UsedSource[] }> {
  const ph = placeholderCategories(p);
  return Object.fromEntries(EF_CATEGORIES.map((c) => [c.key, { basis: c.basis, placeholderInputs: ph[EF_INPUT[c.key]] }])) as
    Record<CategoryKey, { basis: "direct" | "converted" | "proxy"; placeholderInputs: UsedSource[] }>;
}

/** One-line citation for tooltips. */
export function citation(ref: SourceRef): string {
  if (isPlaceholder(ref)) return `Placeholder (no citable figure yet)${ref.note ? `. ${ref.note}` : ""}`;
  return `${ref.source}${ref.year ? `, ${ref.year}` : ""}${ref.note ? `. ${ref.note}` : ""}${ref.placeholderFor?.length ? ` Placeholder for: ${ref.placeholderFor.join(", ")}.` : ""}`;
}
