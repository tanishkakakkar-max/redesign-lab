// Render a DesignReport as a text PDF with jsPDF (browser only). Lazy-loaded so jsPDF stays out
// of the main bundle until someone exports.

import type { DesignReport } from "../lib/report";
import { sci } from "./format";

export async function downloadReportPdf(r: DesignReport, filename: string): Promise<void> {
  (await renderReportPdf(r)).save(filename);
}

/** Build the PDF document (no download), so it can be tested. */
export async function renderReportPdf(r: DesignReport) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 48;
  let y = M;

  // jsPDF's standard fonts are WinAnsi: map characters it can't draw.
  const clean = (s: string) => s
    .replace(/[−–—]/g, "-").replace(/[₂²]/g, "2").replace(/₄/g, "4").replace(/³/g, "3").replace(/⁺/g, "+").replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/×/g, "x").replace(/÷/g, "/").replace(/µ/g, "u").replace(/→/g, "->").replace(/·/g, "-").replace(/≈/g, "~").replace(/[^\x20-\x7E\n]/g, "");
  const need = (h: number) => { if (y + h > H - M) { doc.addPage(); y = M; } };
  const text = (s: string, size = 10, style: "normal" | "bold" = "normal", indent = 0) => {
    doc.setFont("helvetica", style); doc.setFontSize(size);
    for (const line of doc.splitTextToSize(clean(s), W - 2 * M - indent) as string[]) {
      need(size * 1.35); doc.text(line, M + indent, y); y += size * 1.35;
    }
  };
  const mono = (s: string, size = 8.5) => {
    doc.setFont("courier", "normal"); doc.setFontSize(size);
    for (const raw of clean(s).split("\n")) for (const line of doc.splitTextToSize(raw || " ", W - 2 * M) as string[]) { need(size * 1.3); doc.text(line, M, y); y += size * 1.3; }
  };
  const gap = (h = 8) => { y += h; };
  const h2 = (s: string) => { gap(10); need(30); text(s, 13, "bold"); gap(2); };

  text(r.title, 18, "bold");
  text(`${new Date(r.createdAt).toLocaleString()} - segment: ${r.segment.name}`, 9);
  gap(4);
  doc.setTextColor(150, 80, 0); text(r.disclaimer, 9, "bold"); doc.setTextColor(0, 0, 0);

  h2("Inputs");
  const p = r.product;
  text(`${p.name}: ${Math.round(p.weightKg * 1000)} g, $${p.retailPrice}, made in ${p.factoryCountry}, used in ${p.useCountry}.`);
  text(`Materials: ${p.materials.map((m) => `${m.percent}% ${m.material}`).join(", ")}. Dye: ${p.dye}. Packaging: ${p.packaging}. Cutting waste ${Math.round(p.cuttingWaste * 100)}%.`);
  text(`Transport: ${p.transport.map((l) => `${l.km} km ${l.mode}`).join(", ")}. ${p.expectedWears} wears, ${p.wearsPerWash} per wash at ${p.washTempC} C${p.tumbleDry ? ", tumble dried" : ""}. End of life: ${Math.round(p.eolLandfill * 100)}% landfill, ${Math.round(p.eolIncineration * 100)}% incinerated.`);
  text(`Settings: price JND ${r.settings.priceJnd}%, eco claim threshold ${r.settings.claimThreshold}%, impact measure ${r.settings.impactMetric ?? "ef-single"}.`);

  h2("Life cycle impact (functional unit: one wear)");
  text(`${r.lca.wears} wears. EF single score ${r.lca.singleScorePerWear_uPt.toFixed(1)} uPt per wear.`);
  gap(2);
  mono(["Category".padEnd(34) + "Unit".padEnd(16) + "Per unit".padStart(12) + "Per wear".padStart(12) + "Score".padStart(8) + "  Basis",
    ...r.lca.categories.map((c) => clean(c.name).slice(0, 33).padEnd(34) + clean(c.unit).slice(0, 15).padEnd(16) + sci(c.perUnit).padStart(12) + sci(c.perWear).padStart(12) + `${(c.scoreShare * 100).toFixed(1)}%`.padStart(8) + "  " + c.basis)].join("\n"));
  gap(6);
  text("Climate change by stage (kg CO2e per unit):", 9, "bold");
  const cc = r.lca.categories.find((c) => c.key === "cc")!;
  mono(Object.entries(cc.byStage).map(([s, v]) => `  ${s.padEnd(22)}${v.toFixed(3).padStart(10)}`).join("\n"));

  h2("Recommended redesign");
  if (r.recommendation) {
    text(`${r.recommendation.levers.join(" + ")}`, 10, "bold");
    text(`Impact ${(-r.recommendation.impactCut).toFixed(1)}% per wear, price ${r.recommendation.pricePct >= 0 ? "+" : ""}${r.recommendation.pricePct.toFixed(1)}% ($${r.recommendation.newPrice.toFixed(2)}), perceived value ${r.recommendation.perceivedValue.toFixed(2)}.`);
    gap(4);
    mono(r.recommendation.equation);
  } else text("No lever adds perceived value at these settings.");

  h2("Levers evaluated");
  for (const l of r.levers) {
    const notice = Object.entries(l.noticeability).map(([d, n]) => `${d} ${n.score} (${n.source})`).join("; ");
    text(`${l.name}: impact ${(-l.impactCut).toFixed(1)}%, price ${l.pricePct >= 0 ? "+" : ""}${l.pricePct}%, PV ${l.perceivedValue.toFixed(2)}${notice ? `. Noticeability: ${notice}` : ""}`, 9);
  }

  const crit = r.critique as { rounds?: { round: number; holds: boolean; bundleIds: string[]; perceivedValue: number; critique: { summary: string; objections: { persona: string; leverId: string; reason: string }[]; vetoes?: { persona: string; leverId: string; reason: string }[]; variants?: { persona: string; baseLeverId: string; amount: number; reason: string }[] } }[]; stoppedBecause?: string; critic?: string } | null;
  if (crit?.rounds?.length) {
    h2(`Critique loop (${crit.critic ?? "critic"}, stopped: ${crit.stoppedBecause})`);
    for (const rd of crit.rounds) {
      text(`Round ${rd.round} - ${rd.holds ? "holds" : "revise"} - PV ${rd.perceivedValue.toFixed(2)} - ${rd.bundleIds.join(", ")}`, 9.5, "bold");
      if (rd.critique.summary) text(rd.critique.summary, 9);
      for (const v of rd.critique.vetoes ?? []) text(`VETO ${v.persona} on ${v.leverId}: ${v.reason}`, 8.5, "normal", 10);
      for (const v of rd.critique.variants ?? []) text(`VARIANT ${v.persona}: ${v.baseLeverId} at ${v.amount}: ${v.reason}`, 8.5, "normal", 10);
      for (const o of rd.critique.objections) text(`${o.persona} on ${o.leverId}: ${o.reason}`, 8.5, "normal", 10);
    }
  }

  h2("Sources");
  for (const s of r.sources) text(`${s.placeholder ? "[PLACEHOLDER] " : ""}${s.factor} (${s.stage}): ${s.detail}${s.url ? ` ${s.url}` : ""}`, 8.5);

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(120);
    doc.text(`Redesign Lab - screening-level LCA, not verified - page ${i}/${n}`, M, H - 24);
  }
  return doc;
}
