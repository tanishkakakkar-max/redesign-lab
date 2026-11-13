import { CATEGORIES, STAGES } from "../data/factors";
import { hotspots } from "../lib/lca";
import type { LcaResult, Product } from "../lib/types";
import { fmt, STAGE_COLORS } from "./format";

export function ImpactPanel({ product, result }: { product: Product; result: LcaResult }) {
  const hs = hotspots(result);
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
                return (
                  <tr key={c.key}>
                    <td>{c.name}<br /><span className="hint">{c.unit}</span></td>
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
