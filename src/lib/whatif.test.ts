import { EXAMPLE_TEE } from "../data/example";
import { EXAMPLE_SNEAKER } from "../data/exampleShoe";
import { DEFAULT_SETTINGS, SEGMENTS } from "../data/segments";
import { leversFor } from "./categories";
import { evaluateDesign } from "./design";
import { LEVERS } from "./levers";
import { recommend } from "./recommend";
import { bestBySize, evaluateSelection, partialAdoption } from "./whatif";

const main = SEGMENTS.find((s) => s.id === "main")!;
const pool = leversFor(EXAMPLE_SNEAKER);
const ctx = { product: EXAMPLE_SNEAKER, pool, weights: main.weights, settings: DEFAULT_SETTINGS };
const recIds = recommend(EXAMPLE_SNEAKER, main.weights, DEFAULT_SETTINGS, pool)!.levers.map((l) => l.id);

describe("what if: partial adoption", () => {
  it("lists every non-empty subset of the recommendation, smallest first", () => {
    const rows = partialAdoption({ ...ctx, recIds });
    expect(recIds).toHaveLength(4);
    expect(rows).toHaveLength(15);
    expect(rows.map((r) => r.leverIds.length)).toEqual([...rows.map((r) => r.leverIds.length)].sort());
    const full = rows[rows.length - 1];
    expect(full.leverIds).toEqual(recIds);
    expect(full.shareOfFull).toBeCloseTo(100, 9);
  });

  it("each row is a real LCA of exactly those levers", () => {
    const rows = partialAdoption({ ...ctx, recIds });
    for (const r of rows) {
      const ev = evaluateDesign({ ...ctx, design: { leverIds: r.leverIds, priceOffsetPct: 0 } });
      expect(r.impactCut).toBeCloseTo(ev.impactCut, 9);
      expect(r.pricePct).toBeCloseTo(ev.pricePct, 9);
      expect(r.perceivedValue).toBeCloseTo(ev.score.value, 9);
    }
    // Price adds up across levers; impact cuts are not simply additive, which is why each set is recalculated.
    const one = rows.filter((r) => r.leverIds.length === 1);
    expect(rows[rows.length - 1].pricePct).toBeCloseTo(one.reduce((a, r) => a + r.pricePct, 0), 9);
  });

  it("the best pair keeps most of the cut for less price (sneaker example)", () => {
    const best = bestBySize(partialAdoption({ ...ctx, recIds }));
    expect(best.map((b) => b.leverIds.length)).toEqual([1, 2, 3, 4]);
    expect(best[1].shareOfFull!).toBeGreaterThan(80);
    expect(best[1].pricePct).toBeLessThan(best[3].pricePct);
  });

  it("a custom selection can include levers outside the recommendation and flags conflicts", () => {
    const r = evaluateSelection({ product: EXAMPLE_TEE, pool: LEVERS, weights: main.weights, settings: DEFAULT_SETTINGS, ids: ["low-impact-dye", "undyed"], fullIds: ["durability"] });
    expect(r.conflict).toMatch(/Low-impact dyeing \+ Undyed/);
    expect(r.shareOfFull).not.toBeNull();
    const none = evaluateSelection({ product: EXAMPLE_TEE, pool: LEVERS, weights: main.weights, settings: DEFAULT_SETTINGS, ids: [] });
    expect(none.impactCut).toBeCloseTo(0, 9);
    expect(none.pricePct).toBe(0);
  });

  it("never mutates the product", () => {
    const snap = JSON.stringify(EXAMPLE_SNEAKER);
    partialAdoption({ ...ctx, recIds });
    expect(JSON.stringify(EXAMPLE_SNEAKER)).toBe(snap);
  });

  it("caps the combinations for long recommendations", () => {
    const many = pool.filter((l) => l.applies(EXAMPLE_SNEAKER)).map((l) => l.id).slice(0, 7);
    const rows = partialAdoption({ ...ctx, recIds: many, maxLevers: 6 });
    expect(rows).toHaveLength(7 + 21 + 1); // singles + pairs + the full set
  });
});
