import { validate } from "./claudeCritic";
import { validateProposal } from "./research/propose";
import { buildBm25, chunkPages } from "../src/lib/retrieval";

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

  it("the critic keeps only citations that point at a retrieved passage", () => {
    const out = validate({
      verdict: "revise", summary: "s",
      objections: [
        { persona: "a", leverId: "x", dimension: "price", delta: 1, reason: "r", citation: { paper: "Price thresholds", page: 3 } },
        { persona: "b", leverId: "x", dimension: "price", delta: 1, reason: "r", citation: { paper: "Invented", page: 1 } },
      ],
    }, new Set(["x"]), hits);
    expect(out.objections[0].citation).toEqual({ paper: "Price thresholds", page: 3 });
    expect(out.objections[1].citation).toBeUndefined();
  });

  it("the critic accepts vetoes only from business personas and variants only within range", () => {
    const personas = [{ id: "b", name: "Head of sourcing", kind: "business" as const, priorities: [], quote: "" }, { id: "c", name: "Parent", kind: "customer" as const, segmentId: "main", priorities: [], quote: "" }];
    const variants = [{ baseLeverId: "durability", param: "extra wears", unit: "%", min: 10, max: 80 }];
    const out = validate({
      verdict: "revise", summary: "",
      objections: [],
      vetoes: [{ persona: "Head of sourcing", leverId: "x", reason: "cost" }, { persona: "Parent", leverId: "x", reason: "nope" }],
      variants: [{ persona: "Parent", baseLeverId: "durability", amount: 20, reason: "" }, { persona: "Parent", baseLeverId: "durability", amount: 200, reason: "" }],
    }, new Set(["x"]), [], { personas, variants });
    expect(out.vetoes).toHaveLength(1);
    expect(out.vetoes![0].persona).toBe("Head of sourcing");
    expect(out.variants).toHaveLength(1);
    expect(out.verdict).toBe("revise");
  });
});
