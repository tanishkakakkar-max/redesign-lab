// Building blocks every product category uses: electricity, freight, packaging, end of life,
// and their source entries. Pure.

import {
  ELECTRICITY_PROXY, END_OF_LIFE, GRID, gridIntensity, PACKAGING, type SourceRef, TRANSPORT, TRANSPORT_PROXY,
} from "../../data/factors.js";
import type { UsedSource } from "../sources.js";
import type { BaseProduct, Inventory, InventoryKey } from "../types.js";

export const INVENTORY_KEYS: InventoryKey[] = ["co2", "water", "land", "eutro", "tox", "fossil"];

export function zeroInventory(): Inventory {
  return { co2: 0, water: 0, land: 0, eutro: 0, tox: 0, fossil: 0 };
}

export function addScaled(target: Inventory, factor: Partial<Inventory>, scale: number): void {
  for (const k of INVENTORY_KEYS) target[k] += (factor[k] ?? 0) * scale;
}

/** Electricity: CO₂ from the grid (Ember 2024); fossil energy and water are rough proxies. */
export function electricity(kwh: number, country: string): Partial<Inventory> {
  const g = gridIntensity(country);
  return { co2: kwh * g, fossil: kwh * ELECTRICITY_PROXY.fossilMjPerKgCo2 * g, water: kwh * ELECTRICITY_PROXY.waterLPerKwh };
}

/** Freight for `massKg` over every leg (tonne-km, DESNZ 2024). */
export function freight(p: BaseProduct, massKg: number, into: Inventory): void {
  for (const leg of p.transport) {
    const co2 = (massKg * leg.km / 1000) * TRANSPORT[leg.mode].kgPerTkm;
    addScaled(into, { co2, fossil: co2 * TRANSPORT_PROXY.fossilMjPerKgCo2, tox: co2 * TRANSPORT_PROXY.toxPerKgCo2 }, 1);
  }
}

export function packaging(p: BaseProduct, into: Inventory): void {
  addScaled(into, PACKAGING[p.packaging], 1);
}

/** Landfill methane for natural materials, fossil CO₂ when synthetics are burned. */
export function endOfLife(p: BaseProduct, massKg: number, naturalShare: number, into: Inventory): void {
  const lf = massKg * p.eolLandfill;
  const inc = massKg * p.eolIncineration;
  addScaled(into, {
    co2: lf * (naturalShare * 1.0 + (1 - naturalShare) * 0.05) + inc * (naturalShare * 0.1 + (1 - naturalShare) * 2.3),
    tox: 0.4 * (lf + inc),
    eutro: 2 * lf * naturalShare,
    fossil: 0.5 * inc,
  }, 1);
}

const unknownCountry = (c: string): SourceRef => ({ source: `unknown country "${c}"`, year: null });

/** Source entries shared by every category, in stage order after the category's own. */
export function sharedSources(p: BaseProduct, stages: { make: string; trans: string; pack: string; use?: string; eol: string }): UsedSource[] {
  const out: UsedSource[] = [
    { id: `grid:${p.factoryCountry}`, label: `Grid, ${p.factoryCountry}`, stage: stages.make, ref: GRID[p.factoryCountry] ?? unknownCountry(p.factoryCountry), categories: ["co2"] },
  ];
  for (const mode of [...new Set(p.transport.map((l) => l.mode))]) {
    out.push({ id: `trans:${mode}`, label: `Freight: ${mode}`, stage: stages.trans, ref: TRANSPORT[mode], categories: ["co2"] });
  }
  if (p.transport.length) out.push({ id: "trans-proxy", label: "Freight fossil & toxicity proxy", stage: stages.trans, ref: TRANSPORT_PROXY, categories: ["fossil", "tox"] });
  if (p.packaging !== "none") out.push({ id: `pack:${p.packaging}`, label: `Packaging: ${PACKAGING[p.packaging].name}`, stage: stages.pack, ref: PACKAGING[p.packaging], categories: INVENTORY_KEYS });
  out.push({ id: "elec-proxy", label: "Electricity fossil & water proxy", stage: stages.make, ref: ELECTRICITY_PROXY, categories: ["fossil", "water"] });
  out.push({ id: "eol", label: "End-of-life emissions", stage: stages.eol, ref: END_OF_LIFE, categories: ["co2", "tox", "eutro", "fossil"] });
  return out;
}
