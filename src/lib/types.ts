// Shared types for the Redesign Lab engine. Pure data, no React.

/**
 * Inventory-level indicators in the units the source data reports (kg CO₂e, L blue water,
 * m²·yr, g PO₄e, toxicity points, MJ). Factors in src/data/factors.ts use these.
 */
export type InventoryKey = "co2" | "water" | "land" | "eutro" | "tox" | "fossil";
export type Inventory = Record<InventoryKey, number>;

/** The 16 EF 3.1 impact categories, in EF units. See src/data/ef.ts. */
export type CategoryKey =
  | "cc" | "od" | "ir" | "pof" | "pm" | "htc" | "htnc" | "ac"
  | "euf" | "eum" | "eut" | "ecof" | "lu" | "wu" | "ruf" | "rumm";
export type Impacts = Record<CategoryKey, number>;

/** Life cycle stage id. Each product category defines its own stages (src/lib/categories). */
export type StageKey = string;
export type ProductCategory = "apparel" | "home-textiles" | "footwear" | "bags" | "furniture" | "packaged";
/** Categories modelled as a bill of materials (parts by weight). */
export type BomCategory = "bags" | "furniture" | "packaged";
export const BOM_CATEGORIES: BomCategory[] = ["bags", "furniture", "packaged"];

export type MaterialKey =
  | "cotton" | "ocotton" | "rcotton" | "poly" | "rpet" | "nylon" | "rnylon"
  | "elast" | "visc" | "lyo" | "linen" | "hemp" | "wool"
  // footwear uppers
  | "leather" | "pu";
/** Footwear sole and midsole compounds. */
export type SoleKey = "srubber" | "nrubber" | "rrubber" | "eva" | "beva" | "tpu";
export type DyeKey = "conv" | "low" | "none";
export type PackKey = "poly" | "paper" | "box" | "rbox" | "carton" | "rcarton" | "shrink" | "none";

/** Bill-of-materials components that are not fibres (fibres reuse MaterialKey). */
export type NonTextileComponent =
  | "steel" | "rsteel" | "stainless" | "aluminium" | "raluminium" | "zinc" | "brass"
  | "softwood" | "hardwood" | "plywood" | "particleboard" | "mdf"
  | "pufoam" | "latex"
  | "pet" | "rpetpack" | "hdpe" | "pp" | "rpp" | "glass" | "rglass" | "board" | "rboard"
  | "beverage" | "personalcare" | "food";
export type ComponentKey = MaterialKey | NonTextileComponent;
export type AdhesiveKey = "solvent" | "water";
export type TransportMode = "sea" | "truck" | "rail" | "air";
export type WashTemp = 30 | 40 | 60;

export interface MaterialLine { material: MaterialKey; percent: number }
export interface SoleLine { material: SoleKey; percent: number }
export interface TransportLeg { mode: TransportMode; km: number }
/** One part of a bill of materials, by weight. */
export interface BomLine { part: string; component: ComponentKey; kg: number }

/** Inputs every product category shares. */
export interface BaseProduct {
  name: string;
  retailPrice: number;
  /** "calc" = model everything; "known" = calibrate climate to knownCo2e. */
  inputMode: "calc" | "known";
  knownCo2e?: number;
  factoryCountry: string;
  packaging: PackKey;
  transport: TransportLeg[];
  /** Functional unit is one use: one wear, one night, one day of use, one serving (see CategoryDef.useNoun). */
  expectedWears: number;
  useCountry: string;
  /** 0–1 shares; remainder is reuse/recycling */
  eolLandfill: number;
  eolIncineration: number;
}

/**
 * A textile product: a garment ("apparel") or a home textile ("home-textiles": bedding, towels,
 * curtains). Same model. `category` may be missing on designs saved before roadmap step 7.
 */
export interface ApparelProduct extends BaseProduct {
  category?: "apparel" | "home-textiles";
  weightKg: number;
  materials: MaterialLine[];
  dye: DyeKey;
  cutSewKwh: number;
  /** 0–0.9, share of fabric lost in cutting */
  cuttingWaste: number;
  wearsPerWash: number;
  washTempC: WashTemp;
  tumbleDry: boolean;
}

