// Tests for the critique loop against .claude/skills/redesign-critique-loop/SKILL.md, using mock critics.

import { EXAMPLE_TEE } from "../data/example.js";
import { EXAMPLE_SNEAKER } from "../data/exampleShoe.js";
import type { RoleId } from "../data/personas.js";
import { DEFAULT_SETTINGS, SEGMENTS } from "../data/segments.js";
import { leversFor } from "./categories/index.js";
import { ASSUMED_JND, buildChangeTable, jndCheck, NO_DATA } from "./changeTable.js";
import {
  type Critic, type CritiqueResponse, critiqueRound, decide, DEFAULT_ROUND_LIMIT, effectiveVerdict, evaluate, finalOutput,
  type LoopState, loopLog, offlineCritic, type PanelEntry, runAuto, startLoop,
} from "./critiqueLoop.js";
import { evaluateDesign } from "./design.js";
import { calculateLca } from "./lca.js";
import { LEVERS } from "./levers.js";

const main = SEGMENTS.find((s) => s.id === "main")!;
const ROLES: RoleId[] = ["price", "convenience", "loyalist", "eco-intender", "business"];

/** A panel where every role gives `verdict`, except the overrides. */
function panel(verdict: PanelEntry["verdict"], over: Partial<Record<RoleId, Partial<PanelEntry>>> = {}): PanelEntry[] {
  return ROLES.map((role) => ({ role, persona: role, verdict, objection: verdict === "reject" ? "no" : "", ...over[role] }));
}
const respond = (p: PanelEntry[], revision: CritiqueResponse["revision"] = { kind: "none", reason: "" }): CritiqueResponse => ({ summary: "", panel: p, revision });
/** A critic that plays back a script, one response per round. */
const script = (...rs: CritiqueResponse[]): Critic => { let i = 0; return async () => rs[Math.min(i++, rs.length - 1)]; };

const start = (over: Partial<Parameters<typeof startLoop>[0]> = {}) =>
  startLoop({ product: EXAMPLE_TEE, segment: main, settings: DEFAULT_SETTINGS, pool: LEVERS, ...over });

describe("critique loop: setup", () => {
  it("starts on the recommended bundle with the five roles adapted to the product", () => {
    const s = start();
    expect(s.design.leverIds).toEqual(["durability"]);
    expect(s.personas.map((p) => p.role)).toEqual(ROLES);
    expect(s.personas.map((p) => p.name)).toEqual(["Price-sensitive regular", "Convenience-first user", "Habit-driven loyalist", "Lapsed eco-intender", "Business-side critic"]);
    expect(s.personas[0].profile).toMatch(/fast-fashion/);
    expect(s.roundLimit).toBe(DEFAULT_ROUND_LIMIT);
    expect(DEFAULT_ROUND_LIMIT).toBe(5);
  });

  it("'not worth it' is a valid outcome when nothing adds value", () => {
    const s = start({ settings: { ...DEFAULT_SETTINGS, priceJnd: 1, claimThreshold: 60 }, pool: LEVERS.filter((l) => l.id === "undyed") });
    expect(s.status).toBe("not-worth-it");
    expect(finalOutput(s).recommendation).toMatch(/Not worth it/);
  });
});

