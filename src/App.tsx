import { useEffect, useMemo, useState } from "react";
import { BrainstormPanel, type BrainstormState } from "./components/BrainstormPanel";
import { CritiquePanel } from "./components/CritiquePanel";
import { EvidencePanel, type ResearchStatus } from "./components/EvidencePanel";
import { ImpactPanel } from "./components/ImpactPanel";
import { LeverTable } from "./components/LeverTable";
import { ProductForm } from "./components/ProductForm";
import { RecommendationPanel } from "./components/RecommendationPanel";
import { EXAMPLE_TEE } from "./data/example";
import { DEFAULT_SETTINGS, SEGMENTS } from "./data/segments";
import { applyCitations, applyThresholdCitations, type CitationStore, citationLabel, EMPTY_CITATIONS } from "./lib/citations";
import { ideaToLever } from "./lib/edits";
import { calculateLca } from "./lib/lca";
import { LEVERS } from "./lib/levers";
import { evaluateLevers, recommend } from "./lib/recommend";
import type { ImpactMetric, Product, PvSettings } from "./lib/types";

export default function App() {
  const [product, setProduct] = useState<Product>(EXAMPLE_TEE);
  const [segmentId, setSegmentId] = useState("main");
  const [rawSettings, setSettings] = useState<PvSettings>(DEFAULT_SETTINGS);
  const [citations, setCitations] = useState<CitationStore>(EMPTY_CITATIONS);
  const [research, setResearch] = useState<ResearchStatus | null>(null);
  const [brainstorm, setBrainstorm] = useState<BrainstormState>({ ideas: [], rejected: [] });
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
  const levers = useMemo(() => applyCitations([...LEVERS, ...aiLevers], citations), [citations, aiLevers]);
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

          {computed.base && <CritiquePanel product={product} segment={segment} settings={settings} base={computed.base} levers={levers} />}

          <EvidencePanel levers={levers} settings={settings} citations={citations} status={research} onSaved={setCitations} />
        </main>
      </div>
    </div>
  );
}
