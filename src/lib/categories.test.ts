import { COMPONENTS } from "../data/components";
import { EXAMPLE_TEE } from "../data/example";
import { EXAMPLE_CHAIR, EXAMPLE_DRINK, EXAMPLE_DUVET, EXAMPLE_TOTE } from "../data/examplesMore";
import { GRID, KNITTING, LAUNDRY, SPINNING } from "../data/factors";
import { personasFor } from "../data/personas";
import { DEFAULT_SETTINGS, SEGMENTS } from "../data/segments";
import { categoryOf, CATEGORY_DEFS, leversFor } from "./categories";
import { offlineCritic, runAuto, startLoop } from "./critiqueLoop";
import { applyEdits, ideaToLever } from "./edits";
import { calculateLca, stagesOf } from "./lca";
import { buildVariant, LEVERS } from "./levers";
import { evaluateLevers, recommend } from "./recommend";
import { buildReport } from "./report";
import { usedSources } from "./sources";
import type { BomProduct, ProductCategory } from "./types";

const main = SEGMENTS.find((s) => s.id === "main")!;
const g = (c: string) => GRID[c].kgPerKwh;

describe("six product categories", () => {
  it("every category has an example, its own stages, levers and a five-role panel", () => {
    expect(Object.keys(CATEGORY_DEFS).sort()).toEqual(["apparel", "bags", "footwear", "furniture", "home-textiles", "packaged"]);
    for (const c of Object.values(CATEGORY_DEFS)) {
      expect(categoryOf(c.example).id).toBe(c.id);
      const r = calculateLca(c.example);
      expect(Object.keys(r.byStage)).toEqual(c.stages.map((s) => s.key));
      expect(r.total.cc).toBeGreaterThan(0);
      expect(evaluateLevers(c.example, main.weights, DEFAULT_SETTINGS).length).toBeGreaterThan(2);
      expect(personasFor(c.id, "main")).toHaveLength(5);
      expect(buildReport({ product: c.example, segment: main, settings: DEFAULT_SETTINGS, base: r, evals: [], rec: null }).category).toBe(c.name);
    }
  });

  it("levers never mutate their input, in any category", () => {
    for (const c of Object.values(CATEGORY_DEFS)) {
      const snap = JSON.stringify(c.example);
      for (const l of leversFor(c.example)) if (l.applies(c.example)) l.apply(c.example);
      expect(JSON.stringify(c.example)).toBe(snap);
    }
  });

  it("levers stay in their own category", () => {
    for (const l of leversFor(EXAMPLE_TOTE).filter((x) => x.id.startsWith("bom-"))) {
      expect(l.applies(EXAMPLE_TEE)).toBe(false);
      expect(l.applies(EXAMPLE_DUVET)).toBe(false);
    }
    // Apparel levers apply to home textiles (same model), not to bill-of-materials products.
    expect(LEVERS.find((l) => l.id === "care-label")!.applies(EXAMPLE_DUVET)).toBe(true);
    expect(LEVERS.find((l) => l.id === "care-label")!.applies(EXAMPLE_TOTE)).toBe(false);
    // Refill pouches suit personal care, not drinks.
    expect(leversFor(EXAMPLE_DRINK).find((l) => l.id === "bom-refill-pouch")!.applies(EXAMPLE_DRINK)).toBe(false);
  });
});

describe("home textiles", () => {
  it("uses the textile model, washed weekly at 60 °C and tumble-dried", () => {
    const r = calculateLca(EXAMPLE_DUVET);
    // Use phase: 700 uses ÷ 7 per wash = 100 washes × (0.9 / 4 kg load share) × (1.0 + 2.5 kWh) × UK grid
    expect(r.byStage.use.cc).toBeCloseTo(100 * (0.9 / LAUNDRY.loadKg) * (LAUNDRY.washKwh[60] + LAUNDRY.dryerKwhPerLoad) * g("United Kingdom"), 6);
    expect(stagesOf(EXAMPLE_DUVET).map((s) => s.key)).toContain("use");
    expect(categoryOf(EXAMPLE_DUVET).useNoun).toBe("use");
  });
});