describe("change table (JND, Weber's law)", () => {
  it("compares % change from this product's own baseline to the threshold, and marks missing research", () => {
    const s = start({ design: { leverIds: ["durability"], priceOffsetPct: 5 } });
    const rows = evaluate(s).changeTable;
    const price = rows.find((r) => r.key === "price")!;
    expect(price.changePct).toBeCloseTo(15, 9);
    expect(price.baseline).toBe("$38.00");
    expect(price.redesign).toBe("$43.70");
    expect(price.direction).toBe("sacrifice");
    expect(price.status).toBe("over");
    expect(price.source).toBe(NO_DATA);
    const wears = rows.find((r) => r.key === "wears")!;
    expect(wears).toMatchObject({ baseline: "50", redesign: "70", direction: "benefit", threshold: ASSUMED_JND.wears, status: "over", assumed: true });
    expect(rows.find((r) => r.key === "durability:benefit:longevity")).toMatchObject({ direction: "benefit", status: "over", source: NO_DATA });
  });

  it("uses a saved citation as the threshold source", () => {
    const s = start({ citations: { levers: {}, thresholds: { priceJnd: { paper: "Weber in pricing", page: 4, value: 10 } } } });
    expect(evaluate(s).changeTable.find((r) => r.key === "price")!.source).toBe("Weber in pricing, p. 4");
  });

  it("JND rule: an over-JND sacrifice needs an over-JND benefit and positive value", () => {
    const base = calculateLca(EXAMPLE_TEE);
    const rows = buildChangeTable({ product: EXAMPLE_TEE, redesign: EXAMPLE_TEE, levers: [], pricePct: 15, impactCut: 5, base, result: base, settings: DEFAULT_SETTINGS, unit: "garment" });
    expect(jndCheck(rows, { benefit: 0, sacrifice: 1, value: -1, benefitTerms: [], sacrificeTerms: [] }).ok).toBe(false);
    const rows2 = buildChangeTable({ product: EXAMPLE_TEE, redesign: EXAMPLE_TEE, levers: [], pricePct: 15, impactCut: 40, base, result: base, settings: DEFAULT_SETTINGS, unit: "garment" });
    expect(jndCheck(rows2, { benefit: 2, sacrifice: 1, value: 1, benefitTerms: [], sacrificeTerms: [] }).ok).toBe(true);
    expect(jndCheck(rows2, { benefit: 1, sacrifice: 2, value: -1, benefitTerms: [], sacrificeTerms: [] }).ok).toBe(false);
  });
});

