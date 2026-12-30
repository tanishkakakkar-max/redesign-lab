import { EXAMPLE_CHAIR } from "../data/examplesMore";
import { DEFAULT_SETTINGS, SEGMENTS } from "../data/segments";
import { leversFor } from "./categories";
import { buildChangeTable } from "./changeTable";
import { calculateLca } from "./lca";
import { recommend } from "./recommend";
import { buildReport } from "./report";
import { evaluateLevers } from "./recommend";
import { pluralUse } from "./units";

it("pluralises every category's use noun", () => {
  expect(["wear", "use", "serving", "day of use"].map(pluralUse)).toEqual(["wears", "uses", "servings", "days of use"]);
});

it("names the product's own functional unit, not wears, for furniture", () => {
  const seg = SEGMENTS.find((s) => s.id === "main")!;
  const levers = leversFor(EXAMPLE_CHAIR);
  const base = calculateLca(EXAMPLE_CHAIR);
  const longer = { ...EXAMPLE_CHAIR, expectedWears: EXAMPLE_CHAIR.expectedWears * 2 };
  const rows = buildChangeTable({
    product: EXAMPLE_CHAIR, redesign: longer, levers: [], pricePct: 0, impactCut: 20,
    base, result: calculateLca(longer), settings: DEFAULT_SETTINGS, unit: "piece",
  });
  expect(rows.find((r) => r.key === "eco")!.attribute).toContain("Impact per day of use");
  expect(rows.find((r) => r.key === "wears")!.attribute).toBe("Expected days of use");
  const report = buildReport({
    product: EXAMPLE_CHAIR, segment: seg, settings: DEFAULT_SETTINGS, base,
    evals: evaluateLevers(EXAMPLE_CHAIR, seg.weights, DEFAULT_SETTINGS, levers),
    rec: recommend(EXAMPLE_CHAIR, seg.weights, DEFAULT_SETTINGS, levers), critiqueLog: null,
  });
  expect(report.lca.functionalUnit).toBe("one day of use");
});
