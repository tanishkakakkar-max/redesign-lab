import { EXAMPLE_TEE } from "../data/example";
import { CHAR, characterise, EF_CATEGORIES } from "../data/ef";
import { DYE, GRID, MATERIALS, PLACEHOLDER, TRANSPORT } from "../data/factors";
import { DEFAULT_SETTINGS, SEGMENTS } from "../data/segments";
import { PERSONAS, personasFor } from "../data/personas";
import { applyObjections, type Critic, HOLD_ROUNDS, loopLog, offlineCritic, runCritiqueLoop } from "./critiqueLoop";
import { averageCut, calculateLca, cutsPerWear, hotspots, impactCut, singleScore, singleScoreCut, weightedScores } from "./lca";
import { buildVariant, conflicts, LEVERS, VARIANTS } from "./levers";
import { equationText, scorePerceivedValue } from "./perceivedValue";
import { evaluateLevers, recommend } from "./recommend";
import { placeholderCategories, usedSources } from "./sources";
import type { Product } from "./types";

const main = SEGMENTS.find((s) => s.id === "main")!;

describe("calculateLca", () => {
  it("matches a hand calculation for the example tee (climate)", () => {
    // Hand calc with sourced factors (roadmap step 1):
    // fabric = 0.18 / 0.85                                   = 0.21176 kg
    // fibre  = 0.21176 × (0.95×1.81 [TE 2014] + 0.05×24.6 [Carbonfact]) = 0.6246
    // spin+knit = 0.21176 × (3.14 [EDIPTEX] + 1.0 [placeholder]) kWh × 0.7054 [Ember IN 2024] = 0.6184
    // mat stage                                              = 1.2430
    // dye    = 0.21176 × 3.0 [placeholder]                   = 0.6353
    // make   = 1.2 kWh × 0.7054                              = 0.8465
    // trans  = 0.18/1000 × (300×.09752 + 14500×.01612 + 200×.09752) [DESNZ 2024] = 0.05085
    // pack   = 0.05
    // use    = 50 washes × 0.045 load × 0.6 kWh × 0.3838 [Ember US 2024] = 0.5181
    // eol    = 0.117×(0.95+0.0025) + 0.036×(0.095+0.115)     = 0.1190
    // total                                                  = 3.4628
    const r = calculateLca(EXAMPLE_TEE);
    expect(r.byStage.mat.cc).toBeCloseTo(1.243, 3);
    expect(r.byStage.dye.cc).toBeCloseTo(0.635, 2);
    expect(r.byStage.make.cc).toBeCloseTo(0.8465, 3);
    expect(r.byStage.trans.cc).toBeCloseTo(0.05085, 4);
    expect(r.byStage.use.cc).toBeCloseTo(0.5181, 3);
    expect(r.total.cc).toBeCloseTo(3.463, 2);
    expect(r.perWear.cc).toBeCloseTo(r.total.cc / 50, 6);
  });

  it("puts conventional cotton farming as the water hotspot", () => {
    const h = hotspots(calculateLca(EXAMPLE_TEE)).find((x) => x.category === "wu")!;
    expect(h.stage).toBe("mat");
    expect(h.share).toBeGreaterThan(0.7);
  });

  it("calibrates climate to a known LCA number without touching other categories", () => {
    const calc = calculateLca(EXAMPLE_TEE);
    const known = calculateLca({ ...EXAMPLE_TEE, inputMode: "known", knownCo2e: 7.5 });
    expect(known.total.cc).toBeCloseTo(7.5, 6);
    expect(known.inventory.total.water).toBeCloseTo(calc.inventory.total.water, 6);
  });

  it("normalises material percentages that do not sum to 100", () => {
    const a = calculateLca(EXAMPLE_TEE);
    const b = calculateLca({ ...EXAMPLE_TEE, materials: [{ material: "cotton", percent: 190 }, { material: "elast", percent: 10 }] });
    expect(b.total.cc).toBeCloseTo(a.total.cc, 6);
  });

  it("throws on an unknown country rather than silently using zero", () => {
    expect(() => calculateLca({ ...EXAMPLE_TEE, factoryCountry: "Atlantis" })).toThrow(/Atlantis/);
  });
});

