import { EXAMPLE_TEE } from "../data/example.js";
import { EXAMPLE_SNEAKER } from "../data/exampleShoe.js";
import { DEFAULT_SETTINGS, SEGMENTS } from "../data/segments.js";
import { categoryOf, CATEGORY_DEFS, leversFor } from "./categories/index.js";
import { finalOutput, offlineCritic, runAuto, startLoop } from "./critiqueLoop.js";
import { calculateLca, stagesOf } from "./lca.js";
import { buildVariant, LEVERS } from "./levers.js";
import { evaluateLevers, recommend } from "./recommend.js";
import { buildReport } from "./report.js";
import { usedSources } from "./sources.js";
import type { ApparelProduct, FootwearProduct } from "./types.js";

const main = SEGMENTS.find((s) => s.id === "main")!;

describe("product categories", () => {
  it("products without a category are apparel (designs saved before step 7)", () => {
    const legacy = { ...EXAMPLE_TEE } as ApparelProduct;
    delete legacy.category;
    expect(categoryOf(legacy).id).toBe("apparel");
    expect(calculateLca(legacy).total.cc).toBeCloseTo(3.463, 2);
  });

  it("each category defines its own stages", () => {
    expect(stagesOf(EXAMPLE_TEE).map((s) => s.key)).toEqual(["mat", "dye", "make", "trans", "pack", "use", "eol"]);
    expect(stagesOf(EXAMPLE_SNEAKER).map((s) => s.key)).toEqual(["upper", "sole", "make", "trans", "pack", "eol"]);
    expect(Object.keys(calculateLca(EXAMPLE_SNEAKER).byStage)).toEqual(["upper", "sole", "make", "trans", "pack", "eol"]);
  });

  it("levers only apply to their own category; generic levers apply to both", () => {
    for (const l of LEVERS) if (!["sea-freight", "nearshore-portugal"].includes(l.id)) expect(l.applies(EXAMPLE_SNEAKER)).toBe(false);
    for (const l of CATEGORY_DEFS.footwear.levers.filter((x) => x.id.startsWith("fw-"))) expect(l.applies(EXAMPLE_TEE)).toBe(false);
    expect(leversFor(EXAMPLE_SNEAKER).some((l) => l.id === "nearshore-portugal")).toBe(true);
  });
});

describe("footwear", () => {
  const r = calculateLca(EXAMPLE_SNEAKER);

  it("lands near the published running-shoe footprint (Cheah et al. 2013: 14 ± 2.7 kg CO₂e, ~68% manufacturing)", () => {
    expect(r.total.cc).toBeGreaterThan(14 - 2.7);
    expect(r.total.cc).toBeLessThan(14 + 2.7);
    const manufacturing = r.byStage.make.cc / r.total.cc;
    expect(manufacturing).toBeGreaterThan(0.5);
    expect(manufacturing).toBeLessThan(0.8);
  });

  it("matches a hand calculation for the example sneaker (climate)", () => {
    // upper fabric = 0.28 / 0.8 = 0.35 kg: 0.21×6.58 + 0.0875×6.0 + 0.0525×10.1 = 1.3818 + 0.525 + 0.5303 = 2.4370
    // spun (poly + nylon) 0.2625 kg × 4.14 kWh × 0.4843 (Ember VN 2024)        = 0.5263
    expect(r.byStage.upper.cc).toBeCloseTo(2.4370 + 0.5263, 3);
    // sole 0.42 kg: 0.231×3.5 + 0.189×3.2                                      = 1.4133
    expect(r.byStage.sole.cc).toBeCloseTo(1.4133, 4);
    // assembly 17 kWh × 0.4843 + adhesive 0.04 kg × 5.0                        = 8.4331
    expect(r.byStage.make.cc).toBeCloseTo(8.4331, 3);
    // freight 0.74 kg: 0.00074 × (700×0.09752 + 13000×0.01612)                 = 0.2056
    expect(r.byStage.trans.cc).toBeCloseTo(0.2056, 3);
    expect(r.byStage.pack.cc).toBeCloseTo(0.30, 6);
  });

  it("lists footwear sources: upper, sole, adhesive, grid, freight, box", () => {
    const ids = usedSources(EXAMPLE_SNEAKER).map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining(["mat:poly", "mat:pu", "sole:srubber", "sole:eva", "adhesive:solvent", "grid:Vietnam", "trans:sea", "pack:box"]));
    expect(ids).not.toContain("laundry");
    expect(ids).not.toContain("dye:conv");
  });

  it("levers never mutate the input and run through the real LCA", () => {
    const snap = JSON.stringify(EXAMPLE_SNEAKER);
    const evs = evaluateLevers(EXAMPLE_SNEAKER, main.weights, DEFAULT_SETTINGS);
    expect(JSON.stringify(EXAMPLE_SNEAKER)).toBe(snap);
    expect(evs.length).toBeGreaterThan(4);
    const eff = evs.find((e) => e.lever.id === "fw-efficient-assembly")!;
    const q = eff.lever.apply(EXAMPLE_SNEAKER) as FootwearProduct;
    expect(q.assemblyKwh).toBeCloseTo(12.75, 9);
    expect(eff.result.byStage.make.cc).toBeCloseTo(12.75 * 0.4843 + 0.2, 3);
    expect(eff.co2Cut).toBeGreaterThan(10);
  });

  it("footwear variants build, apply only to footwear and stay in range", () => {
    const v = buildVariant("fw-recycled-rubber", 60)!;
    expect(v.applies(EXAMPLE_SNEAKER)).toBe(true);
    expect(v.applies(EXAMPLE_TEE)).toBe(false);
    const q = v.apply(EXAMPLE_SNEAKER) as FootwearProduct;
    expect(q.sole.materials.find((m) => m.material === "rrubber")!.percent).toBeCloseTo(33, 9);
    expect(buildVariant("fw-efficient-assembly", 90)).toBeNull();
  });

  it("recommends a bundle, survives the critique loop and builds a report", async () => {
    const rec = recommend(EXAMPLE_SNEAKER, main.weights, DEFAULT_SETTINGS);
    expect(rec).not.toBeNull();
    expect(rec!.impactCut).toBeGreaterThan(0);
    const loop = await runAuto(startLoop({ product: EXAMPLE_SNEAKER, segment: main, settings: DEFAULT_SETTINGS, pool: leversFor(EXAMPLE_SNEAKER) }), offlineCritic);
    expect(loop.personas.map((p) => p.role)).toEqual(["price", "convenience", "loyalist", "eco-intender", "business"]);
    expect(loop.personas[0].profile).toMatch(/trainers/);
    expect(finalOutput(loop).decisionTrail.length).toBe(loop.rounds.length);
    const rep = buildReport({ product: EXAMPLE_SNEAKER, segment: main, settings: DEFAULT_SETTINGS, base: r, evals: evaluateLevers(EXAMPLE_SNEAKER, main.weights, DEFAULT_SETTINGS), rec });
    expect(rep.category).toBe("Footwear");
    expect(rep.inputs[0]).toMatch(/pair of shoes/);
    expect(Object.keys(rep.lca.categories[0].byStage)).toEqual(["Upper materials", "Sole & midsole", "Assembly & adhesives", "Transport", "Packaging", "End of life"]);
  });
});
