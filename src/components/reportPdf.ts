// Render a DesignReport as a text PDF with jsPDF (browser only). Lazy-loaded so jsPDF stays out
// of the main bundle until someone exports.

import { categoryOf } from "../lib/categories";
import { pluralUse } from "../lib/units";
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
  text(`Category: ${r.category}.`);
  for (const line of r.inputs) text(line.replace(/°/g, " "));
  text(`Packaging: ${p.packaging}. Transport: ${p.transport.map((l) => `${l.km} km ${l.mode}`).join(", ")}. End of life: ${Math.round(p.eolLandfill * 100)}% landfill, ${Math.round(p.eolIncineration * 100)}% incinerated.`);
  text(`Settings: price JND ${r.settings.priceJnd}%, eco claim threshold ${r.settings.claimThreshold}%, impact measure ${r.settings.impactMetric ?? "ef-single"}.`);

  const noun = categoryOf(p).useNoun;
  h2(`Life cycle impact (functional unit: ${r.lca.functionalUnit})`);
  text(`${r.lca.wears} ${pluralUse(noun)}. EF single score ${r.lca.singleScorePerWear_uPt.toFixed(1)} uPt per ${noun}.`);
  gap(2);
  mono(["Category".padEnd(34) + "Unit".padEnd(16) + "Per unit".padStart(12) + "Per use".padStart(12) + "Score".padStart(8) + "  Basis",
    ...r.lca.categories.map((c) => clean(c.name).slice(0, 33).padEnd(34) + clean(c.unit).slice(0, 15).padEnd(16) + sci(c.perUnit).padStart(12) + sci(c.perWear).padStart(12) + `${(c.scoreShare * 100).toFixed(1)}%`.padStart(8) + "  " + c.basis)].join("\n"));
  gap(6);
  text("Climate change by stage (kg CO2e per unit):", 9, "bold");
  const cc = r.lca.categories.find((c) => c.key === "cc")!;
  mono(Object.entries(cc.byStage).map(([s, v]) => `  ${s.padEnd(22)}${v.toFixed(3).padStart(10)}`).join("\n"));

  h2("Recommended redesign");
  if (r.recommendation) {
    text(`${r.recommendation.levers.join(" + ")}`, 10, "bold");
    text(`Impact ${(-r.recommendation.impactCut).toFixed(1)}% per ${noun}, price ${r.recommendation.pricePct >= 0 ? "+" : ""}${r.recommendation.pricePct.toFixed(1)}% ($${r.recommendation.newPrice.toFixed(2)}), perceived value ${r.recommendation.perceivedValue.toFixed(2)}.`);
    gap(4);
    mono(r.recommendation.equation);
  } else text("No lever adds perceived value at these settings.");

  h2("Levers evaluated");
  for (const l of r.levers) {
    const notice = Object.entries(l.noticeability).map(([d, n]) => `${d} ${n.score} (${n.source})`).join("; ");
    text(`${l.name}: impact ${(-l.impactCut).toFixed(1)}%, price ${l.pricePct >= 0 ? "+" : ""}${l.pricePct}%, PV ${l.perceivedValue.toFixed(2)}${notice ? `. Noticeability: ${notice}` : ""}`, 9);
  }

  const crit = r.critique as {
    critic?: string; stoppedBecause?: string; statusReason?: string;
    final?: {
      recommendation: string; nextTest: string;
      behaviour: { label: string; value: number; confidence: string; reason: string; feedsLca: boolean }[];
      decisionTrail: { round: number; perceivedValue: number; objections: { persona: string; verdict: string; objection: string; enforced?: string; overruled?: string }[]; revision: string; revisionAccepted: boolean; counter?: string }[];
      unresolved: { rejects: { persona: string; objection: string }[]; assumptions: string[]; overrules: string[]; jnd: string | null; notEvaluated?: string | null };
    };
  } | null;
  if (crit?.final) {
    const f = crit.final;
    h2(`Critique loop (${crit.critic ?? "critic"}, ${crit.stoppedBecause})`);
    text(f.recommendation, 10, "bold");
    if (crit.statusReason) text(crit.statusReason, 9);
    gap(4);
    text("Decision trail", 10, "bold");
    for (const t of f.decisionTrail) {
      text(`Round ${t.round} - PV ${t.perceivedValue.toFixed(2)} - ${t.revision}${t.revisionAccepted ? " (applied)" : ""}`, 9.5, "bold");
      for (const o of t.objections) text(`${o.persona}: ${o.verdict}${o.objection ? ` - ${o.objection}` : ""}${o.enforced ? ` [${o.enforced}]` : ""}${o.overruled ? ` [overruled: ${o.overruled}]` : ""}`, 8.5, "normal", 10);
      if (t.counter) text(`User counterargument: ${t.counter}`, 8.5, "normal", 10);
    }
    if (f.behaviour.length) {
      gap(4); text("Behaviour parameters", 10, "bold");
      for (const b of f.behaviour) text(`${b.label}: ${b.value} (${b.confidence})${b.feedsLca ? " - fed into the LCA" : ""}. ${b.reason}`, 8.5, "normal", 10);
    }
    gap(4); text("Unresolved issues and assumptions", 10, "bold");
    for (const x of f.unresolved.rejects) text(`${x.persona} still rejects: ${x.objection}`, 8.5, "normal", 10);
    if (f.unresolved.jnd) text(f.unresolved.jnd, 8.5, "normal", 10);
    if (f.unresolved.notEvaluated) text(f.unresolved.notEvaluated, 8.5, "normal", 10);
    for (const x of [...f.unresolved.overrules, ...f.unresolved.assumptions]) text(x, 8.5, "normal", 10);
    gap(4); text(`Next step: ${f.nextTest}`, 9);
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
