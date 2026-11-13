import { EXAMPLE_TEE } from "../data/example.js";
import { DEFAULT_SETTINGS, SEGMENTS } from "../data/segments.js";
import { calculateLca } from "./lca.js";
import { evaluateLevers, recommend } from "./recommend.js";
import { buildReport } from "./report.js";

const main = SEGMENTS.find((s) => s.id === "main")!;

describe("design report", () => {
  const base = calculateLca(EXAMPLE_TEE);
  const evals = evaluateLevers(EXAMPLE_TEE, main.weights, DEFAULT_SETTINGS);
  const rec = recommend(EXAMPLE_TEE, main.weights, DEFAULT_SETTINGS);
  const log = { rounds: [{ round: 1 }], stoppedBecause: "holds" };
  const r = buildReport({ product: EXAMPLE_TEE, segment: main, settings: DEFAULT_SETTINGS, base, evals, rec, critiqueLog: log, createdAt: "2026-11-12T00:00:00Z" });

  it("contains inputs, LCA by stage, the equation, critique rounds and sources", () => {
    expect(r.product).toEqual(EXAMPLE_TEE);
    expect(r.lca.categories).toHaveLength(16);
    const cc = r.lca.categories.find((c) => c.key === "cc")!;
    expect(Object.values(cc.byStage).reduce((a, b) => a + b, 0)).toBeCloseTo(base.total.cc, 9);
    expect(r.lca.categories.reduce((a, c) => a + c.scoreShare, 0)).toBeCloseTo(1, 9);
    expect(r.recommendation?.equation).toContain("PV = PB − PS");
    expect(r.critique).toEqual(log);
    expect(r.sources.some((s) => s.placeholder)).toBe(true);
    expect(r.sources.some((s) => s.source.includes("Ember"))).toBe(true);
    expect(r.disclaimer).toMatch(/not verified/);
  });

  it("is plain JSON (survives a round trip)", () => {
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
});
