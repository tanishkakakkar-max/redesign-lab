import { useEffect, useMemo, useState } from "react";
import { BrainstormPanel, type BrainstormState } from "./components/BrainstormPanel";
import { CritiquePanel } from "./components/CritiquePanel";
import { DesignsPanel, type SavedDesign } from "./components/DesignsPanel";
import { EvidencePanel, type ResearchStatus } from "./components/EvidencePanel";
import { ImpactPanel } from "./components/ImpactPanel";
import { LeverTable } from "./components/LeverTable";
import { ProductForm } from "./components/ProductForm";
import { RecommendationPanel } from "./components/RecommendationPanel";
import { WhatIfPanel } from "./components/WhatIfPanel";
import { EXAMPLE_TEE } from "./data/example";
import { DEFAULT_SETTINGS, SEGMENTS } from "./data/segments";
import { applyCitations, applyThresholdCitations, type CitationStore, citationLabel, EMPTY_CITATIONS } from "./lib/citations";
import { ideaToLever } from "./lib/edits";
import { calculateLca, singleScore } from "./lib/lca";
import { buildReport } from "./lib/report";
import { leversFor } from "./lib/categories";
import { evaluateLevers, recommend } from "./lib/recommend";
import type { ImpactMetric, Product, PvSettings } from "./lib/types";

