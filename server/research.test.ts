import { validate } from "./claudeCritic.js";
import { EXAMPLE_TEE } from "../src/data/example.js";
import { DEFAULT_SETTINGS, SEGMENTS } from "../src/data/segments.js";
import { buildRequest, startLoop } from "../src/lib/critiqueLoop.js";
import { LEVERS } from "../src/lib/levers.js";

const main = SEGMENTS.find((s) => s.id === "main")!;
import { validateProposal } from "./research/propose.js";
import { buildBm25, chunkPages } from "../src/lib/retrieval.js";

const hits = buildBm25(chunkPages([
  { file: "w.pdf", title: "Price thresholds", page: 3, text: "Consumers rarely notice a price increase below eight percent in apparel categories." },
])).search("price increase");

describe("Claude output validation", () => {
  const t = { kind: "threshold" as const, key: "priceJnd" as const, current: 10 };

  it("accepts a proposal whose quote appears in the cited passage", () => {
    const p = validateProposal({ value: 8, passage: 1, quote: "rarely notice a price increase below eight percent", reasoning: "r" }, hits, t);
    expect(p?.citation).toMatchObject({ paper: "Price thresholds", page: 3, value: 8 });
  });

  it("rejects invented quotes, missing passages and out-of-range values", () => {
    expect(validateProposal({ value: 8, passage: 1, quote: "a quote that is not in the paper", reasoning: "" }, hits, t)).toBeNull();
    expect(validateProposal({ value: 8, passage: 5, quote: "rarely notice", reasoning: "" }, hits, t)).toBeNull();
    expect(validateProposal({ value: 90, passage: 1, quote: "rarely notice", reasoning: "" }, hits, t)).toBeNull();
    expect(validateProposal({ value: null }, hits, t)).toBeNull();
  });

  it("the critic validator keeps only known roles, levers, rows, in-range values and real citations", () => {
    const req = buildRequest(startLoop({ product: EXAMPLE_TEE, segment: main, settings: DEFAULT_SETTINGS, pool: LEVERS }));
    const lever = req.design.levers[0].id;
    const out = validate({
      summary: "s",
      panel: [
        { role: "price", verdict: "reject", objection: "too dear", row: "price", citation: { paper: "Price thresholds", page: 3 },
          behaviour: { key: "customerLoss", value: 0.1, confidence: "low", reason: "r" } },
        { role: "price", verdict: "accept", objection: "duplicate role is dropped" },
        { role: "loyalist", verdict: "accept-tradeoff", objection: "", leverId: lever, tradeoff: "t", adjustment: { dimension: "feel", target: "sacrifice", delta: 9 },
          citation: { paper: "Invented", page: 1 } },
        { role: "eco-intender", verdict: "maybe", objection: "invalid verdict is dropped" },
        { role: "intern", verdict: "reject", objection: "unknown role is dropped" },
        { role: "convenience", verdict: "reject", objection: "x", leverId: "not-in-design", behaviour: { key: "careCompliance", value: 7, confidence: "high", reason: "" } },
      ],
      revision: { kind: "variant", baseLeverId: "durability", amount: 20, reason: "smaller" },
      nextTest: "survey",
    }, req, hits);
    expect(out.panel.map((p) => p.role)).toEqual(["price", "loyalist", "convenience"]);
    expect(out.panel[0].citation).toEqual({ paper: "Price thresholds", page: 3 });
    expect(out.panel[0].behaviour?.key).toBe("customerLoss");
    expect(out.panel[1].adjustment?.delta).toBe(2);
    expect(out.panel[1].citation).toBeUndefined();
    expect(out.panel[2].leverId).toBeUndefined();
    expect(out.panel[2].behaviour).toBeUndefined();
    expect(out.revision).toMatchObject({ kind: "variant", baseLeverId: "durability", amount: 20 });
    expect(out.nextTest).toBe("survey");
  });
});
