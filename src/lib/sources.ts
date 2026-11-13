// Which data sources a product's LCA rests on. Pure: used by the UI tooltips and exports.

import {
  DYE, ELECTRICITY_PROXY, END_OF_LIFE, GRID, isPlaceholder, KNITTING, LAUNDRY, MATERIALS, PACKAGING,
  SPINNING, type SourceRef, TRANSPORT, TRANSPORT_PROXY,
} from "../data/factors";
import type { CategoryKey, Product, StageKey } from "./types";

export interface UsedSource {
  id: string;
  /** What the factor is, e.g. "Cotton, conventional (fibre)". */
  label: string;
  stage: StageKey;
  ref: SourceRef;
  /** Categories this factor feeds. */
  categories: CategoryKey[];
}

const ALL: CategoryKey[] = ["co2", "water", "land", "eutro", "tox", "fossil"];

/** Is this factor's value for a category a placeholder? */
export function isPlaceholderFor(ref: SourceRef, c: CategoryKey): boolean {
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

/** For each category: does any input to it rest on a placeholder? */
export function placeholderCategories(p: Product): Record<CategoryKey, UsedSource[]> {
  const out = Object.fromEntries(ALL.map((c) => [c, [] as UsedSource[]])) as Record<CategoryKey, UsedSource[]>;
  for (const u of usedSources(p)) for (const c of u.categories) if (isPlaceholderFor(u.ref, c)) out[c].push(u);
  return out;
}

/** One-line citation for tooltips. */
export function citation(ref: SourceRef): string {
  if (isPlaceholder(ref)) return `Placeholder (no citable figure yet)${ref.note ? `. ${ref.note}` : ""}`;
  return `${ref.source}${ref.year ? `, ${ref.year}` : ""}${ref.note ? `. ${ref.note}` : ""}${ref.placeholderFor?.length ? ` Placeholder for: ${ref.placeholderFor.join(", ")}.` : ""}`;
}
