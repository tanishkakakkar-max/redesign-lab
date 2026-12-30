// Bill-of-materials categories: bags, furniture, packaged goods. One model, configured per category:
// parts by weight → materials (grouped into category-specific stages), process electricity,
// freight, packaging, end of life. Contents (e.g. a drink) are consumed, so they leave no waste.

import { COMPONENTS, type ComponentGroup } from "../../data/components.js";
import { EXAMPLE_CHAIR, EXAMPLE_DRINK, EXAMPLE_TOTE } from "../../data/examplesMore.js";
import { KNITTING, SPINNING } from "../../data/factors.js";
import { BOM_LEVERS } from "../bomLevers.js";
import { GENERIC_LEVERS } from "../levers.js";
import { pluralUse } from "../units.js";
import type { UsedSource } from "../sources.js";
import type { BomCategory, BomProduct, Inventory } from "../types.js";
import { addScaled, electricity, endOfLife, freight, INVENTORY_KEYS, packaging, sharedSources, zeroInventory } from "./shared.js";
import type { CategoryDef } from "./types.js";

interface BomConfig {
  id: BomCategory;
  name: string;
  unit: string;
  useNoun: string;
  /** Material stages and which component groups go into each. */
  materialStages: { key: string; name: string; groups: ComponentGroup[] }[];
  example: BomProduct;
}

const mass = (p: BomProduct) => p.parts.reduce((a, l) => a + l.kg, 0);
const wasteMass = (p: BomProduct) => p.parts.reduce((a, l) => a + (COMPONENTS[l.component].group === "contents" ? 0 : l.kg), 0);

function makeBom(c: BomConfig): CategoryDef<BomProduct> {
  const stages = [
    ...c.materialStages.map(({ key, name }) => ({ key, name })),
    { key: "make", name: c.id === "packaged" ? "Filling & processing" : "Manufacturing" },
    { key: "trans", name: "Transport" },
    { key: "pack", name: "Packaging" },
    { key: "eol", name: "End of life" },
  ];
  const stageFor = (g: ComponentGroup) => (c.materialStages.find((s) => s.groups.includes(g)) ?? c.materialStages[c.materialStages.length - 1]).key;

  return {
    id: c.id, name: c.name, unit: c.unit, useNoun: c.useNoun, stages, example: c.example, massKg: mass,
    levers: [...BOM_LEVERS, ...GENERIC_LEVERS],

    inventory(p) {
      const byStage = Object.fromEntries(stages.map((s) => [s.key, zeroInventory()])) as Record<string, Inventory>;
      const loss = 1 / (1 - Math.min(Math.max(p.scrap, 0), 0.9));
      let natural = 0;
      for (const l of p.parts) {
        const f = COMPONENTS[l.component];
        const kg = l.kg * loss;
        const st = stageFor(f.group);
        addScaled(byStage[st], f, kg);
        if (f.spun) addScaled(byStage[st], electricity(kg * (SPINNING.kwhPerKg + KNITTING.kwhPerKg), p.factoryCountry), 1);
        if (f.natural && f.group !== "contents") natural += l.kg;
      }
      addScaled(byStage.make, electricity(p.processKwh, p.factoryCountry), 1);
      freight(p, mass(p), byStage.trans);
      packaging(p, byStage.pack);
      const w = wasteMass(p);
      endOfLife(p, w, w ? natural / w : 0, byStage.eol);
      return byStage;
    },

    sources(p) {
      const out: UsedSource[] = [];
      for (const l of p.parts) {
        const id = `part:${l.component}`;
        if (l.kg <= 0 || out.some((u) => u.id === id)) continue;
        const f = COMPONENTS[l.component];
        out.push({ id, label: `${f.name} (${l.part})`, stage: stageFor(f.group), ref: f, categories: INVENTORY_KEYS });
      }
      const spun = p.parts.find((l) => l.kg > 0 && COMPONENTS[l.component].spun);
      if (spun) {
        const st = stageFor(COMPONENTS[spun.component].group);
        out.push({ id: "spinning", label: "Spinning electricity (fabrics)", stage: st, ref: SPINNING, categories: ["co2", "fossil", "water"] });
        out.push({ id: "knitting", label: "Knitting/weaving electricity (fabrics)", stage: st, ref: KNITTING, categories: ["co2", "fossil", "water"] });
      }
      return [...out, ...sharedSources(p, { make: "make", trans: "trans", pack: "pack", eol: "eol" })];
    },

    describe(p) {
      return [
        `${p.name}: ${c.name.toLowerCase()}, one ${c.unit}, ${Math.round(mass(p) * 1000)} g, $${p.retailPrice}, made in ${p.factoryCountry}, used in ${p.useCountry}.`,
        `Parts: ${p.parts.map((l) => `${l.part} ${Math.round(l.kg * 1000)} g ${COMPONENTS[l.component].name}`).join("; ")}. Scrap ${Math.round(p.scrap * 100)}%.`,
        `Process energy ${p.processKwh} kWh per ${c.unit}. ${p.expectedWears} ${pluralUse(c.useNoun)}.`,
      ];
    },
  };
}

export const bags = makeBom({
  id: "bags", name: "Bags & accessories", unit: "bag", useNoun: "use", example: EXAMPLE_TOTE,
  materialStages: [
    { key: "body", name: "Body & lining", groups: ["textile", "leather", "foam", "paper", "plastic"] },
    { key: "hardware", name: "Hardware", groups: ["metal", "wood", "glass", "contents"] },
  ],
});

export const furniture = makeBom({
  id: "furniture", name: "Furniture", unit: "piece", useNoun: "day of use", example: EXAMPLE_CHAIR,
  materialStages: [
    { key: "frame", name: "Frame & structure", groups: ["wood", "metal", "plastic", "glass"] },
    { key: "upholstery", name: "Upholstery & cushioning", groups: ["foam", "textile", "leather", "paper", "contents"] },
  ],
});

export const packaged = makeBom({
  id: "packaged", name: "Packaged goods", unit: "unit", useNoun: "serving", example: EXAMPLE_DRINK,
  materialStages: [
    { key: "contents", name: "Contents", groups: ["contents"] },
    { key: "container", name: "Container", groups: ["plastic", "glass", "metal", "paper", "wood", "textile", "leather", "foam"] },
  ],
});
