import type { FootwearProduct } from "../lib/types.js";

/**
 * Example footwear product. Not a real brand's data. Assembly energy is set so the example lands
 * near the published reference for a synthetic running shoe: 14 ± 2.7 kg CO₂e per pair, ~68% from
 * manufacturing (Cheah et al. 2013, J. Cleaner Production 44:18–29).
 */
export const EXAMPLE_SNEAKER: FootwearProduct = {
  category: "footwear",
  name: "Everyday running sneaker (example)",
  retailPrice: 90,
  inputMode: "calc",
  knownCo2e: 14,
  upper: {
    materials: [
      { material: "poly", percent: 60 },
      { material: "pu", percent: 25 },
      { material: "nylon", percent: 15 },
    ],
    weightKg: 0.28,
    cuttingWaste: 0.2,
  },
  sole: {
    materials: [
      { material: "srubber", percent: 55 },
      { material: "eva", percent: 45 },
    ],
    weightKg: 0.42,
  },
  assemblyKwh: 17,
  adhesive: { type: "solvent", kg: 0.04 },
  factoryCountry: "Vietnam",
  packaging: "box",
  transport: [
    { mode: "truck", km: 200 },
    { mode: "sea", km: 13000 },
    { mode: "truck", km: 500 },
  ],
  expectedWears: 400,
  useCountry: "United States",
  eolLandfill: 0.8,
  eolIncineration: 0.1,
};
