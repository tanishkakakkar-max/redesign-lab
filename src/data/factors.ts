// Screening-level characterization factors, each with its source.
//
// Every factor carries `source` and `year`. `source: "placeholder"` means no citable figure was
// found and the number is a rounded estimate; the UI flags it. A sourced factor can still have
// individual categories that are placeholders: those are listed in `placeholderFor`.
//
// Basis change (roadmap step 1): material factors are now CRADLE-TO-FIBRE-GATE, because that is
// what published fibre LCAs report. Spinning and knitting are modelled separately as electricity
// (SPINNING_KWH_PER_KG, KNITTING_KWH_PER_KG) at the factory country's grid.
// Placeholder materials were previously cradle-to-greige estimates. To put them on the same basis,
// the modelled processing burden at India's grid (4.14 kWh/kg × 0.705 = 2.92 kg CO₂e, 29.2 MJ,
// 8.3 L) was subtracted, with a floor of 30% of the old value. They remain placeholders.

import type { AdhesiveKey, DyeKey, Inventory, InventoryKey, MaterialKey, PackKey, SoleKey, TransportMode } from "../lib/types.js";

export const PLACEHOLDER = "placeholder";

export interface SourceRef {
  /** Citation, or "placeholder" when no citable figure was found. */
  source: string;
  year: number | null;
  url?: string;
  note?: string;
  /** Categories of an otherwise sourced factor that are still placeholders. */
  placeholderFor?: InventoryKey[];
}

export const isPlaceholder = (s: SourceRef) => s.source === PLACEHOLDER;

const placeholder = (note?: string): SourceRef => ({ source: PLACEHOLDER, year: null, note });
export const placeholderRef = placeholder;

/** Inventory indicators, in source units. EF 3.1 categories are in ef.ts. */
export const INDICATORS: { key: InventoryKey; name: string; unit: string; decimals: number }[] = [
  { key: "co2", name: "Climate change", unit: "kg CO₂e", decimals: 2 },
  { key: "water", name: "Water use", unit: "L", decimals: 0 },
  { key: "land", name: "Land use", unit: "m²·yr", decimals: 2 },
  { key: "eutro", name: "Eutrophication", unit: "g PO₄e", decimals: 1 },
  { key: "tox", name: "Toxicity", unit: "points", decimals: 1 },
  { key: "fossil", name: "Fossil resources", unit: "MJ", decimals: 0 },
];

/** Apparel life cycle stages. Other categories define theirs in src/lib/categories. */
export const APPAREL_STAGES: { key: string; name: string }[] = [
  { key: "mat", name: "Fibre & fabric" },
  { key: "dye", name: "Dyeing & finishing" },
  { key: "make", name: "Cut & sew" },
  { key: "trans", name: "Transport" },
  { key: "pack", name: "Packaging" },
  { key: "use", name: "Use (washing)" },
  { key: "eol", name: "End of life" },
];

// ---------------------------------------------------------------------------------------------
// Sources used below
// ---------------------------------------------------------------------------------------------

/** Textile Exchange (2014), LCA of Organic Cotton Fiber, with PE International. Results reported
 *  as 978 kg CO₂e and 180 m³ blue water per tonne organic fibre; −46% GWP, −91% blue water,
 *  −26% eutrophication, −62% primary energy vs conventional (baseline 2,120 m³/t blue water). */
const TE_2014 = "Textile Exchange (2014), Life Cycle Assessment of Organic Cotton Fiber (PE International), as reported by Soil Association 'Cool Cotton' and GOTS";
const TE_2014_URL = "https://global-standards.org/news/new-lca-from-te-organic-cotton-proven-to-cause-less-environmental-damage-than-conventional-cotton";

const ALL_BUT = (...k: InventoryKey[]) => (["co2", "water", "land", "eutro", "tox", "fossil"] as InventoryKey[]).filter((c) => !k.includes(c));

export interface MaterialFactor extends Inventory, SourceRef {
  name: string;
  natural: boolean;
  /** False for non-spun materials (leather, coated synthetics): no spinning/knitting electricity. */
  spun?: boolean;
  /** Where the material can be picked in the form. */
  use?: "apparel" | "footwear" | "both";
}

