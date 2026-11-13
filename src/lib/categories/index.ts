// Product category registry (roadmap step 7). To add a category (e.g. home goods): define its
// Product type in types.ts, write a CategoryDef here, and add it to CATEGORY_DEFS.

import { type Lever, type Product, type ProductCategory } from "../types.js";
import { apparel, homeTextiles } from "./apparel.js";
import { bags, furniture, packaged } from "./bom.js";
import { footwear } from "./footwear.js";
import type { CategoryDef } from "./types.js";

export type { CategoryDef } from "./types.js";

export const CATEGORY_DEFS: Record<ProductCategory, CategoryDef> = {
  apparel: apparel as unknown as CategoryDef,
  "home-textiles": homeTextiles as unknown as CategoryDef,
  footwear: footwear as unknown as CategoryDef,
  bags: bags as unknown as CategoryDef,
  furniture: furniture as unknown as CategoryDef,
  packaged: packaged as unknown as CategoryDef,
};

/** The category definition for a product. Products without a category are apparel. */
export function categoryOf(p: Product): CategoryDef {
  return CATEGORY_DEFS[p.category ?? "apparel"] ?? CATEGORY_DEFS.apparel;
}

/** The redesign levers for this product's category. */
export function leversFor(p: Product): Lever[] {
  return categoryOf(p).levers;
}
