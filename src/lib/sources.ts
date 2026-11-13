// Which data sources a product's LCA rests on. Pure: used by the UI tooltips and exports.

import { isPlaceholder, type SourceRef } from "../data/factors.js";
import { categoryOf } from "./categories/index.js";
import { EF_CATEGORIES } from "../data/ef.js";
import type { CategoryKey, InventoryKey, Product, StageKey } from "./types.js";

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

/** Every factor this product's LCA rests on (defined by its category). */
export function usedSources(p: Product): UsedSource[] {
  return categoryOf(p).sources(p);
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
