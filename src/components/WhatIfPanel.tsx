import { useEffect, useMemo, useState } from "react";
import { categoryOf } from "../lib/categories";
import type { LcaResult, Lever, Product, PvSettings, Recommendation, Segment } from "../lib/types";
import { bestBySize, evaluateSelection, partialAdoption, type WhatIfRow } from "../lib/whatif";
import { signed, signedPct } from "./format";

/**
 * "What if we only ship part of it?" Pick any levers, or see every partial adoption of the
 * recommended bundle, with impact, price and perceived value recalculated for each.
 */
export function WhatIfPanel({ product, segment, settings, levers, rec, base, tried }: {
  product: Product; segment: Segment; settings: PvSettings; levers: Lever[]; rec: Recommendation | null; base: LcaResult;
  /** Lever sent over from the Levers page; n changes on every click. */
  tried: { id: string; n: number } | null;
}) {
  const recIds = useMemo(() => rec?.levers.map((l) => l.id) ?? [], [rec]);
  const [selected, setSelected] = useState<string[]>(recIds);
  useEffect(() => setSelected(recIds), [recIds]);
  useEffect(() => { if (tried) setSelected((s) => (s.includes(tried.id) ? s : [...s, tried.id])); }, [tried]);

  const cat = categoryOf(product);
  const ctx = { product, pool: levers, weights: segment.weights, settings };
  const applicable = useMemo(() => levers.filter((l) => l.applies(product)), [levers, product]);
  // Keep the recommended order first, then the rest, so levers apply in a stable order.
  const ordered = useMemo(() => [...recIds.filter((id) => selected.includes(id)), ...selected.filter((id) => !recIds.includes(id))], [recIds, selected]);
  const mine = useMemo(() => evaluateSelection({ ...ctx, ids: ordered, fullIds: recIds }), [ordered, recIds, product, levers, segment, settings]);
  const full = useMemo(() => (recIds.length ? evaluateSelection({ ...ctx, ids: recIds, fullIds: recIds }) : null), [recIds, product, levers, segment, settings]);
  const rows = useMemo(() => (recIds.length > 1 ? partialAdoption({ ...ctx, recIds }) : []), [recIds, product, levers, segment, settings]);
  const best = useMemo(() => bestBySize(rows), [rows]);

  const toggle = (id: string) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const co2 = (v: number) => `${(v * 1000).toFixed(v < 0.01 ? 2 : 1)} g`;

  const col = (label: string, r: WhatIfRow | null, isBase = false) => (
    <div className="wi-col">
      <div className="k">{label}</div>
      {isBase ? (
        <>
          <div className="v">baseline</div>
          <div className="hint">{co2(base.perWear.cc)} CO₂e per {cat.useNoun}</div>
          <div className="hint">${product.retailPrice.toFixed(2)}</div>
          <div className="hint">PV 0.00</div>
        </>
      ) : r ? (
        <>
          <div className={`v ${r.impactCut >= 0 ? "good" : "bad"}`}>{signedPct(r.impactCut)} impact</div>
          <div className="hint">{co2(r.co2PerUse)} CO₂e per {cat.useNoun} ({signedPct(r.co2Cut)})</div>
          <div className="hint">${r.newPrice.toFixed(2)} ({r.pricePct >= 0 ? "+" : ""}{r.pricePct.toFixed(1)}%)</div>
          <div className="hint">PV <b className={r.perceivedValue > 0 ? "good" : "bad"}>{signed(r.perceivedValue)}</b> = {r.benefit.toFixed(2)} − {r.sacrifice.toFixed(2)}</div>
          <div className={`hint ${r.jndOk ? "" : "bad"}`}>{r.jndOk ? "Sacrifices under their JND" : "A sacrifice is over its JND"}</div>
          {r.shareOfFull !== null && label !== "Recommended" && <div className="hint">Keeps {r.shareOfFull.toFixed(0)}% of the recommended cut</div>}
        </>
      ) : <div className="hint">No levers.</div>}
    </div>
  );

  return (
    <section className="panel sec" aria-labelledby="h-whatif">
      <h2 id="h-whatif">What if?</h2>
      <p className="lede">
        Teams rarely ship every change at once. Tick the levers you’d actually adopt and see how much of the impact cut,
        the price change and the perceived value you keep. Every combination gets its own LCA.
      </p>

      <div className="wi-compare">
        {col("Baseline", null, true)}
        {col("Your selection", selected.length ? mine : null)}
        {col("Recommended", full)}
      </div>
      {mine.conflict && <p className="hint bad">These can’t be combined: {mine.conflict}. The later one replaces the earlier one.</p>}
      {mine.skipped.length > 0 && <p className="hint">No longer applies once the others are in: {mine.skipped.join(", ")}.</p>}

      <details className="group" open>
        <summary><span className="gname">Choose levers</span><span className="hint meta"><span>{selected.length} selected</span><button type="button" className="linkbtn" onClick={() => setSelected(recIds)}>Reset to recommended</button><button type="button" className="linkbtn" onClick={() => setSelected([])}>Clear</button></span></summary>
        <div className="wi-levers">
          {applicable.map((l) => (
            <label key={l.id} className="inline">
              <input type="checkbox" checked={selected.includes(l.id)} onChange={() => toggle(l.id)} />
              {l.name}{recIds.includes(l.id) && <span className="chip good">recommended</span>}
            </label>
          ))}
        </div>
      </details>

      {rows.length > 0 && (
        <>
          <h3 className="mt">Partial adoption of the recommendation</h3>
          <p className="hint">
            Best single lever: <b>{best[0]?.names.join(" + ")}</b> keeps {best[0]?.shareOfFull?.toFixed(0)}% of the cut.
            {best[1] && <> Best pair: <b>{best[1].names.join(" + ")}</b> keeps {best[1].shareOfFull?.toFixed(0)}%.</>}
          </p>
          <div className="tablewrap">
            <table>
              <thead><tr><th>Levers adopted</th><th className="r">Impact</th><th className="r">Keeps</th><th className="r">CO₂e / {cat.useNoun}</th><th className="r">Price</th><th className="r">PV</th><th></th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.leverIds.join("+")} className={best.includes(r) ? "wi-best" : ""}>
                    <td>{r.names.join(" + ")}{!r.jndOk && <span className="chip warn">over JND</span>}</td>
                    <td className="num">{signedPct(r.impactCut)}</td>
                    <td className="num">{r.shareOfFull === null ? "–" : `${r.shareOfFull.toFixed(0)}%`}</td>
                    <td className="num">{signedPct(r.co2Cut)}</td>
                    <td className="num">{r.pricePct >= 0 ? "+" : ""}{r.pricePct.toFixed(1)}%</td>
                    <td className={`num strong ${r.perceivedValue > 0 ? "good" : "bad"}`}>{signed(r.perceivedValue)}</td>
                    <td><button type="button" className="linkbtn" onClick={() => setSelected(r.leverIds)}>Select</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {recIds.length === 1 && <p className="hint">The recommendation is a single lever; tick others above to compare alternatives.</p>}
    </section>
  );
}
