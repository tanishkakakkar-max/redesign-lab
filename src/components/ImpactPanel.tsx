import { useState } from "react";
import { EF_CATEGORIES, EF_GROUPS, EF_SOURCE } from "../data/ef";
import { isPlaceholder } from "../data/factors";
import { categoryOf } from "../lib/categories";
import { hotspots, singleScore, stagesOf, weightedScores } from "../lib/lca";
import { pluralUse } from "../lib/units";
import { citation, efQuality, usedSources } from "../lib/sources";
import type { LcaResult, Product } from "../lib/types";
import { sci, STAGE_COLORS } from "./format";
import { Figure, type Measure, StageExplorer } from "./visuals";

const BASIS_LABEL = { direct: "from factors", converted: "converted (placeholder)", proxy: "proxy (placeholder)" };

export function ImpactPanel({ product, result }: { product: Product; result: LcaResult }) {
  const [measure, setMeasure] = useState<Measure>("score");
  const STAGES = stagesOf(product);
  const cat = categoryOf(product);
  const quality = efQuality(product);
  const weighted = weightedScores(result.perWear);
  const score = singleScore(result.perWear);
  const sortedContrib = [...EF_CATEGORIES].sort((a, b) => weighted[b.key] - weighted[a.key]);
  // Share of the single score from categories estimated by conversion or proxy rather than computed from factors.
  const estimatedShare = EF_CATEGORIES.reduce((a, c) => a + (c.basis !== "direct" ? weighted[c.key] : 0), 0) / (score || 1);

  return (
    <>
      <section className="hero" aria-labelledby="h-lca">
        <h2 id="h-lca">Life cycle impact</h2>
        <p className="lede">
          {product.name} ({cat.name.toLowerCase()}, one {cat.unit}, {Math.round(cat.massKg(product) * 1000)} g), cradle-to-grave over {result.wears.toLocaleString()} {pluralUse(cat.useNoun)}. Functional unit: one {cat.useNoun}.
          {product.inputMode === "known" && " Climate is calibrated to your number; other categories are modelled."}
        </p>
        <div className="kpis">
          <button type="button" className="kpi" title="Click to see it by stage" onClick={() => setMeasure("cc")}><b><Figure value={result.total.cc} format={(v) => v.toFixed(2)} /></b><span>kg CO₂e per {cat.unit}</span></button>
          <button type="button" className="kpi" title="Click to see it by stage" onClick={() => setMeasure("cc")}><b><Figure value={result.perWear.cc * 1000} format={(v) => `${v.toFixed(result.perWear.cc < 0.01 ? 2 : 0)} g`} /></b><span>CO₂e per {cat.useNoun}</span></button>
          <button type="button" className="kpi" title="Click to see it by stage" onClick={() => setMeasure("water")}><b><Figure value={result.inventory.total.water} format={(v) => `${Math.round(v).toLocaleString()} L`} /></b><span>blue water per {cat.unit}</span></button>
          <button type="button" className="kpi" onClick={() => setMeasure("score")} title={`Click to see it by stage.\n${EF_SOURCE.source}. Sum over 16 categories of impact × normalisation × weight.`}>
            <b><Figure value={score * 1e6} format={(v) => `${v.toFixed(score * 1e6 < 1 ? 3 : 1)} µPt`} /></b><span>EF single score per {cat.useNoun}</span>
          </button>
        </div>
      </section>

      <StageExplorer product={product} result={result} measure={measure} setMeasure={setMeasure} />

      <section className="panel sec" aria-labelledby="h-cats">
        <h2 id="h-cats">All 16 impact categories</h2>
        <p className="lede">Open a group to see each category and which stages it comes from.</p>
        <div className="legend">
          {STAGES.map((s) => <span key={s.key}><i style={{ background: STAGE_COLORS[s.key] }} />{s.name}</span>)}
        </div>

        {EF_GROUPS.map((g) => {
          const cats = EF_CATEGORIES.filter((c) => c.group === g);
          const groupShare = cats.reduce((a, c) => a + weighted[c.key], 0) / (score || 1);
          return (
            <details key={g} className="group">
              <summary>
                <span className="gname">{g}</span>
                <span className="hint">{cats.length} categor{cats.length > 1 ? "ies" : "y"}, {(groupShare * 100).toFixed(0)}% of single score</span>
              </summary>
              <div className="tablewrap">
                <table>
                  <thead><tr><th>Category</th><th className="r">Per {cat.unit}</th><th className="r">Per {cat.useNoun}</th><th className="r">Score share</th><th>Share by stage</th></tr></thead>
                  <tbody>
                    {cats.map((c) => {
                      const t = result.total[c.key] || 1;
                      const q = quality[c.key];
                      const flagged = q.basis !== "direct" || q.placeholderInputs.length > 0;
                      const tip = [
                        `${c.name}: ${c.formula}`,
                        `Basis: ${BASIS_LABEL[q.basis]}`,
                        q.placeholderInputs.length ? `Placeholder inputs: ${q.placeholderInputs.map((u) => u.label).join(", ")}` : "",
                        `Normalisation ${c.nf} · weight ${(c.weight * 100).toFixed(2)}% (${EF_SOURCE.source})`,
                      ].filter(Boolean).join("\n");
                      return (
                        <tr key={c.key}>
                          <td title={tip}>
                            {c.name}{" "}
                            {flagged && <span className={`chip ${q.basis === "direct" ? "part" : "warn"}`}>{q.basis === "direct" ? "partly placeholder" : q.basis}</span>}
                            <br /><span className="hint">{c.unit}</span>
                          </td>
                          <td className="num">{sci(result.total[c.key])}</td>
                          <td className="num">{sci(result.perWear[c.key])}</td>
                          <td className="num">{((weighted[c.key] / (score || 1)) * 100).toFixed(1)}%</td>
                          <td>
                            <div className="bar" role="img" aria-label={`${c.name} by stage`}>
                              {STAGES.map((s) => {
                                const w = (result.byStage[s.key][c.key] / t) * 100;
                                return w > 0.05 ? <span key={s.key} title={`${s.name}: ${w.toFixed(0)}%`} style={{ width: `${w}%`, background: STAGE_COLORS[s.key] }} /> : null;
                              })}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </details>
          );
        })}
        <p className="hint mt8">
          Single score uses {EF_SOURCE.source}. Largest contributors: {sortedContrib.slice(0, 3).map((c) => c.name.toLowerCase()).join(", ")}.{" "}
          <b className="warn">{(estimatedShare * 100).toFixed(0)}% of the single score comes from categories estimated by placeholder conversion or proxy</b>;
          the other {(100 - estimatedShare * 100).toFixed(0)}% is computed from the factors, which still include some placeholders (see <a href="#/sources">Data sources</a>).
        </p>
      </section>
    </>
  );
}

export function SourcesPanel({ product }: { product: Product }) {
  const used = usedSources(product);
  return (
      <section className="panel sec" aria-labelledby="h-src">
        <h2 id="h-src">Data sources</h2>
        <p className="lede">
          Every factor behind this result. Hover a category row on the <a href="#/impact">Impact</a> page to see its formula and inputs. Factors marked
          placeholder have no citable figure yet.
        </p>
        <ul className="sources">
          {used.map((u) => {
            const p = isPlaceholder(u.ref);
            const partial = !p && (u.ref.placeholderFor?.length ?? 0) > 0;
            return (
              <li key={u.id} title={citation(u.ref)}>
                <span className={`chip ${p ? "warn" : partial ? "part" : "good"}`}>{p ? "placeholder" : partial ? "partly sourced" : "sourced"}</span>
                <span>
                  <b>{u.label}</b>{" "}
                  {p ? <span className="hint">{u.ref.note ?? "No citable figure found yet."}</span> : (
                    <span className="hint">
                      {u.ref.url ? <a href={u.ref.url} target="_blank" rel="noreferrer">{u.ref.source}</a> : u.ref.source}
                      {u.ref.year ? `, ${u.ref.year}` : ""}
                      {partial ? `. Placeholder for: ${u.ref.placeholderFor!.join(", ")}` : ""}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
  );
}

export function HotspotsPanel({ product, result }: { product: Product; result: LcaResult }) {
  const hs = hotspots(result);
  const STAGES = stagesOf(product);
  const weighted = weightedScores(result.perWear);
  const sortedContrib = [...EF_CATEGORIES].sort((a, b) => weighted[b.key] - weighted[a.key]);
  return (
      <section className="panel sec" aria-labelledby="h-hot">
        <h2 id="h-hot">Hotspots</h2>
        <p className="lede">The largest stage in the categories that weigh most in the single score. This is where a redesign moves the needle.</p>
        <ul className="hot">
          {sortedContrib.slice(0, 6).map((c) => {
            const h = hs.find((x) => x.category === c.key)!;
            return (
              <li key={c.key}>
                <span className="pct">{(h.share * 100).toFixed(0)}%</span>
                <span><b>{c.name}:</b> {STAGES.find((s) => s.key === h.stage)?.name ?? h.stage}</span>
              </li>
            );
          })}
        </ul>
      </section>
  );
}