describe("critique loop: honesty rules (mock critic)", () => {
  it("no conceding: a Reject can't turn into Accept without a design change", async () => {
    const critic = script(
      respond(panel("accept", { loyalist: { verdict: "reject", objection: "feels different" } })),
      respond(panel("accept")), // persuaded by nothing: same design
      respond(panel("accept")),
    );
    let s = await critiqueRound(start(), critic);
    s = decide(s, { revision: "reject", counter: "But it's more durable!" });
    expect(s.status).toBe("ready");
    s = await critiqueRound(s, critic);
    const loyalist = s.rounds[1].panel.find((p) => p.role === "loyalist")!;
    expect(loyalist.verdict).toBe("reject");
    expect(loyalist.enforced).toMatch(/No conceding/);
    expect(loyalist.objection).toBe("feels different");
    s = decide(s, { revision: "reject" });
    expect(s.status).not.toBe("satisfied");
  });

  it("a design change lets a persona accept", async () => {
    const critic = script(
      respond(panel("accept", { loyalist: { verdict: "reject" } }), { kind: "variant", baseLeverId: "durability", amount: 20, reason: "smaller" }),
      respond(panel("accept")),
    );
    let s = await critiqueRound(start(), critic);
    s = decide(s, { revision: "accept" });
    expect(s.design.leverIds).toEqual(["durability@20"]);
    s = await critiqueRound(s, critic);
    expect(s.rounds[1].panel.every((p) => !p.enforced)).toBe(true);
    s = decide(s, { revision: "accept" });
    expect(s.status).toBe("satisfied");
    expect(finalOutput(s).decisionTrail[1].verdictChanges).toEqual([{ persona: "Habit-driven loyalist", from: "reject", to: "accept" }]);
  });

  it("the user can overrule a persona; it counts as Accept and is logged as unresolved", async () => {
    const critic = script(respond(panel("accept", { business: { verdict: "reject", objection: "margin" } })));
    let s = await critiqueRound(start(), critic);
    s = decide(s, { revision: "reject", overrules: [{ role: "business", reason: "Margin is fine at launch" }] });
    expect(s.status).toBe("satisfied");
    expect(effectiveVerdict(s.rounds[0].panel.find((p) => p.role === "business")!)).toBe("accept");
    expect(finalOutput(s).unresolved.overrules[0]).toMatch(/Business-side critic overruled \(Margin is fine at launch\)/);
  });

  it("no softening: later corrections that flatter an unchanged design are dropped", async () => {
    const critic = script(
      respond(panel("accept-tradeoff", { loyalist: { leverId: "durability", adjustment: { dimension: "feel", target: "sacrifice", delta: 1 } } })),
      respond(panel("accept-tradeoff", { loyalist: { leverId: "durability", adjustment: { dimension: "feel", target: "sacrifice", delta: -1 } } })),
    );
    let s = await critiqueRound(start(), critic);
    s = decide(s, { revision: "reject", counter: "keep going" });
    // Accept-tradeoff with no rejections would be satisfied; force a second round to test softening.
    if (s.status === "satisfied") s = { ...s, status: "ready" } as LoopState;
    s = await critiqueRound(s, critic);
    const loyalist = s.rounds[1].panel.find((p) => p.role === "loyalist")!;
    expect(loyalist.adjustment).toBeUndefined();
    expect(loyalist.enforced).toMatch(/No softening/);
    expect(s.pool.find((l) => l.id === "durability")!.sacrifice.feel).toBe(1);
  });

  it("a missing verdict counts as Reject", async () => {
    let s = await critiqueRound(start(), script(respond(panel("accept").filter((p) => p.role !== "eco-intender"))));
    const e = s.rounds[0].panel.find((p) => p.role === "eco-intender")!;
    expect(e.verdict).toBe("reject");
    expect(e.enforced).toMatch(/No verdict returned/);
    s = decide(s, { revision: "reject" });
    expect(s.status).toBe("ready");
  });

  it("an over-JND sacrifice blocks 'satisfied' even when every persona accepts", async () => {
    // Price +25% (over the 10% JND) on a lever whose benefits don't outweigh it.
    const s0 = start({ design: { leverIds: ["paper-mailer"], priceOffsetPct: 24.5 }, roundLimit: 2 });
    let s = await critiqueRound(s0, script(respond(panel("accept"))));
    s = decide(s, { revision: "reject" });
    expect(s.status).toBe("ready");
    expect(s.statusReason).toMatch(/JND rule fails/);
    s = decide(await critiqueRound(s, script(respond(panel("accept")))), { revision: "reject" });
    expect(s.status).toBe("round-limit");
    const f = finalOutput(s);
    expect(f.recommendation).toMatch(/Not worth it/);
    expect(f.unresolved.jnd).toMatch(/Price/);
  });

  it("revisions must change the design and stay in range", async () => {
    let s = await critiqueRound(start(), script(respond(panel("reject"), { kind: "variant", baseLeverId: "durability", amount: 500, reason: "" })));
    expect(s.rounds[0].revisionValid).toBe(false);
    expect(s.rounds[0].revisionNote).toMatch(/10–80/);
    s = decide(s, { revision: "accept" });
    expect(s.design.leverIds).toEqual(["durability"]);

    const s2 = await critiqueRound(start(), script(respond(panel("reject"), { kind: "variant", baseLeverId: "durability", amount: 40, reason: "" })));
    expect(s2.rounds[0].revisionNote).toMatch(/would not change anything/);
  });

  it("variant revisions are built and evaluated with a real LCA", async () => {
    let s = await critiqueRound(start(), script(respond(panel("reject"), { kind: "variant", baseLeverId: "durability", amount: 20, reason: "" })));
    s = decide(s, { revision: "accept" });
    const ev = evaluate(s);
    expect(ev.product.expectedWears).toBe(60);
    expect(ev.result.total.cc).toBeCloseTo(calculateLca(ev.product).total.cc, 9);
  });

  it("removing every lever ends as 'not worth it'", async () => {
    let s = await critiqueRound(start(), script(respond(panel("reject"), { kind: "remove", leverId: "durability", reason: "" })));
    s = decide(s, { revision: "accept" });
    expect(s.status).toBe("not-worth-it");
  });

  it("stops at the round limit and presents unresolved objections", async () => {
    const s = await runAuto(start({ roundLimit: 3 }), script(respond(panel("reject", { price: { verdict: "reject", objection: "too dear" } }))));
    expect(s.rounds).toHaveLength(3);
    expect(s.status).toBe("round-limit");
    expect(finalOutput(s).unresolved.rejects.map((r) => r.persona)).toContain("Price-sensitive regular");
  });

  it("at the round limit the last revision is not applied: the final output stays on the judged design", async () => {
    const s = await runAuto(start({ roundLimit: 1 }), script(respond(panel("reject"), { kind: "variant", baseLeverId: "durability", amount: 20, reason: "" })));
    expect(s.status).toBe("round-limit");
    expect(s.design.leverIds).toEqual(["durability"]);
    const f = finalOutput(s);
    expect(f.finalRedesign.levers).toEqual(["Durability upgrade"]);
    expect(f.unresolved.notEvaluated).toMatch(/not applied/);
  });

  it("the user can change direction", async () => {
    let s = await critiqueRound(start(), script(respond(panel("reject"))));
    s = decide(s, { revision: "reject", direction: { leverIds: ["organic-cotton", "paper-mailer"], priceOffsetPct: -2 } });
    expect(s.design).toEqual({ leverIds: ["organic-cotton", "paper-mailer"], priceOffsetPct: -2 });
    expect(s.rounds[0].decision?.designChanged).toBe(true);
  });

  it("stop ends the loop", async () => {
    const s = decide(await critiqueRound(start(), script(respond(panel("reject")))), { revision: "reject", stop: true });
    expect(s.status).toBe("stopped");
  });
});

