import { applyCitations, applyThresholdCitations, type CitationStore } from "./citations.js";
import { LEVERS } from "./levers.js";
import { buildBm25, chunkPages, citationMatches, tokenize } from "./retrieval.js";
import { DEFAULT_SETTINGS } from "../data/segments.js";

const pages = [
  { file: "weber.pdf", title: "Price thresholds and Weber's law", page: 3, text: "Consumers rarely notice a price increase below the just noticeable difference. In our study the Weber fraction for price was about 8 percent." },
  { file: "weber.pdf", title: "Price thresholds and Weber's law", page: 4, text: "Reference prices anchor judgement; increases above the threshold were penalised." },
  { file: "colour.pdf", title: "Colour difference in dyed fabric", page: 12, text: "A colour difference of delta E 1.0 was perceptible to trained observers on cotton jersey." },
];

describe("retrieval", () => {
  it("tokenizes and drops stop words", () => {
    expect(tokenize("The price of a T-shirt is 8%")).toEqual(["price", "shirt", "8%"]);
  });

  it("chunks long pages into overlapping windows that keep their page", () => {
    const words = Array.from({ length: 400 }, (_, i) => `w${i}`).join(" ");
    const chunks = chunkPages([{ file: "a.pdf", title: "A", page: 7, text: words }], 180, 40);
    expect(chunks.length).toBe(3);
    expect(chunks.every((c) => c.page === 7)).toBe(true);
    expect(chunks[1].text.startsWith("w140 ")).toBe(true);
  });

  it("ranks the most relevant passage first with BM25", () => {
    const r = buildBm25(chunkPages(pages));
    expect(r.search("price just noticeable difference Weber")[0].chunk.page).toBe(3);
    expect(r.search("colour difference delta E fabric")[0].chunk.file).toBe("colour.pdf");
    expect(r.search("quantum chromodynamics")).toEqual([]);
  });

  it("only accepts citations that match a retrieved paper and page", () => {
    const hits = buildBm25(chunkPages(pages)).search("price threshold");
    expect(citationMatches({ paper: "Price thresholds and Weber's law", page: 3 }, hits)).toBe(true);
    expect(citationMatches({ paper: "Price thresholds and Weber's law", page: 99 }, hits)).toBe(false);
    expect(citationMatches({ paper: "Made-up paper", page: 3 }, hits)).toBe(false);
  });
});

describe("citations", () => {
  const store: CitationStore = {
    levers: { "low-impact-dye": { look: { paper: "Colour difference in dyed fabric", page: 12, value: 1.5 } }, "durability": { price: { paper: "P", page: 1 } } },
    thresholds: { priceJnd: { paper: "Price thresholds and Weber's law", page: 3, value: 8 } },
  };

  it("applies cited values to levers without mutating them", () => {
    const snapshot = JSON.stringify(LEVERS.map((l) => [l.id, l.sacrifice]));
    const out = applyCitations(LEVERS, store);
    expect(JSON.stringify(LEVERS.map((l) => [l.id, l.sacrifice]))).toBe(snapshot);
    const dye = out.find((l) => l.id === "low-impact-dye")!;
    expect(dye.sacrifice.look).toBe(1.5);
    expect(dye.citations?.look?.page).toBe(12);
    // A citation without a value keeps the assumed score.
    expect(out.find((l) => l.id === "durability")!.sacrifice.price).toBeUndefined();
    // Untouched levers are the same objects.
    expect(out.find((l) => l.id === "organic-cotton")).toBe(LEVERS.find((l) => l.id === "organic-cotton"));
  });

  it("applies cited thresholds", () => {
    const s = applyThresholdCitations(DEFAULT_SETTINGS, store);
    expect(s.priceJnd).toBe(8);
    expect(s.claimThreshold).toBe(DEFAULT_SETTINGS.claimThreshold);
    expect(DEFAULT_SETTINGS.priceJnd).toBe(10);
  });
});