/** A pair of shoes. */
export interface FootwearProduct extends BaseProduct {
  category: "footwear";
  upper: { materials: MaterialLine[]; weightKg: number; /** 0–0.9 */ cuttingWaste: number };
  sole: { materials: SoleLine[]; weightKg: number };
  /** Cutting, stitching, lasting, sole moulding, cementing, per pair. */
  assemblyKwh: number;
  adhesive: { type: AdhesiveKey; kg: number };
}

/** A product described as a bill of materials: bags, furniture, packaged goods. */
export interface BomProduct extends BaseProduct {
  category: BomCategory;
  parts: BomLine[];
  /** Manufacturing / assembly / filling electricity per unit, kWh. */
  processKwh: number;
  /** 0–0.9, share of material lost in manufacturing. */
  scrap: number;
}

/** Everything a product manager enters about one existing product. */
export type Product = ApparelProduct | FootwearProduct | BomProduct;

export const isFootwear = (p: Product): p is FootwearProduct => p.category === "footwear";
export const isBom = (p: Product): p is BomProduct => BOM_CATEGORIES.includes(p.category as BomCategory);
/** Textile model: apparel (including designs saved without a category) and home textiles. */
export const isTextile = (p: Product): p is ApparelProduct =>
  p.category === undefined || p.category === "apparel" || p.category === "home-textiles";
/** Kept for older call sites: same as isTextile. */
export const isApparel = isTextile;

export interface LcaResult {
  /** EF 3.1 categories */
  byStage: Record<StageKey, Impacts>;
  total: Impacts;
  perWear: Impacts;
  /** The same result at inventory level (source units), kept for the legacy average and KPIs. */
  inventory: { byStage: Record<StageKey, Inventory>; total: Inventory; perWear: Inventory };
  wears: number;
}

/** How a design's overall impact change is measured. */
export type ImpactMetric = "ef-single" | "average";

/** Noticeability / perception dimensions, scored 0–3 per lever. */
export type PerceptionDim = "price" | "quality" | "look" | "convenience" | "eco" | "longevity" | "feel";
export type SegmentWeights = Record<PerceptionDim, number>;

export interface Segment { id: string; name: string; weights: SegmentWeights }

export interface Lever {
  id: string;
  name: string;
  note: string;
  /** Retail price change in percent (+ = more expensive). */
  pricePct: number;
  sacrifice: Partial<Record<PerceptionDim, number>>;
  benefit: Partial<Record<PerceptionDim, number>>;
  /** Is the lever meaningful for this product? */
  applies: (p: Product) => boolean;
  /** Returns a NEW product with the change applied. Must not mutate. */
  apply: (p: Product) => Product;
  /** Optional citation for the noticeability scores (fill via JND research). */
  source?: string;
  /** For AI-brainstormed levers: the structured product edits it applies (roadmap step 5). */
  edits?: import("./edits.js").ProductEdit[];
  /** Research citations per noticeability dimension (roadmap step 3); dimensions without one are "assumed". */
  citations?: Partial<Record<PerceptionDim, { paper: string; page: number; quote?: string; value?: number }>>;
}

export interface Term { label: string; value: number; formula: string }
export interface PvScore { benefit: number; sacrifice: number; value: number; benefitTerms: Term[]; sacrificeTerms: Term[] }

export interface PvSettings {
  /** Price just-noticeable difference, % */
  priceJnd: number;
  /** Impact cut (%) needed before an eco claim reads as meaningful */
  claimThreshold: number;
  /** "ef-single" = EF-style normalised & weighted single score (default); "average" = legacy equal-weighted average of 6 indicators. */
  impactMetric?: ImpactMetric;
}

export interface LeverEvaluation {
  lever: Lever;
  product: Product;
  result: LcaResult;
  /** % cut per wear in the selected impact metric (positive = better). */
  impactCut: number;
  co2Cut: number;
  score: PvScore;
  aboveJnd: boolean;
}

export interface Recommendation {
  levers: Lever[];
  /** Lever ids that crossed the price JND but were kept because their value justified it */
  justifiedOverJnd: string[];
  product: Product;
  result: LcaResult;
  impactCut: number;
  pricePct: number;
  newPrice: number;
  score: PvScore;
}
