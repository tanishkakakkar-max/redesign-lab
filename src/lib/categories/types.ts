import type { UsedSource } from "../sources.js";
import type { Inventory, Lever, Product, ProductCategory } from "../types.js";

/**
 * A product category defines its own stages, inputs, inventory model and levers. The engine
 * (lca.ts, recommend.ts, critiqueLoop.ts) only talks to this interface.
 */
export interface CategoryDef<P extends Product = Product> {
  id: ProductCategory;
  name: string;
  /** What one product is, e.g. "garment" or "pair". */
  unit: string;
  /** The functional unit's noun: "wear", "use", "day of use", "serving". */
  useNoun: string;
  stages: { key: string; name: string }[];
  /** Prefills the form and anchors the tests. */
  example: P;
  /** Total mass of one product, kg. */
  massKg(p: P): number;
  /** Inventory by stage in source units, before any "known climate" calibration. */
  inventory(p: P): Record<string, Inventory>;
  /** Redesign levers for this category (each guards its own category in applies()). */
  levers: Lever[];
  /** Every factor this product's LCA rests on. */
  sources(p: P): UsedSource[];
  /** Plain-language input summary, for reports. */
  describe(p: P): string[];
}
