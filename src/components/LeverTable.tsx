import { citationLabel } from "../lib/citations";
import { describeEdit } from "../lib/edits";
import type { LeverEvaluation, PerceptionDim } from "../lib/types";
import { signed, signedPct } from "./format";
import { Bar } from "./visuals";

export function LeverTable({ evals, noun, onTry }: { evals: LeverEvaluation[]; noun: string; onTry: (id: string) => void }) {
  if (!evals.length) return <p className="lede">No levers apply to this product.</p>;
  const maxPv = Math.max(...evals.map((x) => Math.abs(x.score.value)), 0.01);
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Lever</th><th className="r">Impact</th><th className="r">CO₂e per {noun}</th><th className="r">Price</th>
            <th className="r">PB</th><th className="r">PS</th><th className="r">PV</th><th>Noticed?</th><th>Noticeability (source)</th><th>What if</th>
          </tr>
        </thead>
        <tbody>
          {evals.map((x) => (
            <tr key={x.lever.id}>
              <td>
                <div className="lever-name">{x.lever.name} {x.lever.edits && <span className="chip part" title={x.lever.source}>AI idea</span>}</div>
                <div className="lever-note">{x.lever.note}</div>
                {x.lever.edits && <div className="lever-note">Edits: {x.lever.edits.map(describeEdit).join("; ")}</div>}
              </td>
              <td className="num">{signedPct(x.impactCut)}</td>
              <td className="num">{signedPct(x.co2Cut)}</td>
              <td className="num">{x.lever.pricePct > 0 ? "+" : ""}{x.lever.pricePct}%</td>
              <td className="num">{x.score.benefit.toFixed(2)}</td>
              <td className="num">{x.score.sacrifice.toFixed(2)}</td>
              <td className={`num strong ${x.score.value > 0 ? "good" : "bad"}`}>{signed(x.score.value)}<Bar pct={(Math.abs(x.score.value) / maxPv) * 100} color={x.score.value > 0 ? "var(--good)" : "var(--bad)"} /></td>
              <td>{x.aboveJnd ? <span className="chip warn">Above JND</span> : <span className="chip good">Below JND</span>}</td>
              <td className="notice-cell">
                {Object.keys(x.lever.sacrifice).length === 0 && !x.lever.citations ? (
                  <span className="cite assumed" title="No sacrifice dimension scored. Assumed unnoticed.">none, assumed</span>
                ) : (
                  [...new Set([...Object.keys(x.lever.sacrifice), ...Object.keys(x.lever.citations ?? {})])].map((d) => {
                    const c = x.lever.citations?.[d as PerceptionDim];
                    return (
                      <div key={d} className={`cite ${c ? "" : "assumed"}`} title={c?.quote ?? "No research citation yet"}>
                        {d} {x.lever.sacrifice[d as PerceptionDim] ?? 0}, {citationLabel(c)}
                      </div>
                    );
                  })
                )}
              </td>
              <td><button type="button" className="trybtn" aria-label={`Try ${x.lever.name} on the What if page`} onClick={() => onTry(x.lever.id)}>Try it</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
