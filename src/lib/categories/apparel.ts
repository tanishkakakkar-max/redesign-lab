// Apparel: the original Redesign Lab model, unchanged (roadmap step 7 only moved it here).

import { EXAMPLE_TEE } from "../../data/example.js";
import { EXAMPLE_DUVET } from "../../data/examplesMore.js";
import { APPAREL_STAGES, DYE, GRID, KNITTING, LAUNDRY, MATERIALS, SPINNING } from "../../data/factors.js";
import { LEVERS } from "../levers.js";
import type { UsedSource } from "../sources.js";
import type { ApparelProduct, Inventory } from "../types.js";
import { addScaled, electricity, endOfLife, freight, INVENTORY_KEYS, packaging, sharedSources, zeroInventory } from "./shared.js";
import type { CategoryDef } from "./types.js";

export const apparel: CategoryDef<ApparelProduct> = {
  id: "apparel",
  name: "Apparel",
  unit: "garment",
  useNoun: "wear",
  stages: APPAREL_STAGES,
  example: EXAMPLE_TEE,
  massKg: (p) => p.weightKg,
  levers: LEVERS,

  inventory(p) {
    const byStage = Object.fromEntries(APPAREL_STAGES.map((s) => [s.key, zeroInventory()])) as Record<string, Inventory>;

    // 1. Fibre & fabric. Cutting waste means more fabric is made than ends up in the garment.
    //    Fibre factors are cradle-to-fibre-gate; spinning and knitting are electricity at the factory grid.
    const totalPct = p.materials.reduce((a, m) => a + m.percent, 0) || 1;
    const fabricKg = p.weightKg / (1 - Math.min(Math.max(p.cuttingWaste, 0), 0.9));
    let naturalShare = 0;
    for (const m of p.materials) {
      const f = MATERIALS[m.material];
      const share = m.percent / totalPct;
      addScaled(byStage.mat, f, fabricKg * share);
      if (f.natural) naturalShare += share;
    }
    addScaled(byStage.mat, electricity(fabricKg * (SPINNING.kwhPerKg + KNITTING.kwhPerKg), p.factoryCountry), 1);

    // 2. Dyeing & finishing
    addScaled(byStage.dye, DYE[p.dye], fabricKg);

    // 3. Cut & sew
    addScaled(byStage.make, electricity(p.cutSewKwh, p.factoryCountry), 1);

    // 4. Transport, 5. Packaging
    freight(p, p.weightKg, byStage.trans);
    packaging(p, byStage.pack);

    // 6. Use: this garment's share of each wash load
    const washes = p.expectedWears / Math.max(1, p.wearsPerWash);
    const loadShare = p.weightKg / LAUNDRY.loadKg;
    const kwh = washes * loadShare * (LAUNDRY.washKwh[p.washTempC] + (p.tumbleDry ? LAUNDRY.dryerKwhPerLoad : 0));
    addScaled(byStage.use, electricity(kwh, p.useCountry), 1);
    addScaled(byStage.use, { water: LAUNDRY.waterLPerLoad, eutro: 1.5, tox: 0.3 }, washes * loadShare);

    // 7. End of life
    endOfLife(p, p.weightKg, naturalShare, byStage.eol);
    return byStage;
  },

  sources(p) {
    const out: UsedSource[] = [];
    for (const m of p.materials) {
      if (m.percent <= 0 || out.some((u) => u.id === `mat:${m.material}`)) continue;
      const f = MATERIALS[m.material];
      out.push({ id: `mat:${m.material}`, label: `${f.name} (fibre)`, stage: "mat", ref: f, categories: INVENTORY_KEYS });
    }
    out.push({ id: "spinning", label: "Spinning electricity", stage: "mat", ref: SPINNING, categories: ["co2", "fossil", "water"] });
    out.push({ id: "knitting", label: "Knitting electricity", stage: "mat", ref: KNITTING, categories: ["co2", "fossil", "water"] });
    out.push({ id: `dye:${p.dye}`, label: `Dyeing: ${DYE[p.dye].name}`, stage: "dye", ref: DYE[p.dye], categories: INVENTORY_KEYS });
    out.push({ id: "laundry", label: "Washing & drying energy", stage: "use", ref: LAUNDRY, categories: ["co2", "water", "eutro", "tox", "fossil"] });
    const shared = sharedSources(p, { make: "make", trans: "trans", pack: "pack", use: "use", eol: "eol" });
    const useGrid = shared.find((u) => u.id === `grid:${p.useCountry}`);
    if (!useGrid) {
      out.push({ id: `grid:${p.useCountry}`, label: `Grid, ${p.useCountry}`, stage: "use", ref: GRID[p.useCountry] ?? { source: `unknown country "${p.useCountry}"`, year: null }, categories: ["co2"] });
    }
    return [...out, ...shared];
  },

  describe(p) {
    return [
      `${p.name}: ${Math.round(p.weightKg * 1000)} g garment, $${p.retailPrice}, made in ${p.factoryCountry}, used in ${p.useCountry}.`,
      `Materials: ${p.materials.map((m) => `${m.percent}% ${MATERIALS[m.material].name}`).join(", ")}. Dye: ${DYE[p.dye].name}. Cutting waste ${Math.round(p.cuttingWaste * 100)}%. Cut & sew ${p.cutSewKwh} kWh.`,
      `${p.expectedWears} wears, ${p.wearsPerWash} per wash at ${p.washTempC} °C${p.tumbleDry ? ", tumble dried" : ", line dried"}.`,
    ];
  },
};

/** Home textiles (bedding, towels, curtains): the textile model, used per night or use. */
export const homeTextiles: CategoryDef<ApparelProduct> = {
  ...apparel,
  id: "home-textiles",
  name: "Home textiles",
  unit: "item",
  useNoun: "use",
  example: EXAMPLE_DUVET,
  describe(p) {
    return apparel.describe(p).map((l) => l.replace(" g garment,", " g item,").replace(" wears, ", " uses, ").replace(" per wash ", " uses per wash "));
  },
};