describe("EF 3.1 categories and single score", () => {
  it("has 16 categories whose weights sum to 100%", () => {
    expect(EF_CATEGORIES).toHaveLength(16);
    expect(new Set(EF_CATEGORIES.map((c) => c.key)).size).toBe(16);
    expect(EF_CATEGORIES.reduce((a, c) => a + c.weight, 0)).toBeCloseTo(1, 6);
  });

  it("characterises inventory into EF units", () => {
    const i = characterise({ co2: 2, water: 1000, land: 1, eutro: 10, tox: 1, fossil: 30 });
    expect(i.cc).toBe(2);
    expect(i.ruf).toBe(30);
    expect(i.wu).toBeCloseTo(1 * CHAR.awareM3PerM3, 9);
    expect(i.lu).toBeCloseTo(CHAR.landPtPerM2a, 9);
    expect(i.euf).toBeCloseTo(0.01 * 0.3 * 0.326, 9);
    expect(i.eum).toBeCloseTo(0.01 * 0.7 / 0.42, 9);
  });

  it("single score is the sum of impact × normalisation × weight", () => {
    const r = calculateLca(EXAMPLE_TEE);
    const manual = EF_CATEGORIES.reduce((a, c) => a + r.perWear[c.key] * c.nf * c.weight, 0);
    expect(singleScore(r.perWear)).toBeCloseTo(manual, 15);
    // Climate alone: 0.06926 kg × 0.0001235 × 0.2106
    expect(weightedScores(r.perWear).cc).toBeCloseTo((3.4628 / 50) * 0.0001235 * 0.2106, 9);
  });

  it("keeps the legacy 6-indicator average as an option", () => {
    const before = calculateLca(EXAMPLE_TEE);
    const after = calculateLca(LEVERS.find((l) => l.id === "organic-cotton")!.apply(EXAMPLE_TEE));
    expect(impactCut(after, before, "average")).toBeCloseTo(averageCut(after, before), 9);
    expect(impactCut(after, before, "ef-single")).toBeCloseTo(singleScoreCut(after, before), 9);
    expect(impactCut(after, before)).toBeCloseTo(singleScoreCut(after, before), 9);
    // Organic cotton barely changes most categories, so the two metrics differ.
    expect(impactCut(after, before, "average")).not.toBeCloseTo(impactCut(after, before, "ef-single"), 1);
  });

  it("the impact metric setting changes what recommend optimises", () => {
    const ef = evaluateLevers(EXAMPLE_TEE, main.weights, { ...DEFAULT_SETTINGS, impactMetric: "ef-single" });
    const av = evaluateLevers(EXAMPLE_TEE, main.weights, { ...DEFAULT_SETTINGS, impactMetric: "average" });
    const id = "organic-cotton";
    expect(ef.find((e) => e.lever.id === id)!.impactCut).not.toBeCloseTo(av.find((e) => e.lever.id === id)!.impactCut, 1);
  });
});

describe("sources", () => {
  it("every material, dye, grid and transport factor has a source and year field", () => {
    for (const f of [...Object.values(MATERIALS), ...Object.values(DYE), ...Object.values(GRID), ...Object.values(TRANSPORT)]) {
      expect(typeof f.source).toBe("string");
      expect(f.source.length).toBeGreaterThan(0);
      expect(f).toHaveProperty("year");
      if (f.source !== PLACEHOLDER) expect(f.year).toBeGreaterThan(1970);
    }
  });

  it("lists the sources a product uses and flags placeholder categories", () => {
    const used = usedSources(EXAMPLE_TEE);
    expect(used.map((u) => u.id)).toEqual(expect.arrayContaining(["mat:cotton", "mat:elast", "grid:India", "trans:sea", "dye:conv"]));
    const ph = placeholderCategories(EXAMPLE_TEE);
    expect(ph.co2.map((u) => u.id)).toContain("dye:conv");
    expect(ph.co2.map((u) => u.id)).not.toContain("mat:cotton");
    expect(ph.land.map((u) => u.id)).toContain("mat:cotton");
  });
});

