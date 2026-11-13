// EF 3.1 impact categories, characterisation from inventory indicators, and the
// normalisation + weighting used for the single score.
//
// Normalisation and weighting factors: EF 3.0 (JRC; Sala et al. 2017 normalisation, Sala et al. 2018
// weighting), as tabulated in Table 2 of arXiv:2404.15122 (LCA of the Athena X-IFU). EF 3.1 changed
// some normalisation values slightly (mainly toxicity); the weights are the same. Normalisation
// factors here are the reciprocal of the global per-person impact, so NF × impact = person-years.
//
// Characterisation: this tool's factors are inventory-level (kg CO₂e, L blue water, m²·yr, g PO₄e,
// toxicity points, MJ). Three kinds of EF category:
//   "direct"    – the indicator is already in EF units (climate change, fossil resources)
//   "converted" – an inventory indicator converted with a placeholder factor (water, land, eutrophication, toxicity)
//   "proxy"     – no inventory at all; scaled from climate change with a placeholder ratio typical of
//                 fossil-fuel combustion (ozone depletion, radiation, smog, particulates, acidification, minerals)
// Everything not "direct" is a placeholder and the UI says so.

import type { CategoryKey, Impacts, Inventory } from "../lib/types.js";

export type EfBasis = "direct" | "converted" | "proxy";
export type EfGroup = "Climate & energy" | "Air quality" | "Water & nutrients" | "Land & ecosystems" | "Human health" | "Resources";

export interface EfCategory {
  key: CategoryKey;
  name: string;
  unit: string;
  group: EfGroup;
  /** Multiply an impact by this to get person-equivalents (EF 3.0). */
  nf: number;
  /** Weighting factor, fraction of 1 (EF 3.0 / 3.1). */
  weight: number;
  basis: EfBasis;
  /** Human-readable formula from inventory indicators. */
  formula: string;
}

/** Placeholder characterisation constants. Each one is an assumption, not a published value. */
export const CHAR = {
  /** AWARE characterisation, m³ world-eq deprived per m³ consumed. Placeholder near the global agricultural average. */
  awareM3PerM3: 40,
  /** Land use soil quality index, Pt per m²·yr. Placeholder for arable land. */
  landPtPerM2a: 90,
  /** Share of PO₄e eutrophication that is phosphorus-driven (freshwater). */
  pShareOfPo4e: 0.3,
  /** kg P per kg PO₄e (stoichiometric, 30.97/94.97). */
  kgPPerKgPo4e: 0.326,
  /** kg PO₄e per kg N (CML). */
  kgPo4ePerKgN: 0.42,
  /** mol N-eq terrestrial per kg N-eq marine. Placeholder. */
  terrestrialMolPerKgN: 5,
  /** Toxicity points → CTU. Placeholders. */
  htcCtuhPerPt: 2e-9,
  htncCtuhPerPt: 1e-8,
  ecofCtuePerPt: 10,
  /** Per kg CO₂e, typical of fossil-fuel combustion. Placeholders. */
  odPerKgCo2: 1e-8,
  irPerKgCo2: 0.02,
  pofPerKgCo2: 0.003,
  pmPerKgCo2: 6e-8,
  acPerKgCo2: 0.006,
  rummPerKgCo2: 2e-6,
};

