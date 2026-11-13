// Product category registry (roadmap step 7). To add a category (e.g. home goods): define its
// Product type in types.ts, write a CategoryDef here, and add it to CATEGORY_DEFS.

import { isFootwear, type Lever, type Product, type ProductCategory } from "../types.js";
import { apparel } from "./apparel.js";
import { footwear } from "./footwear.js";
import type { CategoryDef } from "./types.js";

export type { CategoryDef } from "./types.js";

export const CATEGORY_DEFS: Record<ProductCategory, CategoryDef> = {
  apparel: apparel as unknown as CategoryDef,
  footwear: footwear as unknown as CategoryDef,
};

/** The category definition for a product. Products without a category are apparel. */
export function categoryOf(p: Product): CategoryDef {
  return isFootwear(p) ? CATEGORY_DEFS.footwear : CATEGORY_DEFS.apparel;
}

/** The redesign levers for this product's category. */
export function leversFor(p: Product): Lever[] {
  return categoryOf(p).levers;
}
