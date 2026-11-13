import { DEFAULT_SETTINGS, SEGMENTS } from "../data/segments.js";
import { EXAMPLE_TEE } from "../data/example.js";
import { EXAMPLE_SNEAKER } from "../data/exampleShoe.js";
import { applyEdits, ideaToLever } from "./edits.js";
import type { ApparelProduct, FootwearProduct } from "./types.js";
import { calculateLca } from "./lca.js";
import { evaluateLevers, recommend } from "./recommend.js";
import { LEVERS } from "./levers.js";
import { validateBrainstorm } from "../../server/brainstorm.js";

const main = SEGMENTS.find((s) => s.id === "main")!;
const good = {
  name: "Hemp-cotton jersey", note: "Swap 20% of the cotton for hemp.",
  edits: [{ op: "swapMaterial", from: "cotton", to: "hemp", sharePct: 20 }, { op: "setCuttingWaste", pct: 10 }],
  pricePct: 4, sacrifice: { feel: 1 }, benefit: { eco: 0.5 },
};

describe("AI ideas as product edits", () => {
  it("turns a valid idea into a lever that runs through the real LCA", () => {
    const c = ideaToLever(good, EXAMPLE_TEE);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.lever.id).toBe("ai:hemp-cotton-jersey");
    const q = c.lever.apply(EXAMPLE_TEE) as ApparelProduct;
    expect(q.materials).toEqual([{ material: "cotton", percent: 76 }, { material: "elast", percent: 5 }, { material: "hemp", percent: 19 }]);
    expect(q.cuttingWaste).toBe(0.1);
    const ev = evaluateLevers(EXAMPLE_TEE, main.weights, DEFAULT_SETTINGS, [c.lever])[0];
    expect(ev.result.total.cc).toBeCloseTo(calculateLca(q).total.cc, 9);
    expect(ev.impactCut).toBeGreaterThan(0);
  });

  it("material shares refer to the original blend, so split swaps add up", () => {
    const q = applyEdits(EXAMPLE_TEE, [
      { op: "swapMaterial", from: "cotton", to: "ocotton", sharePct: 70 },
      { op: "swapMaterial", from: "cotton", to: "rcotton", sharePct: 30 },
    ]) as ApparelProduct;
    expect(q.materials.find((m) => m.material === "cotton")).toBeUndefined();
    expect(q.materials.find((m) => m.material === "ocotton")!.percent).toBeCloseTo(66.5, 9);
    expect(q.materials.find((m) => m.material === "rcotton")!.percent).toBeCloseTo(28.5, 9);
  });

  it("never mutates the input product", () => {
    const snap = JSON.stringify(EXAMPLE_TEE);
    applyEdits(EXAMPLE_TEE, good.edits as never);
    const c = ideaToLever(good, EXAMPLE_TEE);
    if (c.ok) c.lever.apply(EXAMPLE_TEE);
    expect(JSON.stringify(EXAMPLE_TEE)).toBe(snap);
  });

  it.each([
    [{ ...good, edits: [] }, /can't be expressed/],
    [{ ...good, edits: [{ op: "addTakeBackScheme" }] }, /unknown edit/],
    [{ ...good, edits: [{ op: "swapMaterial", from: "poly", to: "rpet", sharePct: 50 }] }, /no Polyester/],
    [{ ...good, edits: [{ op: "swapMaterial", from: "cotton", to: "bamboo", sharePct: 50 }] }, /not in the factor database/],
    [{ ...good, edits: [{ op: "setFactoryCountry", country: "Atlantis" }] }, /no grid data/],
    [{ ...good, edits: [{ op: "replaceTransportMode", from: "air", to: "sea" }] }, /no air leg/],
    [{ ...good, edits: [{ op: "setDye", dye: "conv" }] }, /already/],
    [{ ...good, pricePct: 200 }, /pricePct/],
    [{ ...good, sacrifice: { vibes: 2 } }, /unknown dimension/],
    [{ ...good, sacrifice: { feel: 9 } }, /0–3/],
    [{ ...good, name: "" }, /missing name/],
  ])("rejects invalid ideas with a reason (%#)", (idea, why) => {
    const c = ideaToLever(idea, EXAMPLE_TEE);
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.reason).toMatch(why);
  });

  it("only allows each category's own edit operations", () => {
    expect(ideaToLever({ ...good, edits: [{ op: "setAdhesive", type: "water" }] }, EXAMPLE_TEE)).toMatchObject({ ok: false, reason: '"setAdhesive" does not apply to apparel' });
    expect(ideaToLever({ ...good, edits: [{ op: "setDye", dye: "low" }] }, EXAMPLE_SNEAKER)).toMatchObject({ ok: false, reason: '"setDye" does not apply to footwear' });
    const shoe = ideaToLever({
      name: "Recycled sole + water-based glue", note: "", pricePct: 2, sacrifice: { quality: 0.5 }, benefit: {},
      edits: [{ op: "swapSoleMaterial", from: "srubber", to: "rrubber", sharePct: 40 }, { op: "setAdhesive", type: "water" }, { op: "scaleAssemblyKwh", pct: -10 }],
    }, EXAMPLE_SNEAKER);
    expect(shoe.ok).toBe(true);
    if (!shoe.ok) return;
    const q = shoe.lever.apply(EXAMPLE_SNEAKER) as FootwearProduct;
    expect(q.sole.materials.find((m) => m.material === "rrubber")!.percent).toBeCloseTo(22, 9);
    expect(q.adhesive.type).toBe("water");
    expect(q.assemblyKwh).toBeCloseTo(15.3, 9);
    expect(shoe.lever.applies(EXAMPLE_TEE)).toBe(false);
  });

  it("AI levers can join a recommended bundle like any other lever", () => {
    const c = ideaToLever({ ...good, pricePct: 0, sacrifice: {} }, EXAMPLE_TEE);
    if (!c.ok) throw new Error(c.reason);
    const rec = recommend(EXAMPLE_TEE, main.weights, DEFAULT_SETTINGS, [...LEVERS, c.lever])!;
    expect(rec.levers.map((l) => l.id)).toContain(c.lever.id);
  });

  it("server validation splits accepted, rejected, duplicate and unexpressible ideas", () => {
    const out = validateBrainstorm({
      ideas: [good, { ...good }, { ...good, name: "Bad", edits: [{ op: "nope" }] }],
      unexpressible: [{ name: "Take-back scheme", why: "a service, not a product property" }],
    }, EXAMPLE_TEE, LEVERS);
    expect(out.accepted).toHaveLength(1);
    expect(out.rejected.map((r) => r.reason)).toEqual([
      "duplicate of an existing lever", 'unknown edit "nope"', "can't be expressed as product edits: a service, not a product property",
    ]);
  });
});
