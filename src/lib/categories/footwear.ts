// Footwear (roadmap step 7): upper + sole + assembly. No washing stage; care is negligible at
// screening level. Factors are mostly placeholders (src/data/factors.ts).

import { EXAMPLE_SNEAKER } from "../../data/exampleShoe.js";
import { ADHESIVES, KNITTING, MATERIALS, SOLES, SPINNING } from "../../data/factors.js";
import { FOOTWEAR_LEVERS } from "../footwearLevers.js";
import { GENERIC_LEVERS } from "../levers.js";
import type { UsedSource } from "../sources.js";
import type { FootwearProduct, Inventory } from "../types.js";
import { addScaled, electricity, endOfLife, freight, INVENTORY_KEYS, packaging, sharedSources, zeroInventory } from "./shared.js";
import type { CategoryDef } from "./types.js";

const STAGES = [
  { key: "upper", name: "Upper materials" },
  { key: "sole", name: "Sole & midsole" },
  { key: "make", name: "Assembly & adhesives" },
  { key: "trans", name: "Transport" },
  { key: "pack", name: "Packaging" },
  { key: "eol", name: "End of life" },
];

const mass = (p: FootwearProduct) => p.upper.weightKg + p.sole.weightKg + p.adhesive.kg;

export const footwear: CategoryDef<FootwearProduct> = {
  id: "footwear",
  name: "Footwear",
  unit: "pair",
  useNoun: "wear",
  stages: STAGES,
  example: EXAMPLE_SNEAKER,
  massKg: mass,
  levers: [...FOOTWEAR_LEVERS, ...GENERIC_LEVERS],

  inventory(p) {
    const byStage = Object.fromEntries(STAGES.map((s) => [s.key, zeroInventory()])) as Record<string, Inventory>;

    // Upper: cut from sheet material; spun textiles also need spinning + knitting/weaving electricity.
    const upperKg = p.upper.weightKg / (1 - Math.min(Math.max(p.upper.cuttingWaste, 0), 0.9));
    const upperPct = p.upper.materials.reduce((a, m) => a + m.percent, 0) || 1;
    let natural = 0, spunKg = 0;
    for (const m of p.upper.materials) {
      const f = MATERIALS[m.material];
      const share = m.percent / upperPct;
      addScaled(byStage.upper, f, upperKg * share);
      if (f.spun !== false) spunKg += upperKg * share;
      if (f.natural) natural += p.upper.weightKg * share;
    }
    addScaled(byStage.upper, electricity(spunKg * (SPINNING.kwhPerKg + KNITTING.kwhPerKg), p.factoryCountry), 1);

    // Sole and midsole compounds
    const solePct = p.sole.materials.reduce((a, m) => a + m.percent, 0) || 1;
    for (const m of p.sole.materials) {
      const f = SOLES[m.material];
      const share = m.percent / solePct;
      addScaled(byStage.sole, f, p.sole.weightKg * share);
      if (f.natural) natural += p.sole.weightKg * share;
    }

    // Assembly: cutting, stitching, lasting, moulding, cementing. Dominant in published shoe LCAs.
    addScaled(byStage.make, electricity(p.assemblyKwh, p.factoryCountry), 1);
    addScaled(byStage.make, ADHESIVES[p.adhesive.type], p.adhesive.kg);

    freight(p, mass(p), byStage.trans);
    packaging(p, byStage.pack);
    endOfLife(p, mass(p), natural / (mass(p) || 1), byStage.eol);
    return byStage;
  },

  sources(p) {
    const out: UsedSource[] = [];
    for (const m of p.upper.materials) {
      if (m.percent <= 0 || out.some((u) => u.id === `mat:${m.material}`)) continue;
      out.push({ id: `mat:${m.material}`, label: `${MATERIALS[m.material].name} (upper)`, stage: "upper", ref: MATERIALS[m.material], categories: INVENTORY_KEYS });
    }
    if (p.upper.materials.some((m) => m.percent > 0 && MATERIALS[m.material].spun !== false)) {
      out.push({ id: "spinning", label: "Spinning electricity (textile upper)", stage: "upper", ref: SPINNING, categories: ["co2", "fossil", "water"] });
      out.push({ id: "knitting", label: "Knitting electricity (textile upper)", stage: "upper", ref: KNITTING, categories: ["co2", "fossil", "water"] });
    }
    for (const m of p.sole.materials) {
      if (m.percent <= 0 || out.some((u) => u.id === `sole:${m.material}`)) continue;
      out.push({ id: `sole:${m.material}`, label: `${SOLES[m.material].name} (sole)`, stage: "sole", ref: SOLES[m.material], categories: INVENTORY_KEYS });
    }
    if (p.adhesive.kg > 0) out.push({ id: `adhesive:${p.adhesive.type}`, label: `Adhesive: ${ADHESIVES[p.adhesive.type].name}`, stage: "make", ref: ADHESIVES[p.adhesive.type], categories: INVENTORY_KEYS });
    return [...out, ...sharedSources(p, { make: "make", trans: "trans", pack: "pack", eol: "eol" })];
  },

  describe(p) {
    return [
      `${p.name}: pair of shoes, ${Math.round(mass(p) * 1000)} g, $${p.retailPrice}, made in ${p.factoryCountry}, worn in ${p.useCountry}.`,
      `Upper ${Math.round(p.upper.weightKg * 1000)} g: ${p.upper.materials.map((m) => `${m.percent}% ${MATERIALS[m.material].name}`).join(", ")} (cutting waste ${Math.round(p.upper.cuttingWaste * 100)}%). Sole ${Math.round(p.sole.weightKg * 1000)} g: ${p.sole.materials.map((m) => `${m.percent}% ${SOLES[m.material].name}`).join(", ")}.`,
      `Assembly ${p.assemblyKwh} kWh per pair, ${Math.round(p.adhesive.kg * 1000)} g ${ADHESIVES[p.adhesive.type].name.toLowerCase()}. ${p.expectedWears} wears.`,
    ];
  },
};