describe("levers", () => {
  it("never mutate the input product", () => {
    const snapshot = JSON.stringify(EXAMPLE_TEE);
    for (const l of LEVERS) if (l.applies(EXAMPLE_TEE)) l.apply(EXAMPLE_TEE);
    expect(JSON.stringify(EXAMPLE_TEE)).toBe(snapshot);
  });

  it("organic cotton cuts water by more than 40% per wear", () => {
    const l = LEVERS.find((x) => x.id === "organic-cotton")!;
    const before = calculateLca(EXAMPLE_TEE);
    const after = calculateLca(l.apply(EXAMPLE_TEE));
    expect(after.perWear.wu).toBeLessThan(before.perWear.wu * 0.6);
  });

  it("durability improves every category per wear", () => {
    const l = LEVERS.find((x) => x.id === "durability")!;
    const cuts = cutsPerWear(calculateLca(l.apply(EXAMPLE_TEE)), calculateLca(EXAMPLE_TEE));
    for (const v of Object.values(cuts)) expect(v).toBeGreaterThan(0);
    expect(averageCut(calculateLca(l.apply(EXAMPLE_TEE)), calculateLca(EXAMPLE_TEE))).toBeGreaterThan(15);
  });
});

describe("perceived value", () => {
  it("penalises price above the JND three times harder than below", () => {
    const below = scorePerceivedValue({ impactCut: 0, pricePct: 9, sacrifice: {}, benefit: {} }, main.weights, DEFAULT_SETTINGS);
    const above = scorePerceivedValue({ impactCut: 0, pricePct: 11, sacrifice: {}, benefit: {} }, main.weights, DEFAULT_SETTINGS);
    expect(below.sacrifice).toBeCloseTo(0.45, 6);
    expect(above.sacrifice).toBeCloseTo(1.65, 6);
  });

  it("caps the eco benefit at twice the claim threshold", () => {
    const s = scorePerceivedValue({ impactCut: 90, pricePct: 0, sacrifice: {}, benefit: {} }, main.weights, DEFAULT_SETTINGS);
    expect(s.benefit).toBeCloseTo(main.weights.eco * 2, 6);
  });

  it("produces an equation that shows every term", () => {
    const s = scorePerceivedValue({ impactCut: 20, pricePct: 5, sacrifice: { look: 1 }, benefit: { longevity: 2 } }, main.weights, DEFAULT_SETTINGS);
    const eq = equationText(s);
    expect(eq).toContain("eco claim");
    expect(eq).toContain("longevity");
    expect(eq).toContain("below JND");
    expect(eq).toContain("PV = PB − PS");
  });
});

describe("recommend", () => {
  it("ranks levers by perceived value, highest first", () => {
    const evs = evaluateLevers(EXAMPLE_TEE, main.weights, DEFAULT_SETTINGS);
    for (let i = 1; i < evs.length; i++) expect(evs[i - 1].score.value).toBeGreaterThanOrEqual(evs[i].score.value);
  });

  it("builds a bundle with positive value and a real impact cut", () => {
    const rec = recommend(EXAMPLE_TEE, main.weights, DEFAULT_SETTINGS)!;
    expect(rec).not.toBeNull();
    expect(rec.score.value).toBeGreaterThan(0);
    expect(rec.impactCut).toBeGreaterThan(0);
  });

  it("never combines conflicting dye levers", () => {
    for (const seg of SEGMENTS) {
      const rec = recommend(EXAMPLE_TEE, seg.weights, { priceJnd: 40, claimThreshold: 5 });
      const ids = rec?.levers.map((l) => l.id) ?? [];
      expect(ids.includes("low-impact-dye") && ids.includes("undyed")).toBe(false);
    }
  });

  it("only crosses the price JND when it records a justification", () => {
    const rec = recommend(EXAMPLE_TEE, main.weights, DEFAULT_SETTINGS)!;
    if (rec.pricePct > DEFAULT_SETTINGS.priceJnd) expect(rec.justifiedOverJnd.length).toBeGreaterThan(0);
  });
});