export default function App() {
  const [product, setProduct] = useState<Product>(EXAMPLE_TEE);
  const [segmentId, setSegmentId] = useState("main");
  const [rawSettings, setSettings] = useState<PvSettings>(DEFAULT_SETTINGS);
  const [citations, setCitations] = useState<CitationStore>(EMPTY_CITATIONS);
  const [research, setResearch] = useState<ResearchStatus | null>(null);
  const [brainstorm, setBrainstorm] = useState<BrainstormState>({ ideas: [], rejected: [] });
  // Last critique run, tagged with the inputs it describes so a stale log is never exported or saved.
  const [critique, setCritique] = useState<{ key: string; log: unknown } | null>(null);
  const segment = SEGMENTS.find((s) => s.id === segmentId)!;

  // Research corpus and saved citations (roadmap step 3). The app works without the API.
  useEffect(() => {
    fetch("/api/research/status").then((r) => r.json()).then(setResearch).catch(() => setResearch(null));
    fetch("/api/research/citations").then((r) => r.json()).then(setCitations).catch(() => {});
  }, []);

  // Cited values replace assumed ones.
  // AI ideas are re-validated against the current product; ones that no longer apply drop out.
  const aiLevers = useMemo(
    () => brainstorm.ideas.map((i) => ideaToLever(i, product)).flatMap((c) => (c.ok ? [c.lever] : [])),
    [brainstorm.ideas, product],
  );
  const levers = useMemo(() => applyCitations([...leversFor(product), ...aiLevers], citations), [citations, aiLevers, product]);
  const settings = useMemo(() => applyThresholdCitations(rawSettings, citations), [rawSettings, citations]);

  const computed = useMemo(() => {
    try {
      const base = calculateLca(product);
      const evals = evaluateLevers(product, segment.weights, settings, levers);
      const rec = recommend(product, segment.weights, settings, levers);
      return { base, evals, rec, error: null as string | null };
    } catch (e) {
      return { base: null, evals: [], rec: null, error: (e as Error).message };
    }
  }, [product, segment, settings, levers]);

  const inputsKey = JSON.stringify([product, segment.id, settings, levers.map((l) => [l.id, l.sacrifice, l.benefit])]);
  const critiqueLog = critique?.key === inputsKey ? critique.log : null;
  const report = useMemo(() => (computed.base
    ? buildReport({ product, segment, settings, base: computed.base, evals: computed.evals, rec: computed.rec, critiqueLog })
    : null), [computed, product, segment, settings, critiqueLog]);
  const summary = computed.base ? {
    singleScore_uPt: singleScore(computed.base.perWear) * 1e6,
    co2PerWear: computed.base.perWear.cc,
    recommended: computed.rec?.levers.map((l) => l.name) ?? [],
    perceivedValue: computed.rec?.score.value ?? null,
    impactCut: computed.rec?.impactCut ?? null,
  } : null;

  function loadDesign(d: SavedDesign) {
    setProduct(d.product);
    setSegmentId(SEGMENTS.some((s) => s.id === d.segmentId) ? d.segmentId : "main");
    setSettings(d.settings);
    setBrainstorm({ ideas: d.aiIdeas ?? [], rejected: [] });
    setCritique(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="wrap">
      <header className="top">
        <div>
          <div className="tag">Screening-level LCA · cradle-to-grave · 16 EF 3.1 impact categories</div>
          <h1>Redesign Lab</h1>
          <p className="sub">
            Enter an existing product, see its life cycle impact by stage, and get the redesign with the best
            perceived value: perceived benefit minus perceived sacrifice, with every term shown.
          </p>
        </div>
        <p className="notice">
          Screening-level LCA. Factors come from public sources where available and placeholders elsewhere (see Data sources). Results are not verified and
          should not be used for public comparative claims.
        </p>
      </header>

      <div className="grid">
        <ProductForm product={product} onChange={setProduct} />
        <main className="results">
          {computed.error && <div className="panel sec error" role="alert">{computed.error}</div>}
          {computed.base && <ImpactPanel product={product} result={computed.base} />}

          <section className="panel sec" aria-labelledby="h-lev">
            <h2 id="h-lev">Redesign levers</h2>
            <p className="lede">
              Each lever is applied alone and the LCA is recalculated. PV = PB − PS for the selected customer
              segment. Price changes under the just-noticeable difference (JND) barely register.
            </p>
            <div className="controls">
              <div className="seg" role="group" aria-label="Customer segment">
                {SEGMENTS.map((s) => (
                  <button key={s.id} type="button" aria-pressed={s.id === segmentId} onClick={() => setSegmentId(s.id)}>
                    {s.name}
                  </button>
                ))}
              </div>
              <label>Price JND (%)
                <input id="jnd" type="number" min={1} max={40} value={settings.priceJnd} disabled={typeof citations.thresholds.priceJnd?.value === "number"}
                  onChange={(e) => setSettings({ ...rawSettings, priceJnd: Number(e.target.value) || 1 })} />
                <span className={`cite ${citations.thresholds.priceJnd ? "" : "assumed"}`} title={citations.thresholds.priceJnd?.quote}>{citationLabel(citations.thresholds.priceJnd)}</span>
              </label>
              <label>Impact measure
                <select id="metric" value={settings.impactMetric ?? "ef-single"}
                  onChange={(e) => setSettings({ ...rawSettings, impactMetric: e.target.value as ImpactMetric })}>
                  <option value="ef-single">EF single score</option>
                  <option value="average">Average of 6 (legacy)</option>
                </select>
              </label>
              <label>Eco claim needs (% cut)
                <input id="claim" type="number" min={1} max={60} value={settings.claimThreshold} disabled={typeof citations.thresholds.claimThreshold?.value === "number"}
                  onChange={(e) => setSettings({ ...rawSettings, claimThreshold: Number(e.target.value) || 1 })} />
                <span className={`cite ${citations.thresholds.claimThreshold ? "" : "assumed"}`} title={citations.thresholds.claimThreshold?.quote}>{citationLabel(citations.thresholds.claimThreshold)}</span>
              </label>
            </div>
            <BrainstormPanel product={product} levers={levers} aiLevers={aiLevers} state={brainstorm} onIdeas={setBrainstorm} />
            <LeverTable evals={computed.evals} />
          </section>

          {computed.base && (
            <RecommendationPanel product={product} base={computed.base} rec={computed.rec} segment={segment} settings={settings} />
          )}
          {computed.base && (
            <WhatIfPanel product={product} base={computed.base} rec={computed.rec} segment={segment} settings={settings} levers={levers} />
          )}

          {computed.base && <CritiquePanel product={product} segment={segment} settings={settings} base={computed.base} levers={levers} citations={citations}
            onResult={(log) => setCritique({ key: inputsKey, log })} />}

          <EvidencePanel levers={levers} settings={settings} citations={citations} status={research} onSaved={setCitations} />

          <DesignsPanel report={report} summary={summary} aiIdeas={brainstorm.ideas} critiqueLog={critiqueLog} citations={citations} onLoad={loadDesign} />
        </main>
      </div>
      <footer className="foot">Screening-level LCA, not verified.</footer>
    </div>
  );
}
