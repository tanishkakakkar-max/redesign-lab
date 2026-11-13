import type { ApparelProduct, BomProduct } from "../lib/types.js";

// Example products for the categories added after footwear. Not real brands' data. They prefill the
// form and anchor the tests; most of their factors are placeholders.

export const EXAMPLE_DUVET: ApparelProduct = {
  category: "home-textiles",
  name: "Cotton duvet cover, double (example)",
  weightKg: 0.9,
  retailPrice: 65,
  inputMode: "calc",
  knownCo2e: 20,
  materials: [{ material: "cotton", percent: 100 }],
  dye: "conv",
  factoryCountry: "India",
  cutSewKwh: 1.5,
  cuttingWaste: 0.08,
  packaging: "poly",
  transport: [{ mode: "truck", km: 300 }, { mode: "sea", km: 14500 }, { mode: "truck", km: 200 }],
  /** Nights used. */
  expectedWears: 700,
  /** Washed weekly. */
  wearsPerWash: 7,
  washTempC: 60,
  tumbleDry: true,
  useCountry: "United Kingdom",
  eolLandfill: 0.6,
  eolIncineration: 0.3,
};

export const EXAMPLE_TOTE: BomProduct = {
  category: "bags",
  name: "Everyday canvas tote (example)",
  retailPrice: 60,
  inputMode: "calc",
  knownCo2e: 8,
  parts: [
    { part: "Body", component: "poly", kg: 0.32 },
    { part: "Lining", component: "nylon", kg: 0.06 },
    { part: "Straps & trims", component: "pu", kg: 0.05 },
    { part: "Zip & buckles", component: "zinc", kg: 0.04 },
    { part: "Rings & rivets", component: "steel", kg: 0.02 },
  ],
  processKwh: 2.5,
  scrap: 0.15,
  factoryCountry: "Vietnam",
  packaging: "poly",
  transport: [{ mode: "truck", km: 200 }, { mode: "sea", km: 13000 }, { mode: "truck", km: 500 }],
  expectedWears: 600,
  useCountry: "United States",
  eolLandfill: 0.8,
  eolIncineration: 0.1,
};

export const EXAMPLE_CHAIR: BomProduct = {
  category: "furniture",
  name: "Upholstered dining chair (example)",
  retailPrice: 180,
  inputMode: "calc",
  knownCo2e: 30,
  parts: [
    { part: "Frame", component: "hardwood", kg: 4.2 },
    { part: "Fittings & glides", component: "steel", kg: 0.8 },
    { part: "Seat foam", component: "pufoam", kg: 0.6 },
    { part: "Upholstery", component: "poly", kg: 0.35 },
  ],
  processKwh: 12,
  scrap: 0.25,
  factoryCountry: "China",
  packaging: "carton",
  transport: [{ mode: "truck", km: 300 }, { mode: "sea", km: 19000 }, { mode: "truck", km: 800 }],
  /** Days in use (10 years). */
  expectedWears: 3650,
  useCountry: "United States",
  eolLandfill: 0.7,
  eolIncineration: 0.2,
};

export const EXAMPLE_DRINK: BomProduct = {
  category: "packaged",
  name: "Bottled iced tea, 500 ml (example)",
  retailPrice: 2.5,
  inputMode: "calc",
  knownCo2e: 0.2,
  parts: [
    { part: "Iced tea", component: "beverage", kg: 0.5 },
    { part: "Bottle", component: "pet", kg: 0.024 },
    { part: "Cap", component: "pp", kg: 0.002 },
    { part: "Label", component: "pp", kg: 0.001 },
  ],
  processKwh: 0.03,
  scrap: 0.02,
  factoryCountry: "United States",
  packaging: "shrink",
  transport: [{ mode: "truck", km: 400 }],
  /** Servings. */
  expectedWears: 1,
  useCountry: "United States",
  eolLandfill: 0.6,
  eolIncineration: 0.1,
};