describe("critique loop", () => {
  it("applyObjections can lower an overstated benefit", () => {
    const out = applyObjections(LEVERS, [{ persona: "x", leverId: "paper-mailer", dimension: "feel", target: "benefit", delta: -0.5, reason: "" }]);
    expect(out.find((l) => l.id === "paper-mailer")!.benefit.feel).toBe(0);
    expect(out.find((l) => l.id === "paper-mailer")!.sacrifice.feel).toBeUndefined();
    expect(LEVERS.find((l) => l.id === "paper-mailer")!.benefit.feel).toBe(0.5);
  });

  it("applyObjections clamps scores to 0–3 and leaves other levers untouched", () => {
    const out = applyObjections(LEVERS, [{ persona: "x", leverId: "care-label", dimension: "convenience", delta: 9, reason: "" }]);
    expect(out.find((l) => l.id === "care-label")!.sacrifice.convenience).toBe(3);
    expect(out.find((l) => l.id === "organic-cotton")).toBe(LEVERS.find((l) => l.id === "organic-cotton"));
  });

  it("converges with the offline critic and logs every round", async () => {
    const product: Product = { ...EXAMPLE_TEE };
    const res = await runCritiqueLoop({
      product, segment: main, settings: DEFAULT_SETTINGS, critic: offlineCritic,
      equationOf: (r) => equationText(r.score), maxRounds: 5,
    });
    expect(res.rounds.length).toBeGreaterThan(0);
    expect(res.rounds.length).toBeLessThanOrEqual(5);
    expect(res.final).not.toBeNull();
    expect(["holds", "max-rounds"]).toContain(res.stoppedBecause);
  });

  it("stops after maxRounds when the critic never accepts", async () => {
    const res = await runCritiqueLoop({
      product: EXAMPLE_TEE, segment: main, settings: DEFAULT_SETTINGS, maxRounds: 2,
      equationOf: (r) => equationText(r.score),
      critic: async (req) => ({ verdict: "revise", summary: "no", objections: [{ persona: "p", leverId: req.bundle[0].id, dimension: "quality", delta: 0.1, reason: "r" }] }),
    });
    expect(res.rounds).toHaveLength(2);
    expect(res.stoppedBecause).toBe("max-rounds");
  });

  const eq = (r: { score: Parameters<typeof equationText>[0] }) => equationText(r.score);
  const holds: Critic = async () => ({ verdict: "holds", summary: "", objections: [] });

  it(`needs the design to hold for ${HOLD_ROUNDS} rounds in a row`, async () => {
    const res = await runCritiqueLoop({ product: EXAMPLE_TEE, segment: main, settings: DEFAULT_SETTINGS, critic: holds, equationOf: eq, maxRounds: 6 });
    expect(res.rounds).toHaveLength(2);
    expect(res.stoppedBecause).toBe("holds");

    // A revise round resets the streak.
    let n = 0;
    const flaky: Critic = async (req) => (++n === 2
      ? { verdict: "revise", summary: "", objections: [{ persona: "p", leverId: req.bundle[0].id, dimension: "quality", delta: 0.1, reason: "" }] }
      : { verdict: "holds", summary: "", objections: [] });
    const res2 = await runCritiqueLoop({ product: EXAMPLE_TEE, segment: main, settings: DEFAULT_SETTINGS, critic: flaky, equationOf: eq, maxRounds: 6 });
    expect(res2.rounds.map((r) => r.holds)).toEqual([true, false, true, true]);
  });

  it("lets only business personas veto, and removes vetoed levers", async () => {
    const personas = personasFor("main");
    const biz = personas.find((p) => p.kind === "business")!;
    let first = true;
    const critic: Critic = async (req) => {
      if (!first) return { verdict: "holds", summary: "", objections: [] };
      first = false;
      const id = req.bundle[0].id;
      return { verdict: "revise", summary: "", objections: [], vetoes: [{ persona: "Busy parent", leverId: "organic-cotton", reason: "x" }, { persona: biz.name, leverId: id, reason: "capacity" }] };
    };
    const res = await runCritiqueLoop({ product: EXAMPLE_TEE, segment: main, settings: DEFAULT_SETTINGS, critic, equationOf: eq, personas });
    const vetoedId = res.rounds[0].bundleIds[0];
    expect(res.vetoed).toEqual([vetoedId]);
    expect(res.rounds[0].applied.vetoed).toEqual([vetoedId]);
    for (const r of res.rounds.slice(1)) expect(r.bundleIds).not.toContain(vetoedId);
    expect(res.final?.levers.map((l) => l.id)).not.toContain(vetoedId);
  });

  it("builds proposed variants, runs a real LCA on them, and rejects out-of-range ones", async () => {
    let first = true;
    const critic: Critic = async () => {
      if (!first) return { verdict: "holds", summary: "", objections: [] };
      first = false;
      return { verdict: "revise", summary: "", objections: [], variants: [
        { persona: "p", baseLeverId: "durability", amount: 20, reason: "" },
        { persona: "p", baseLeverId: "durability", amount: 500, reason: "" },
        { persona: "p", baseLeverId: "teleport", amount: 1, reason: "" },
      ] };
    };
    const res = await runCritiqueLoop({ product: EXAMPLE_TEE, segment: main, settings: DEFAULT_SETTINGS, critic, equationOf: eq });
    expect(res.rounds[0].applied.addedVariants).toEqual(["durability@20"]);
    expect(res.rounds[0].applied.rejectedVariants).toHaveLength(2);
    const v = res.adjustedLevers.find((l) => l.id === "durability@20")!;
    const ev = evaluateLevers(EXAMPLE_TEE, main.weights, DEFAULT_SETTINGS, [v])[0];
    expect(ev.result.wears).toBe(60);
    expect(ev.impactCut).toBeGreaterThan(0);
    expect(ev.impactCut).toBeLessThan(evaluateLevers(EXAMPLE_TEE, main.weights, DEFAULT_SETTINGS, [LEVERS.find((l) => l.id === "durability")!])[0].impactCut);
  });

  it("produces a downloadable JSON log of every round", async () => {
    const personas = personasFor("cheap");
    const cheap = SEGMENTS.find((s) => s.id === "cheap")!;
    const res = await runCritiqueLoop({ product: EXAMPLE_TEE, segment: cheap, settings: DEFAULT_SETTINGS, critic: offlineCritic, equationOf: eq, personas, maxRounds: 6 });
    const log = JSON.parse(JSON.stringify(loopLog(res, { product: EXAMPLE_TEE, segment: cheap, settings: DEFAULT_SETTINGS, personas, critic: "offline" })));
    expect(log.rounds).toHaveLength(res.rounds.length);
    expect(log.rounds[0].equation).toContain("PV = PB − PS");
    expect(log.personas.map((p: { id: string }) => p.id)).toContain("biz-sourcing");
    expect(log.note).toMatch(/not verified/);
  });
});