/** Per kg of fibre, cradle-to-fibre-gate. */
export const MATERIALS: Record<MaterialKey, MaterialFactor> = {
  cotton: {
    name: "Cotton, conventional", natural: true,
    co2: 1.81, water: 2120, land: 6.5, eutro: 35, tox: 9, fossil: 30.8,
    source: TE_2014, year: 2014, url: TE_2014_URL, placeholderFor: ALL_BUT("co2", "water"),
    note: "Conventional baseline implied by the TE 2014 comparison: 978 ÷ (1 − 0.46) ≈ 1,811 kg CO₂e/t; 2,120 m³/t blue water. Cradle-to-gin-gate.",
  },
  ocotton: {
    name: "Cotton, organic", natural: true,
    co2: 0.98, water: 180, land: 9.0, eutro: 25.9, tox: 3, fossil: 11.7,
    source: TE_2014, year: 2014, url: TE_2014_URL, placeholderFor: ALL_BUT("co2", "water"),
    note: "978 kg CO₂e and 180 m³ blue water per tonne fibre. Eutrophication and fossil apply the reported −26% and −62% to the conventional placeholders, so they stay placeholders.",
  },
  rcotton: { name: "Cotton, recycled", natural: true, co2: 0.75, water: 142, land: 0.3, eutro: 3, tox: 2, fossil: 9.0,
    ...placeholder("Textile Exchange published a recycled cotton LCA in March 2026, but its summary gives no figures.") },
  poly:   { name: "Polyester",           natural: false, co2: 6.58, water: 62,  land: 0.1,  eutro: 4,  tox: 5, fossil: 95.8,  ...placeholder() },
  rpet:   { name: "Polyester, recycled", natural: false, co2: 2.08, water: 42,  land: 0.05, eutro: 3,  tox: 4, fossil: 30.8,  ...placeholder() },
  nylon:  { name: "Nylon",               natural: false, co2: 10.1, water: 142, land: 0.1,  eutro: 6,  tox: 6, fossil: 130.8, ...placeholder() },
  rnylon: { name: "Nylon, recycled",     natural: false, co2: 3.58, water: 82,  land: 0.05, eutro: 4,  tox: 5, fossil: 50.8,  ...placeholder() },
  elast: {
    name: "Elastane", natural: false,
    co2: 24.6, water: 92, land: 0.1, eutro: 5, tox: 7, fossil: 170.8,
    source: "Carbonfact material database, elastane (mean of collected datasets)", year: 2025,
    url: "https://www.carbonfact.com/materials/elastane", placeholderFor: ALL_BUT("co2"),
    note: "Secondary source; the underlying system boundary is not published. Treat as indicative.",
  },
  visc:  { name: "Viscose", natural: true, co2: 4.58, water: 392, land: 3,   eutro: 8,  tox: 8, fossil: 40.8, ...placeholder("Shen, Worrell & Patel (2010) has Lenzing viscose data but is paywalled; not used.") },
  lyo:   { name: "Lyocell", natural: true, co2: 2.58, water: 142, land: 2.5, eutro: 5,  tox: 2, fossil: 20.8, ...placeholder() },
  linen: { name: "Linen",   natural: true, co2: 2.08, water: 292, land: 7,   eutro: 12, tox: 3, fossil: 12.0, ...placeholder() },
  hemp:  { name: "Hemp",    natural: true, co2: 1.58, water: 242, land: 4,   eutro: 8,  tox: 2, fossil: 10.5, ...placeholder() },
  leather: {
    name: "Leather (bovine, chrome-tanned)", natural: true, spun: false, use: "footwear",
    co2: 17, water: 1700, land: 40, eutro: 30, tox: 25, fossil: 60,
    ...placeholder("Published leather footprints range several-fold with the hide allocation method (by-product vs economic)."),
  },
  pu: {
    name: "Synthetic leather (PU-coated)", natural: false, spun: false, use: "footwear",
    co2: 6.0, water: 90, land: 0.1, eutro: 4, tox: 9, fossil: 100, ...placeholder(),
  },
  wool: {
    name: "Wool", natural: true,
    co2: 37.7, water: 492, land: 120, eutro: 60, tox: 4, fossil: 30.8,
    source: "Australian Wool Innovation / AMPC / DAFF wool carbon footprint update (24.5 kg CO₂e per kg greasy wool)", year: 2026,
    url: "https://www.wool.com/news-events/beyond-the-bale/issue-105-autumn-2026/defending-the-fibre-105/",
    placeholderFor: ALL_BUT("co2"),
    note: "Converted to clean fibre with an assumed 65% scouring yield (24.5 ÷ 0.65). Wool results swing 3× with the wool/meat allocation method (Wiedemann et al. 2016).",
  },
};

// ---------------------------------------------------------------------------------------------
// Footwear: sole compounds and adhesives (roadmap step 7). All placeholders.
// ---------------------------------------------------------------------------------------------