describe("behaviour parameters feed the LCA", () => {
  it("care-label compliance blends the use phase between new and old habits", () => {
    const pool = LEVERS;
    const design = { leverIds: ["care-label"], priceOffsetPct: 0 };
    const full = evaluateDesign({ product: EXAMPLE_TEE, design, pool, weights: main.weights, settings: DEFAULT_SETTINGS });
    const part = evaluateDesign({ product: EXAMPLE_TEE, design, pool, weights: main.weights, settings: DEFAULT_SETTINGS,
      behaviour: [{ key: "careCompliance", value: 0.35, confidence: "low", reason: "", persona: "x", round: 1 }] });
    const base = calculateLca(EXAMPLE_TEE);
    expect(part.result.byStage.use.cc).toBeCloseTo(0.35 * full.result.byStage.use.cc + 0.65 * base.byStage.use.cc, 9);
    expect(part.impactCut).toBeLessThan(full.impactCut);
    expect(part.behaviourNotes[0]).toMatch(/35% follow/);
  });

  it("wears realised scales the redesign's wears", () => {
    const ev = evaluateDesign({ product: EXAMPLE_TEE, design: { leverIds: ["durability"], priceOffsetPct: 0 }, pool: LEVERS, weights: main.weights, settings: DEFAULT_SETTINGS,
      behaviour: [{ key: "wearsRealised", value: 0.85, confidence: "medium", reason: "", persona: "x", round: 1 }] });
    expect(ev.result.wears).toBe(67); // 50 + 0.85 × 20 extra wears
    expect(ev.changeTable.find((r) => r.key === "wears")!.redesign).toBe("67");
  });

  it("estimates from the panel are recorded, range-checked and fed back", async () => {
    const critic = script(respond(panel("accept-tradeoff", {
      "eco-intender": { behaviour: { key: "wearsRealised", value: 0.85, confidence: "medium", reason: "replaced on trend" } },
      price: { behaviour: { key: "adoption", value: 4, confidence: "high", reason: "out of range" } },
    })));
    const s = decide(await critiqueRound(start(), critic), { revision: "reject" });
    expect(s.behaviour.map((b) => b.key)).toEqual(["wearsRealised"]);
    expect(evaluate(s).result.wears).toBe(67);
    expect(finalOutput(s).behaviour[0]).toMatchObject({ key: "wearsRealised", feedsLca: true, confidence: "medium" });
  });

  it("an accepted redesign that no longer cuts impact is 'not worth it', not satisfied", async () => {
    // Customers use none of the extra wears: the heavier tee now has a higher impact per wear.
    const critic = script(respond(panel("accept", { "eco-intender": { behaviour: { key: "wearsRealised", value: 0, confidence: "medium", reason: "replaced on trend" } } })));
    const s = decide(await critiqueRound(start(), critic), { revision: "reject" });
    expect(evaluate(s).impactCut).toBeLessThan(0);
    expect(s.status).toBe("not-worth-it");
    expect(s.statusReason).toMatch(/no longer cuts impact/);
    expect(finalOutput(s).recommendation).toMatch(/Not worth it/);
  });

  it("care-label compliance is ignored for footwear", async () => {
    const s0 = startLoop({ product: EXAMPLE_SNEAKER, segment: main, settings: DEFAULT_SETTINGS, pool: leversFor(EXAMPLE_SNEAKER) });
    const s = decide(await critiqueRound(s0, script(respond(panel("accept", { convenience: { behaviour: { key: "careCompliance", value: 0.3, confidence: "low", reason: "" } } })))), { revision: "reject" });
    expect(s.behaviour).toEqual([]);
  });
});