describe("lever variants", () => {
  it("default amounts reproduce the original levers", () => {
    for (const [id, amt] of [["organic-cotton", 100], ["recycled-cotton-blend", 30], ["halve-elastane", 50], ["durability", 40]] as const) {
      const orig = LEVERS.find((l) => l.id === id)!;
      const v = buildVariant(id, amt)!;
      expect(v.id).toBe(id);
      expect(JSON.stringify(v.apply(EXAMPLE_TEE))).toBe(JSON.stringify(orig.apply(EXAMPLE_TEE)));
      expect(v.pricePct).toBe(orig.pricePct);
    }
  });

  it("never mutate their input and stay within range", () => {
    const snapshot = JSON.stringify(EXAMPLE_TEE);
    for (const v of VARIANTS) for (const a of [v.min, (v.min + v.max) / 2, v.max]) buildVariant(v.baseId, a)!.apply(EXAMPLE_TEE);
    expect(JSON.stringify(EXAMPLE_TEE)).toBe(snapshot);
    expect(buildVariant("durability", 5)).toBeNull();
    expect(buildVariant("nope", 20)).toBeNull();
  });

  it("variants of the same lever conflict, so a bundle never stacks them", () => {
    expect(conflicts("recycled-cotton-blend", "recycled-cotton-blend@15")).toBe(true);
    expect(conflicts("low-impact-dye", "undyed")).toBe(true);
    expect(conflicts("durability@20", "organic-cotton")).toBe(false);
  });

  it("every customer persona belongs to a segment and there is a business persona", () => {
    for (const p of PERSONAS) if (p.kind === "customer") expect(SEGMENTS.map((s) => s.id)).toContain(p.segmentId);
    expect(PERSONAS.some((p) => p.kind === "business")).toBe(true);
  });
});
