import { CATEGORIES, isPlaceholder, STAGES } from "../data/factors";
import { hotspots } from "../lib/lca";
import { citation, isPlaceholderFor, placeholderCategories, usedSources } from "../lib/sources";
import type { LcaResult, Product } from "../lib/types";
import { fmt, STAGE_COLORS } from "./format";

export function ImpactPanel({ product, result }: { product: Product; result: LcaResult }) {
  const hs = hotspots(result);
  const used = usedSources(product);
  const ph = placeholderCategories(product);
  return (
    <>
      <section className="panel sec" aria-labelledby="h-lca">
        <h2 id="h-lca">Life cycle impact</h2>
        <p className="lede">
          {product.name}, {Math.round(product.weightKg * 1000)} g, cradle-to-grave over {result.wears} wears. Functional unit: one wear.
          {product.inputMode === "known" && " Climate is calibrated to your number; other categories are modelled."}
        </p>
        <div className="kpis">
          <div className="kpi"><b>{result.total.co2.toFixed(2)}</b><span>kg CO₂e per unit</span></div>
          <div className="kpi"><b>{(result.perWear.co2 * 1000).toFixed(0)} g</b><span>CO₂e per wear</span></div>
          <div className="kpi"><b>{fmt(result.total.water, 0)} L</b><span>water per unit</span></div>
        </div>
        <div className="legend">
          {STAGES.map((s) => <span key={s.key}><i style={{ background: STAGE_COLORS[s.key] }} />{s.name}</span>)}
        </div>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Category</th><th className="r">Per unit</th><th className="r">Per wear</th><th>Share by stage</th></tr></thead>
            <tbody>
              {CATEGORIES.map((c) => {
                const t = result.total[c.key] || 1;
                const srcs = used.filter((u) => u.categories.includes(c.key));
                const tip = srcs.map((u) => `${u.label}: ${isPlaceholderFor(u.ref, c.key) ? "PLACEHOLDER" : `${u.ref.source}${u.ref.year ? `, ${u.ref.year}` : ""}`}`).join("\n");
                return (
                  <tr key={c.key}>
                    <td title={tip}>
                      {c.name}{" "}
                      {ph[c.key].length > 0 && (
                        <span className="chip warn" title={`Rests partly on placeholder data: ${ph[c.key].map((u) => u.label).join(", ")}`}>
                          {ph[c.key].length} placeholder{ph[c.key].length > 1 ? "s" : ""}
                        </span>
                      )}
                      <br /><span className="hint">{c.unit}</span>
                    </td>
                    <td className="num">{fmt(result.total[c.key], c.decimals)}</td>
                    <td className="num">{fmt(result.perWear[c.key], Math.min(4, c.decimals + 2))}</td>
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
      </section>

      <section className="panel sec" aria-labelledby="h-src">
        <h2 id="h-src">Data sources</h2>
        <p className="lede">
          Every factor behind this result. Hover a category row above to see which sources feed it. Factors marked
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

      <section className="panel sec" aria-labelledby="h-hot">
        <h2 id="h-hot">Hotspots</h2>
        <p className="lede">The largest stage in each category. This is where a redesign moves the needle.</p>
        <ul className="hot">
          {hs.map((h) => (
            <li key={h.category}>
              <span className="pct">{(h.share * 100).toFixed(0)}%</span>
              <span><b>{CATEGORIES.find((c) => c.key === h.category)!.name}:</b> {STAGES.find((s) => s.key === h.stage)!.name}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
