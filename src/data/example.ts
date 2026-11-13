import type { ApparelProduct } from "../lib/types.js";

/** Example product used to prefill the form and as the test fixture. Not a real brand's data. */
export const EXAMPLE_TEE: ApparelProduct = {
  name: "Classic crew tee (example)",
  weightKg: 0.18,
  retailPrice: 38,
  inputMode: "calc",
  knownCo2e: 7.5,
  materials: [
    { material: "cotton", percent: 95 },
    { material: "elast", percent: 5 },
  ],
  dye: "conv",
  factoryCountry: "India",
  cutSewKwh: 1.2,
  cuttingWaste: 0.15,
  packaging: "poly",
  transport: [
    { mode: "truck", km: 300 },
    { mode: "sea", km: 14500 },
    { mode: "truck", km: 200 },
  ],
  expectedWears: 50,
  wearsPerWash: 1,
  washTempC: 40,
  tumbleDry: false,
  useCountry: "United States",
  eolLandfill: 0.65,
  eolIncineration: 0.2,
};
