import { useEffect, useMemo, useState } from "react";
import { BrainstormPanel, type BrainstormState } from "./components/BrainstormPanel";
import { CritiquePanel } from "./components/CritiquePanel";
import { DesignsPanel, type SavedDesign } from "./components/DesignsPanel";
import { EvidencePanel, type ResearchStatus } from "./components/EvidencePanel";
import { HotspotsPanel, ImpactPanel, SourcesPanel } from "./components/ImpactPanel";
import { LeverTable } from "./components/LeverTable";
import { Nav, type NavFigures, Page, usePage } from "./components/pages";
import { signedPct } from "./components/format";
import { usePointerEffects } from "./components/pointer";
import { ProductForm } from "./components/ProductForm";
import { RecommendationPanel } from "./components/RecommendationPanel";
import { Figure } from "./components/visuals";
import { WhatIfPanel } from "./components/WhatIfPanel";
import { EXAMPLE_TEE } from "./data/example";
import { DEFAULT_SETTINGS, SEGMENTS } from "./data/segments";
import { applyCitations, applyThresholdCitations, type CitationStore, citationLabel, EMPTY_CITATIONS } from "./lib/citations";
import { ideaToLever } from "./lib/edits";
import { calculateLca, singleScore } from "./lib/lca";
import { buildReport } from "./lib/report";
import { categoryOf, leversFor } from "./lib/categories";
import { evaluateLevers, recommend } from "./lib/recommend";
import type { ImpactMetric, Product, PvSettings } from "./lib/types";

export default function App() {
  const page = usePage();
  usePointerEffects();
  const [tried, setTried] = useState<{ id: string; n: number } | null>(null);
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
    window.location.hash = "#/product";
  }

  const { base, rec } = computed;
  const noun = categoryOf(product).useNoun;
  const grams = (v: number) => `${v.toFixed(base && base.perWear.cc < 0.01 ? 2 : 0)} g`;
  // Live results beside the page names, so an edit on one page shows its effect on the others.
  const figures: NavFigures = {
    impact: base ? grams(base.perWear.cc * 1000) : undefined,
    recommendation: rec ? signedPct(rec.impactCut, 0) : undefined,
    levers: computed.evals.length ? String(computed.evals.length) : undefined,
  };

  return (
    <div className="wrap">
      <aside className="side">
        <h1>Redesign Lab</h1>
        <Nav page={page} figures={figures} />
        <p className="notice">
          Screening-level, cradle-to-grave LCA across 16 EF 3.1 impact categories. Factors come from public sources where
          available and placeholders elsewhere (see <a href="#/sources">Sources</a>). Results are not verified and should
          not be used for public comparative claims.
        </p>
      </aside>

      <main className="results">
        <div className="context">
          <div className="ctxname">{product.name}</div>
          {base && (
            <div className="ctxfigs">
              <a href="#/impact"><b><Figure value={base.perWear.cc * 1000} format={grams} /></b> CO₂e per {noun}</a>
              {rec && <a href="#/recommendation"><b className="good"><Figure value={rec.impactCut} format={(v) => signedPct(v)} /></b> impact with the redesign</a>}
            </div>
          )}
          <div className="seg" role="group" aria-label="Customer segment">
            {SEGMENTS.map((s) => (
              <button key={s.id} type="button" aria-pressed={s.id === segmentId} onClick={() => setSegmentId(s.id)}>
                {s.name}
              </button>
            ))}
          </div>
        </div>
        {computed.error && (
          <div className="panel sec error" role="alert">
            {computed.error}{page !== "product" && <> <a href="#/product">Fix it on the Product page</a></>}
          </div>
        )}

        <Page id="product" page={page}>
          <div>
            <h2>Product</h2>
            <p className="lede">
              Enter an existing product, see its life cycle impact by stage, and get the redesign with the best
              perceived value: perceived benefit minus perceived sacrifice, with every term shown.
            </p>
          </div>
          <ProductForm product={product} onChange={setProduct} />
        </Page>

        <Page id="impact" page={page}>
          {base && <ImpactPanel product={product} result={base} />}
          {base && <HotspotsPanel product={product} result={base} />}
        </Page>

        <Page id="recommendation" page={page}>
          {base && <RecommendationPanel product={product} base={base} rec={rec} segment={segment} settings={settings} />}
        </Page>

        <Page id="levers" page={page}>
          <section className="panel sec" aria-labelledby="h-lev">
            <h2 id="h-lev">Redesign levers</h2>
            <p className="lede">
              Each lever is applied alone and the LCA is recalculated. PV = PB − PS for the selected customer
              segment. Price changes under the just-noticeable difference (JND) barely register.
            </p>
            <div className="controls fields">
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
            <LeverTable evals={computed.evals} noun={noun}
              onTry={(id) => { setTried({ id, n: (tried?.n ?? 0) + 1 }); window.location.hash = "#/what-if"; }} />
          </section>
        </Page>

        <Page id="what-if" page={page}>
          {base && <WhatIfPanel product={product} base={base} rec={rec} segment={segment} settings={settings} levers={levers} tried={tried} />}
        </Page>

        <Page id="critique" page={page}>
          {base && <CritiquePanel product={product} segment={segment} settings={settings} base={base} levers={levers} citations={citations}
            onResult={(log) => setCritique({ key: inputsKey, log })} />}
        </Page>

        <Page id="sources" page={page}>
          <EvidencePanel levers={levers} settings={settings} citations={citations} status={research} onSaved={setCitations} />
          <SourcesPanel product={product} />
        </Page>

        <Page id="designs" page={page}>
          <DesignsPanel report={report} summary={summary} aiIdeas={brainstorm.ideas} critiqueLog={critiqueLog} citations={citations} onLoad={loadDesign} />
        </Page>
      </main>
    </div>
  );
}