describe("bill-of-materials categories", () => {
  it("matches a hand calculation for the tote (climate)", () => {
    const r = calculateLca(EXAMPLE_TOTE);
    const loss = 1 / 0.85;
    const spinKg = (0.32 + 0.06) * loss; // polyester + nylon are spun; PU-coated straps are not
    const body = (0.32 * COMPONENTS.poly.co2 + 0.06 * COMPONENTS.nylon.co2 + 0.05 * COMPONENTS.pu.co2) * loss
      + spinKg * (SPINNING.kwhPerKg + KNITTING.kwhPerKg) * g("Vietnam");
    const hardware = (0.04 * COMPONENTS.zinc.co2 + 0.02 * COMPONENTS.steel.co2) * loss;
    expect(r.byStage.body.cc).toBeCloseTo(body, 6);
    expect(r.byStage.hardware.cc).toBeCloseTo(hardware, 6);
    expect(r.byStage.make.cc).toBeCloseTo(2.5 * g("Vietnam"), 6);
  });

  it("groups parts into category-specific stages", () => {
    expect(stagesOf(EXAMPLE_CHAIR).map((s) => s.key)).toEqual(["frame", "upholstery", "make", "trans", "pack", "eol"]);
    const drink = calculateLca(EXAMPLE_DRINK);
    expect(drink.byStage.contents.cc).toBeCloseTo(0.5 * COMPONENTS.beverage.co2 / 0.98, 6);
    expect(drink.byStage.container.cc).toBeCloseTo((0.024 * COMPONENTS.pet.co2 + 0.003 * COMPONENTS.pp.co2) / 0.98, 6);
  });

  it("contents are consumed: they leave no end-of-life waste", () => {
    const empty: BomProduct = { ...EXAMPLE_DRINK, parts: EXAMPLE_DRINK.parts.filter((l) => l.component !== "beverage") };
    expect(calculateLca(EXAMPLE_DRINK).byStage.eol.cc).toBeCloseTo(calculateLca(empty).byStage.eol.cc, 9);
  });

  it("lists every part's source (all placeholders for now)", () => {
    const ids = usedSources(EXAMPLE_CHAIR).map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining(["part:hardwood", "part:steel", "part:pufoam", "part:poly", "grid:China", "pack:carton"]));
    expect(usedSources(EXAMPLE_CHAIR).find((u) => u.id === "part:hardwood")!.ref.source).toBe("placeholder");
  });

  it("variants and edits work on parts lists", () => {
    const v = buildVariant("bom-lightweight", 30)!;
    const q = v.apply(EXAMPLE_CHAIR) as BomProduct;
    expect(q.parts.find((l) => l.part === "Frame")!.kg).toBeCloseTo(4.2 * 0.7, 9);
    const split = applyEdits(EXAMPLE_TOTE, [{ op: "swapComponent", from: "poly", to: "rpet", sharePct: 50 }]) as BomProduct;
    expect(split.parts.filter((l) => l.part === "Body").map((l) => [l.component, l.kg])).toEqual([["poly", 0.16], ["rpet", 0.16]]);
    const idea = ideaToLever({ name: "Lighter hardware", note: "", pricePct: 0, sacrifice: {}, benefit: {}, edits: [{ op: "scaleComponentKg", component: "zinc", pct: -30 }] }, EXAMPLE_TOTE);
    expect(idea.ok).toBe(true);
    expect(ideaToLever({ name: "x", note: "", pricePct: 0, sacrifice: {}, benefit: {}, edits: [{ op: "setDye", dye: "low" }] }, EXAMPLE_TOTE).ok).toBe(false);
  });

  it.each(["bags", "furniture", "packaged", "home-textiles"] as ProductCategory[])("%s: recommends a redesign and the critique loop finishes", async (id) => {
    const p = CATEGORY_DEFS[id].example;
    const rec = recommend(p, main.weights, DEFAULT_SETTINGS);
    expect(rec?.impactCut).toBeGreaterThan(0);
    const s = await runAuto(startLoop({ product: p, segment: main, settings: DEFAULT_SETTINGS, pool: leversFor(p) }), offlineCritic);
    expect(["satisfied", "round-limit", "not-worth-it"]).toContain(s.status);
  });
});
