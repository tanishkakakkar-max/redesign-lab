import { EXAMPLE_TEE } from "../data/example";
import { EXAMPLE_TOTE } from "../data/examplesMore";
import { applyExtraction, validateExtraction } from "./extract";
import type { ApparelProduct, BomProduct } from "./types";

const SPEC = `Style 2041 Organic crew tee. Weight: 165 g. Composition: 92% organic cotton, 8% elastane.
Made in Portugal. Shipped by truck, 2,100 km. Care: wash at 30°C, do not tumble dry. RRP $42.`;

describe("file extraction: validation", () => {
  it("keeps values that fit the schema and whose quotes are in the file", () => {
    const ex = validateExtraction({
      category: "apparel",
      fields: [
        { field: "weightKg", value: 0.165, quote: "Weight: 165 g.", confidence: "high" },
        { field: "materials", value: [{ material: "ocotton", percent: 92 }, { material: "elast", percent: 8 }], quote: "92% organic cotton, 8% elastane", confidence: "high" },
        { field: "factoryCountry", value: "Portugal", quote: "Made in Portugal.", confidence: "high" },
        { field: "transport", value: [{ mode: "truck", km: 2100 }], quote: "Shipped by truck, 2,100 km", confidence: "medium" },
        { field: "washTempC", value: "30", quote: "wash at 30°C", confidence: "high" },
        { field: "tumbleDry", value: false, quote: "do not tumble dry", confidence: "high" },
        { field: "retailPrice", value: 42, quote: "RRP $42", confidence: "high" },
      ],
      lca: null, notFound: ["expected wears"], notes: "",
    }, "apparel", SPEC);
    expect(ex.rejected).toEqual([]);
    expect(ex.fields.map((f) => f.field)).toHaveLength(7);
    expect(ex.fields.every((f) => f.quoteVerified)).toBe(true);
    const p = applyExtraction(EXAMPLE_TEE, ex, ex.fields.map((f) => f.field), false) as ApparelProduct;
    expect(p).toMatchObject({ weightKg: 0.165, factoryCountry: "Portugal", washTempC: 30, tumbleDry: false, retailPrice: 42 });
    expect(p.materials).toEqual([{ material: "ocotton", percent: 92 }, { material: "elast", percent: 8 }]);
    expect(EXAMPLE_TEE.weightKg).toBe(0.18); // never mutates
  });

  it("rejects invented quotes, unknown fields, bad values and unknown countries", () => {
    const ex = validateExtraction({
      category: "apparel",
      fields: [
        { field: "weightKg", value: 0.2, quote: "Weight: 200 g", confidence: "high" },            // not in the file
        { field: "assemblyKwh", value: 3, quote: "Style 2041", confidence: "high" },              // footwear field
        { field: "materials", value: [{ material: "bamboo", percent: 100 }], quote: "Composition", confidence: "low" },
        { field: "factoryCountry", value: "Atlantis", quote: "Made in Portugal.", confidence: "high" },
        { field: "materials", value: [{ material: "cotton", percent: 50 }], quote: "Composition", confidence: "low" },
      ],
    }, "apparel", SPEC);
    expect(ex.fields).toEqual([]);
    expect(ex.rejected.map((r) => r.reason)).toEqual([
      "the quoted text isn't in the file, so the value can't be trusted",
      "not a apparel field",
      "each line needs a known material and a percent",
      'no grid data for "Atlantis"',
      "percentages add up to 50, not ~100",
    ]);
  });

  it("images have no text layer: values are kept but marked unverifiable and never high confidence", () => {
    const ex = validateExtraction({ fields: [{ field: "weightKg", value: 0.2, quote: "200 g", confidence: "high" }] }, "apparel", null);
    expect(ex.fields[0]).toMatchObject({ quoteVerified: null, confidence: "medium" });
  });

  it("a detected category switches the form, starting from that category's example", () => {
    const ex = validateExtraction({
      category: "bags",
      fields: [{ field: "parts", value: [{ part: "Body", component: "rpet", kg: 0.3 }, { part: "Zip", component: "zinc", kg: 0.03 }], quote: "Body", confidence: "medium" }],
    }, "apparel", null);
    expect(ex.category).toBe("bags");
    const p = applyExtraction(EXAMPLE_TEE, ex, ["parts"], false) as BomProduct;
    expect(p.category).toBe("bags");
    expect(p.parts.map((l) => l.component)).toEqual(["rpet", "zinc"]);
    expect(p.processKwh).toBe(EXAMPLE_TOTE.processKwh);
  });

  it("an LCA result is applied only when it is cradle-to-grave and per product", () => {
    const report = "Total carbon footprint: 6.8 kg CO2e per T-shirt (cradle-to-grave, ISO 14067).";
    const grave = validateExtraction({ lca: { climateKgCo2e: 6.8, perUnit: "T-shirt", perProduct: true, boundary: "cradle-to-grave", method: "ISO 14067", quote: "6.8 kg CO2e per T-shirt" } }, "apparel", report);
    expect(grave.lca?.applicable).toBe(true);
    expect(applyExtraction(EXAMPLE_TEE, grave, [], true)).toMatchObject({ inputMode: "known", knownCo2e: 6.8 });

    const gate = validateExtraction({ lca: { climateKgCo2e: 6.8, perUnit: "T-shirt", perProduct: true, boundary: "cradle-to-gate", quote: "6.8 kg CO2e per T-shirt" } }, "apparel", report);
    expect(gate.lca?.applicable).toBe(false);
    expect(applyExtraction(EXAMPLE_TEE, gate, [], true).inputMode).toBe("calc");

    const fake = validateExtraction({ lca: { climateKgCo2e: 2, perProduct: true, boundary: "cradle-to-grave", quote: "2 kg CO2e" } }, "apparel", report);
    expect(fake.lca).toBeNull();
    expect(fake.rejected[0].field).toBe("lca");
  });
});