export interface SoleFactor extends Inventory, SourceRef { name: string; natural: boolean }

/** Per kg of moulded sole/midsole compound, cradle-to-gate. */
export const SOLES: Record<SoleKey, SoleFactor> = {
  srubber: { name: "Synthetic rubber (SBR)",       natural: false, co2: 3.5, water: 60,  land: 0.05, eutro: 2, tox: 6, fossil: 85, ...placeholder() },
  nrubber: { name: "Natural rubber",               natural: true,  co2: 1.8, water: 300, land: 3.5,  eutro: 6, tox: 4, fossil: 25, ...placeholder() },
  rrubber: { name: "Recycled rubber",              natural: false, co2: 0.9, water: 20,  land: 0.02, eutro: 1, tox: 3, fossil: 20, ...placeholder() },
  eva:     { name: "EVA foam",                     natural: false, co2: 3.2, water: 50,  land: 0.05, eutro: 2, tox: 4, fossil: 80, ...placeholder() },
  beva:    { name: "Bio-based EVA (sugarcane)",    natural: false, co2: 1.6, water: 250, land: 1.5,  eutro: 5, tox: 4, fossil: 35, ...placeholder("Bio-based content lowers fossil carbon; land and water rise with sugarcane farming.") },
  tpu:     { name: "Thermoplastic polyurethane",   natural: false, co2: 6.0, water: 80,  land: 0.05, eutro: 3, tox: 6, fossil: 110, ...placeholder() },
};

/** Per kg of adhesive (including primers and solvents). */
export const ADHESIVES: Record<AdhesiveKey, Inventory & SourceRef & { name: string }> = {
  solvent: { name: "Solvent-based cement", co2: 5.0, water: 40, land: 0, eutro: 1, tox: 40, fossil: 90, ...placeholder("Solvent emissions drive toxicity and smog.") },
  water:   { name: "Water-based adhesive", co2: 3.0, water: 60, land: 0, eutro: 1, tox: 8,  fossil: 55, ...placeholder() },
};

/** Per kg of fabric. No citable dye-house data found yet. */
export const DYE: Record<DyeKey, Inventory & SourceRef & { name: string }> = {
  conv: { name: "Conventional reactive",    co2: 3.0, water: 120, land: 0, eutro: 10,  tox: 8,   fossil: 40, ...placeholder() },
  low:  { name: "Low-impact / closed loop", co2: 1.6, water: 60,  land: 0, eutro: 4,   tox: 3,   fossil: 22, ...placeholder() },
  none: { name: "Undyed / natural",         co2: 0.3, water: 10,  land: 0, eutro: 0.5, tox: 0.5, fossil: 4,  ...placeholder() },
};

// ---------------------------------------------------------------------------------------------
// Electricity
// ---------------------------------------------------------------------------------------------

const EMBER: SourceRef = {
  source: "Ember, carbon intensity of electricity generation (via Our World in Data)", year: 2024,
  url: "https://ourworldindata.org/grapher/carbon-intensity-electricity",
  note: "Lifecycle gCO₂e per kWh generated, 2024. Excludes transmission losses.",
};

export interface GridFactor extends SourceRef { kgPerKwh: number }

/** Grid intensity, kg CO₂e per kWh. Ember 2024. */
export const GRID: Record<string, GridFactor> = Object.fromEntries(
  Object.entries({
    Bangladesh: 0.6957, Cambodia: 0.5388, China: 0.5554, France: 0.0405, Germany: 0.3364, India: 0.7054,
    Indonesia: 0.6803, Italy: 0.2814, Mexico: 0.4831, Pakistan: 0.3737, Portugal: 0.1106, "Sri Lanka": 0.3784,
    Turkey: 0.4697, "United Kingdom": 0.2165, "United States": 0.3838, Vietnam: 0.4843,
  }).map(([country, kgPerKwh]) => [country, { kgPerKwh, ...EMBER }]),
);

/** Secondary impacts of electricity, per kWh and per unit of grid intensity. Rough proxies. */
export const ELECTRICITY_PROXY: SourceRef & { fossilMjPerKgCo2: number; waterLPerKwh: number } = {
  fossilMjPerKgCo2: 10, waterLPerKwh: 2,
  ...placeholder("Fossil energy assumed ∝ grid carbon intensity; cooling water 2 L/kWh."),
};