describe("final output (the skill's seven parts)", () => {
  it("offline automatic run on the tee is satisfied and produces every part", async () => {
    const eco = SEGMENTS.find((x) => x.id === "eco")!;
    const s = await runAuto(start({ segment: eco }), offlineCritic);
    expect(s.status).toBe("satisfied");
    const f = finalOutput(s);
    expect(f.finalRedesign.levers.length).toBeGreaterThan(0);
    expect(f.changeTable.length).toBeGreaterThan(0);
    expect(f.behaviour.length).toBeGreaterThan(0);
    expect(f.valueEquation.equation).toContain("PV = PB − PS");
    expect(Object.keys(f.valueEquation.weights)).toContain("price");
    expect(f.decisionTrail.length).toBe(s.rounds.length);
    expect(f.unresolved.assumptions.some((a) => /assumption/.test(a))).toBe(true);
    expect(f.nextTest.length).toBeGreaterThan(20);
    // Price was over the JND in round 1 and the panel absorbed it.
    expect(s.rounds[0].revision.kind).toBe("price");
    expect(s.design.priceOffsetPct).toBeLessThan(0);
  });

  it("every adjusted sacrifice term traces back to the decision trail", async () => {
    const critic = script(
      respond(panel("accept", { loyalist: { verdict: "reject", leverId: "durability", adjustment: { dimension: "feel", target: "sacrifice", delta: 1 } } }), { kind: "price", pct: -1, reason: "" }),
      respond(panel("accept")),
    );
    let s = decide(await critiqueRound(start(), critic), { revision: "accept" });
    s = decide(await critiqueRound(s, critic), { revision: "accept" });
    const t = finalOutput(s).valueEquation.trace.find((x) => x.term === "feel")!;
    expect(t.adjustedBy).toEqual(["Round 1: Habit-driven loyalist +1 sacrifice on Durability upgrade"]);
  });

  it("the log is plain JSON", async () => {
    const s = await runAuto(start(), offlineCritic);
    const log = loopLog(s, { critic: "offline", mode: "auto" });
    expect(JSON.parse(JSON.stringify(log)).final.outcome).toBe(s.status);
    expect(log.note).toMatch(/not verified/);
  });
});
