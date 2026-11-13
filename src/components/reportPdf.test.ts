import { EXAMPLE_TEE } from "../data/example";
import { DEFAULT_SETTINGS, SEGMENTS } from "../data/segments";
import { calculateLca } from "../lib/lca";
import { evaluateLevers, recommend } from "../lib/recommend";
import { buildReport } from "../lib/report";
import { loopLog, offlineCritic, runAuto, startLoop } from "../lib/critiqueLoop";
import { LEVERS } from "../lib/levers";
import { renderReportPdf } from "./reportPdf";

it("renders the report as a multi-page PDF with the disclaimer, equation and sources", async () => {
  const main = SEGMENTS.find((s) => s.id === "main")!;
  const r = buildReport({
    product: EXAMPLE_TEE, segment: main, settings: DEFAULT_SETTINGS, base: calculateLca(EXAMPLE_TEE),
    evals: evaluateLevers(EXAMPLE_TEE, main.weights, DEFAULT_SETTINGS), rec: recommend(EXAMPLE_TEE, main.weights, DEFAULT_SETTINGS),
    critiqueLog: loopLog(await runAuto(startLoop({ product: EXAMPLE_TEE, segment: main, settings: DEFAULT_SETTINGS, pool: LEVERS }), offlineCritic), { critic: "offline", mode: "auto" }),
  });
  const doc = await renderReportPdf(r);
  const pdf = doc.output();
  expect(pdf.startsWith("%PDF-")).toBe(true);
  expect(doc.getNumberOfPages()).toBeGreaterThan(1);
  for (const s of ["not verified", "PV = PB - PS", "Climate change", "Ember", "PLACEHOLDER", "Round 1", "Decision trail", "Next step"]) expect(pdf).toContain(s);
});