/** Ring spinning, 100% carded cotton or synthetic, Ne 24s: 3.14 kWh per kg yarn. */
export const SPINNING: SourceRef & { kwhPerKg: number } = {
  kwhPerKg: 3.14,
  source: "Danish EPA (2007), EDIPTEX Working Report 24, Annex 9 Table 9.1 (after Hammond et al. 1980)", year: 2007,
  url: "https://www2.mst.dk/udgiv/publications/2007/978-87-7052-515-2/html/kap16_eng.htm",
  note: "Ne 24s carded ring yarn, typical of jersey tees. Applied to all fibres (filament synthetics need less).",
};

/** Circular knitting / weaving electricity. No published figure found. */
export const KNITTING: SourceRef & { kwhPerKg: number } = { kwhPerKg: 1.0, ...placeholder() };

// ---------------------------------------------------------------------------------------------
// Transport, packaging, use
// ---------------------------------------------------------------------------------------------

const DESNZ: Omit<SourceRef, "note"> = {
  source: "UK DESNZ, Greenhouse gas reporting: conversion factors 2024 (freighting goods)", year: 2024,
  url: "https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2024",
};

export interface TransportFactor extends SourceRef { kgPerTkm: number }

/** kg CO₂e per tonne-km. */
export const TRANSPORT: Record<TransportMode, TransportFactor> = {
  sea:   { kgPerTkm: 0.01612, ...DESNZ, note: "Cargo ship, container ship, average." },
  truck: { kgPerTkm: 0.09752, ...DESNZ, note: "HGV (all diesel), all HGVs, average laden." },
  rail:  { kgPerTkm: 0.02779, ...DESNZ, note: "Rail, freight train." },
  air:   { kgPerTkm: 0.64875, ...DESNZ, note: "Freight flights, long-haul, without radiative forcing (1.099 with RF)." },
};

/** Fossil MJ and toxicity points per kg CO₂e of freight. Rough proxies. */
export const TRANSPORT_PROXY: SourceRef & { fossilMjPerKgCo2: number; toxPerKgCo2: number } = {
  fossilMjPerKgCo2: 14, toxPerKgCo2: 0.05, ...placeholder(),
};

/** Per unit of packaging. */
export const PACKAGING: Record<PackKey, Inventory & SourceRef & { name: string }> = {
  poly:  { name: "Virgin poly bag",       co2: 0.05, water: 0.3, land: 0,    eutro: 0.02, tox: 0.1,  fossil: 1.2, ...placeholder() },
  paper: { name: "Recycled paper mailer", co2: 0.04, water: 1.5, land: 0.03, eutro: 0.03, tox: 0.05, fossil: 0.5, ...placeholder() },
  box:   { name: "Shoebox, virgin board + tissue", co2: 0.30, water: 6, land: 0.25, eutro: 0.15, tox: 0.1, fossil: 4.0, ...placeholder() },
  rbox:  { name: "Shoebox, recycled board", co2: 0.16, water: 3, land: 0.05, eutro: 0.08, tox: 0.06, fossil: 2.2, ...placeholder() },
  carton:  { name: "Shipping carton + protective foam", co2: 1.6, water: 30, land: 1.2, eutro: 0.8, tox: 0.6, fossil: 20, ...placeholder("Sized for a flat-pack chair.") },
  rcarton: { name: "Recycled carton, moulded-pulp corners", co2: 0.8, water: 15, land: 0.2, eutro: 0.4, tox: 0.3, fossil: 9, ...placeholder() },
  shrink:  { name: "Shrink-wrap / multipack film (per unit share)", co2: 0.01, water: 0.05, land: 0, eutro: 0.005, tox: 0.02, fossil: 0.25, ...placeholder() },
  none:  { name: "None",                  co2: 0,    water: 0,   land: 0,    eutro: 0,    tox: 0,    fossil: 0,   source: "n/a", year: null },
};

/** Machine wash energy per 4 kg load, kWh, plus dryer, load size and water. */
export const LAUNDRY: SourceRef & {
  washKwh: Record<30 | 40 | 60, number>; dryerKwhPerLoad: number; loadKg: number; waterLPerLoad: number;
} = {
  washKwh: { 30: 0.4, 40: 0.6, 60: 1.0 }, dryerKwhPerLoad: 2.5, loadKg: 4, waterLPerLoad: 50,
  ...placeholder(),
};

/** End-of-life emission factors per kg of garment. Rough proxies. */
export const END_OF_LIFE: SourceRef = placeholder("Landfill methane for natural fibres, fossil CO₂ when synthetics are burned.");

/** Kg CO₂e per kWh for a country, or a clear error. */
export function gridIntensity(country: string): number {
  const g = GRID[country];
  if (g === undefined) throw new Error(`Unknown country for grid intensity: ${country}`);
  return g.kgPerKwh;
}