export const EF_CATEGORIES: EfCategory[] = [
  { key: "cc",   name: "Climate change",                 unit: "kg CO₂e",         group: "Climate & energy",  nf: 0.0001235,  weight: 0.2106, basis: "direct",    formula: "kg CO₂e from factors" },
  { key: "ruf",  name: "Resource use, fossils",          unit: "MJ",              group: "Climate & energy",  nf: 0.00001538, weight: 0.0832, basis: "direct",    formula: "MJ from factors" },
  { key: "od",   name: "Ozone depletion",                unit: "kg CFC-11e",      group: "Air quality",       nf: 18.64,      weight: 0.0631, basis: "proxy",     formula: `CO₂e × ${CHAR.odPerKgCo2}` },
  { key: "pof",  name: "Photochemical ozone formation",  unit: "kg NMVOCe",       group: "Air quality",       nf: 0.02463,    weight: 0.0478, basis: "proxy",     formula: `CO₂e × ${CHAR.pofPerKgCo2}` },
  { key: "pm",   name: "Particulate matter",             unit: "disease inc.",    group: "Air quality",       nf: 1680,       weight: 0.0896, basis: "proxy",     formula: `CO₂e × ${CHAR.pmPerKgCo2}` },
  { key: "ac",   name: "Acidification",                  unit: "mol H⁺e",         group: "Air quality",       nf: 0.01800,    weight: 0.062,  basis: "proxy",     formula: `CO₂e × ${CHAR.acPerKgCo2}` },
  { key: "wu",   name: "Water use",                      unit: "m³ world-eq",     group: "Water & nutrients", nf: 0.00008719, weight: 0.0851, basis: "converted", formula: `L ÷ 1000 × AWARE ${CHAR.awareM3PerM3}` },
  { key: "euf",  name: "Eutrophication, freshwater",     unit: "kg Pe",           group: "Water & nutrients", nf: 0.6223,     weight: 0.028,  basis: "converted", formula: `g PO₄e ÷ 1000 × ${CHAR.pShareOfPo4e} × ${CHAR.kgPPerKgPo4e}` },
  { key: "eum",  name: "Eutrophication, marine",         unit: "kg Ne",           group: "Water & nutrients", nf: 0.05116,    weight: 0.0296, basis: "converted", formula: `g PO₄e ÷ 1000 × ${1 - CHAR.pShareOfPo4e} ÷ ${CHAR.kgPo4ePerKgN}` },
  { key: "eut",  name: "Eutrophication, terrestrial",    unit: "mol Ne",          group: "Land & ecosystems", nf: 0.005658,   weight: 0.0371, basis: "converted", formula: `marine kg Ne × ${CHAR.terrestrialMolPerKgN}` },
  { key: "lu",   name: "Land use",                       unit: "Pt",              group: "Land & ecosystems", nf: 0.000001220,weight: 0.0794, basis: "converted", formula: `m²·yr × ${CHAR.landPtPerM2a}` },
  { key: "ecof", name: "Ecotoxicity, freshwater",        unit: "CTUe",            group: "Land & ecosystems", nf: 0.00002343, weight: 0.0192, basis: "converted", formula: `tox points × ${CHAR.ecofCtuePerPt}` },
  { key: "htc",  name: "Human toxicity, cancer",         unit: "CTUh",            group: "Human health",      nf: 59173,      weight: 0.0213, basis: "converted", formula: `tox points × ${CHAR.htcCtuhPerPt}` },
  { key: "htnc", name: "Human toxicity, non-cancer",     unit: "CTUh",            group: "Human health",      nf: 4354,       weight: 0.0184, basis: "converted", formula: `tox points × ${CHAR.htncCtuhPerPt}` },
  { key: "ir",   name: "Ionising radiation",             unit: "kBq U-235e",      group: "Human health",      nf: 0.0002370,  weight: 0.0501, basis: "proxy",     formula: `CO₂e × ${CHAR.irPerKgCo2}` },
  { key: "rumm", name: "Resource use, minerals & metals",unit: "kg Sbe",          group: "Resources",         nf: 15.71,      weight: 0.0755, basis: "proxy",     formula: `CO₂e × ${CHAR.rummPerKgCo2}` },
];

export const EF_GROUPS: EfGroup[] = ["Climate & energy", "Air quality", "Water & nutrients", "Land & ecosystems", "Human health", "Resources"];

export const EF_SOURCE = {
  source: "EF 3.0 normalisation & weighting (JRC: Sala et al. 2017, 2018), as tabulated in arXiv:2404.15122 Table 2",
  year: 2018,
  url: "https://arxiv.org/abs/2404.15122",
};

/** Inventory indicators → EF categories. Pure; see EF_CATEGORIES[].formula. */
export function characterise(i: Inventory): Impacts {
  const eum = (i.eutro / 1000) * (1 - CHAR.pShareOfPo4e) / CHAR.kgPo4ePerKgN;
  return {
    cc: i.co2,
    ruf: i.fossil,
    od: i.co2 * CHAR.odPerKgCo2,
    pof: i.co2 * CHAR.pofPerKgCo2,
    pm: i.co2 * CHAR.pmPerKgCo2,
    ac: i.co2 * CHAR.acPerKgCo2,
    wu: (i.water / 1000) * CHAR.awareM3PerM3,
    euf: (i.eutro / 1000) * CHAR.pShareOfPo4e * CHAR.kgPPerKgPo4e,
    eum,
    eut: eum * CHAR.terrestrialMolPerKgN,
    lu: i.land * CHAR.landPtPerM2a,
    ecof: i.tox * CHAR.ecofCtuePerPt,
    htc: i.tox * CHAR.htcCtuhPerPt,
    htnc: i.tox * CHAR.htncCtuhPerPt,
    ir: i.co2 * CHAR.irPerKgCo2,
    rumm: i.co2 * CHAR.rummPerKgCo2,
  };
}
