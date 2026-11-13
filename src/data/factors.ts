// Screening-level characterization factors.
//
// These are rounded, literature-style estimates for prototyping only. They are NOT
// from a licensed database. Replace them with ecoinvent / Agribalyse / an LCA API
// (see docs/ROADMAP.md, step 1) before any public claim.
//
// Units: material, dye factors are per kg of finished fabric (cradle-to-greige).

import type { CategoryKey, DyeKey, Impacts, MaterialKey, PackKey, StageKey, TransportMode } from "../lib/types";

export const CATEGORIES: { key: CategoryKey; name: string; unit: string; decimals: number }[] = [
  { key: "co2", name: "Climate change", unit: "kg CO₂e", decimals: 2 },
  { key: "water", name: "Water use", unit: "L", decimals: 0 },
  { key: "land", name: "Land use", unit: "m²·yr", decimals: 2 },
  { key: "eutro", name: "Eutrophication", unit: "g PO₄e", decimals: 1 },
  { key: "tox", name: "Toxicity", unit: "points", decimals: 1 },
  { key: "fossil", name: "Fossil resources", unit: "MJ", decimals: 0 },
];

export const STAGES: { key: StageKey; name: string }[] = [
  { key: "mat", name: "Fibre & fabric" },
  { key: "dye", name: "Dyeing & finishing" },
  { key: "make", name: "Cut & sew" },
  { key: "trans", name: "Transport" },
  { key: "pack", name: "Packaging" },
  { key: "use", name: "Use (washing)" },
  { key: "eol", name: "End of life" },
];

export interface MaterialFactor extends Impacts { name: string; natural: boolean }

export const MATERIALS: Record<MaterialKey, MaterialFactor> = {
  cotton:  { name: "Cotton, conventional", co2: 8.0, water: 2700, land: 6.5,  eutro: 35, tox: 9, fossil: 60,  natural: true },
  ocotton: { name: "Cotton, organic",      co2: 6.0, water: 1000, land: 9.0,  eutro: 15, tox: 3, fossil: 50,  natural: true },
  rcotton: { name: "Cotton, recycled",     co2: 2.5, water: 150,  land: 0.3,  eutro: 3,  tox: 2, fossil: 30,  natural: true },
  poly:    { name: "Polyester",            co2: 9.5, water: 70,   land: 0.1,  eutro: 4,  tox: 5, fossil: 125, natural: false },
  rpet:    { name: "Polyester, recycled",  co2: 5.0, water: 50,   land: 0.05, eutro: 3,  tox: 4, fossil: 60,  natural: false },
  nylon:   { name: "Nylon",                co2: 13,  water: 150,  land: 0.1,  eutro: 6,  tox: 6, fossil: 160, natural: false },
  rnylon:  { name: "Nylon, recycled",      co2: 6.5, water: 90,   land: 0.05, eutro: 4,  tox: 5, fossil: 80,  natural: false },
  elast:   { name: "Elastane",             co2: 18,  water: 100,  land: 0.1,  eutro: 5,  tox: 7, fossil: 200, natural: false },
  visc:    { name: "Viscose",              co2: 7.5, water: 400,  land: 3,    eutro: 8,  tox: 8, fossil: 70,  natural: true },
  lyo:     { name: "Lyocell",              co2: 5.5, water: 150,  land: 2.5,  eutro: 5,  tox: 2, fossil: 50,  natural: true },
  linen:   { name: "Linen",                co2: 5.0, water: 300,  land: 7,    eutro: 12, tox: 3, fossil: 40,  natural: true },
  hemp:    { name: "Hemp",                 co2: 4.5, water: 250,  land: 4,    eutro: 8,  tox: 2, fossil: 35,  natural: true },
  wool:    { name: "Wool",                 co2: 25,  water: 500,  land: 120,  eutro: 60, tox: 4, fossil: 60,  natural: true },
};

export const DYE: Record<DyeKey, Impacts & { name: string }> = {
  conv: { name: "Conventional reactive",     co2: 3.0, water: 120, land: 0, eutro: 10,  tox: 8,   fossil: 40 },
  low:  { name: "Low-impact / closed loop",  co2: 1.6, water: 60,  land: 0, eutro: 4,   tox: 3,   fossil: 22 },
  none: { name: "Undyed / natural",          co2: 0.3, water: 10,  land: 0, eutro: 0.5, tox: 0.5, fossil: 4 },
};

/** Grid intensity, kg CO₂e per kWh (rounded). */
export const GRID: Record<string, number> = {
  India: 0.71, China: 0.58, Bangladesh: 0.6, Vietnam: 0.47, Turkey: 0.45,
  Portugal: 0.18, "United States": 0.37, France: 0.06, "United Kingdom": 0.21,
};

/** kg CO₂e per tonne-km. */
export const TRANSPORT: Record<TransportMode, number> = { sea: 0.016, truck: 0.1, rail: 0.03, air: 0.6 };

/** Per unit of packaging. */
export const PACKAGING: Record<PackKey, Impacts & { name: string }> = {
  poly:  { name: "Virgin poly bag",        co2: 0.05, water: 0.3, land: 0,    eutro: 0.02, tox: 0.1,  fossil: 1.2 },
  paper: { name: "Recycled paper mailer",  co2: 0.04, water: 1.5, land: 0.03, eutro: 0.03, tox: 0.05, fossil: 0.5 },
  none:  { name: "None",                   co2: 0,    water: 0,   land: 0,    eutro: 0,    tox: 0,    fossil: 0 },
};

/** Machine wash energy per 4 kg load, kWh. */
export const WASH_KWH: Record<30 | 40 | 60, number> = { 30: 0.4, 40: 0.6, 60: 1.0 };
export const DRYER_KWH_PER_LOAD = 2.5;
export const WASH_LOAD_KG = 4;
export const WASH_WATER_L_PER_LOAD = 50;
