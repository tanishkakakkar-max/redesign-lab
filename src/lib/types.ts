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

export type StageKey = "mat" | "dye" | "make" | "trans" | "pack" | "use" | "eol";

export type MaterialKey =
  | "cotton" | "ocotton" | "rcotton" | "poly" | "rpet" | "nylon" | "rnylon"
  | "elast" | "visc" | "lyo" | "linen" | "hemp" | "wool";
export type DyeKey = "conv" | "low" | "none";
export type PackKey = "poly" | "paper" | "none";
export type TransportMode = "sea" | "truck" | "rail" | "air";
export type WashTemp = 30 | 40 | 60;

export interface MaterialLine { material: MaterialKey; percent: number }
export interface TransportLeg { mode: TransportMode; km: number }

/** Everything a product manager enters about one existing product. */
export interface Product {
  name: string;
  weightKg: number;
  retailPrice: number;
  /** "calc" = model everything; "known" = calibrate climate to knownCo2e. */
  inputMode: "calc" | "known";
  knownCo2e?: number;
  materials: MaterialLine[];
  dye: DyeKey;
  factoryCountry: string;
  cutSewKwh: number;
  /** 0–0.9, share of fabric lost in cutting */
  cuttingWaste: number;
  packaging: PackKey;
  transport: TransportLeg[];
  expectedWears: number;
  wearsPerWash: number;
  washTempC: WashTemp;
  tumbleDry: boolean;
  useCountry: string;
  /** 0–1 shares; remainder is reuse/recycling */
  eolLandfill: number;
  eolIncineration: number;
}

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
  edits?: import("./edits").ProductEdit[];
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
