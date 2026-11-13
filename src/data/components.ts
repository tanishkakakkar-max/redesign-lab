// Bill-of-materials components for bags, furniture and packaged goods (cradle-to-gate, per kg).
//
// Fibres and leather reuse MATERIALS (src/data/factors.ts) so their sources carry over. Everything
// else here is a PLACEHOLDER: rounded values in the range of commonly reported screening figures,
// not taken from a cited dataset yet. Non-climate indicators are derived with simple proxies
// (fossil energy ∝ climate for fossil-based materials, land and water for bio-based ones).
// Replace them with sourced values the same way as roadmap step 1 did for fibres.

import type { ComponentKey, Inventory, MaterialKey, NonTextileComponent } from "../lib/types.js";
import { MATERIALS, placeholderRef, type SourceRef } from "./factors.js";

export type ComponentGroup = "textile" | "leather" | "metal" | "wood" | "foam" | "plastic" | "glass" | "paper" | "contents";

export interface ComponentFactor extends Inventory, SourceRef {
  name: string;
  group: ComponentGroup;
  natural: boolean;
  /** Spun fibres also need spinning + knitting/weaving electricity. */
  spun: boolean;
}

/** Placeholder factor from a climate figure and a material type. */
function est(name: string, group: ComponentGroup, co2: number, o: { natural?: boolean; fossilPerCo2?: number; water?: number; land?: number; eutro?: number; tox?: number; note?: string } = {}): ComponentFactor {
  return {
    name, group, natural: o.natural ?? false, spun: false,
    co2, fossil: co2 * (o.fossilPerCo2 ?? 12), water: o.water ?? co2 * 8, land: o.land ?? 0.05, eutro: o.eutro ?? co2 * 0.6, tox: o.tox ?? co2 * 0.8,
    ...placeholderRef(o.note ?? "Rounded screening estimate; no cited dataset yet."),
  };
}

const OTHERS: Record<NonTextileComponent, ComponentFactor> = {
  steel:        est("Steel (primary, BOF)", "metal", 2.2, { tox: 4 }),
  rsteel:       est("Steel (recycled, EAF)", "metal", 0.7, { tox: 2 }),
  stainless:    est("Stainless steel", "metal", 6.0, { tox: 8 }),
  aluminium:    est("Aluminium (primary)", "metal", 16, { fossilPerCo2: 9, tox: 10, note: "Primary aluminium varies roughly 4–20 kg CO₂e/kg with the smelter's electricity." }),
  raluminium:   est("Aluminium (recycled)", "metal", 1.0, { tox: 2 }),
  zinc:         est("Zinc alloy (die-cast hardware)", "metal", 3.5, { tox: 9 }),
  brass:        est("Brass", "metal", 4.0, { tox: 9 }),
  softwood:     est("Softwood, solid", "wood", 0.35, { natural: true, fossilPerCo2: 10, water: 30, land: 3.5, eutro: 0.8, tox: 0.5, note: "Excludes biogenic carbon storage." }),
  hardwood:     est("Hardwood, solid", "wood", 0.55, { natural: true, fossilPerCo2: 10, water: 40, land: 5, eutro: 1, tox: 0.6, note: "Excludes biogenic carbon storage." }),
  plywood:      est("Plywood", "wood", 0.75, { natural: true, water: 40, land: 3, eutro: 1, tox: 1.5 }),
  particleboard:est("Particleboard (UF resin)", "wood", 0.6, { natural: true, water: 30, land: 2, eutro: 1, tox: 2.5 }),
  mdf:          est("MDF", "wood", 0.85, { natural: true, water: 40, land: 2.5, eutro: 1.2, tox: 2.5 }),
  pufoam:       est("Polyurethane foam", "foam", 4.2, { fossilPerCo2: 20, tox: 6 }),
  latex:        est("Natural latex foam", "foam", 2.5, { natural: true, water: 400, land: 3, eutro: 6, tox: 3 }),
  pet:          est("PET plastic", "plastic", 2.7, { fossilPerCo2: 25 }),
  rpetpack:     est("PET plastic, recycled", "plastic", 1.2, { fossilPerCo2: 15 }),
  hdpe:         est("HDPE plastic", "plastic", 1.9, { fossilPerCo2: 40 }),
  pp:           est("PP plastic", "plastic", 1.8, { fossilPerCo2: 40 }),
  rpp:          est("PP plastic, recycled", "plastic", 0.8, { fossilPerCo2: 15 }),
  glass:        est("Glass (container)", "glass", 0.9, { fossilPerCo2: 12, tox: 0.5 }),
  rglass:       est("Glass, high recycled content", "glass", 0.6, { fossilPerCo2: 12, tox: 0.4 }),
  board:        est("Cardboard / paperboard", "paper", 0.9, { natural: true, water: 30, land: 1.5, eutro: 1 }),
  rboard:       est("Cardboard, recycled", "paper", 0.6, { natural: true, water: 15, land: 0.2, eutro: 0.6 }),
  beverage:     est("Beverage contents (water-based)", "contents", 0.15, { natural: true, water: 3, land: 0.1, eutro: 0.3, tox: 0.1, note: "Mostly water; ingredient impacts vary widely." }),
  personalcare: est("Personal-care formulation", "contents", 1.5, { water: 20, land: 0.5, eutro: 1, tox: 3 }),
  food:         est("Food contents (generic)", "contents", 2.5, { natural: true, water: 300, land: 3, eutro: 15, tox: 2, note: "Generic average; real foods range from <1 to >20 kg CO₂e/kg." }),
};

const textile = (k: MaterialKey, group: ComponentGroup = "textile"): ComponentFactor => {
  const f = MATERIALS[k];
  return { ...f, name: `${f.name} (fabric)`, group, natural: f.natural, spun: f.spun !== false };
};

/** All bill-of-materials components. Fibre entries carry the MATERIALS sources. */
export const COMPONENTS: Record<ComponentKey, ComponentFactor> = {
  ...(Object.fromEntries((Object.keys(MATERIALS) as MaterialKey[]).map((k) => [k, textile(k, k === "leather" || k === "pu" ? "leather" : "textile")])) as Record<MaterialKey, ComponentFactor>),
  ...OTHERS,
};

export const COMPONENT_GROUPS: { group: ComponentGroup; name: string }[] = [
  { group: "textile", name: "Fabrics" }, { group: "leather", name: "Leather & coated" }, { group: "metal", name: "Metals" },
  { group: "wood", name: "Wood" }, { group: "foam", name: "Foams" }, { group: "plastic", name: "Plastics" },
  { group: "glass", name: "Glass" }, { group: "paper", name: "Paper & board" }, { group: "contents", name: "Contents" },
];
