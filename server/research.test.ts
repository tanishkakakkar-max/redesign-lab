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
});
