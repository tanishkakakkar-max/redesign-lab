import { CATEGORIES } from "../data/factors";
import { cutsPerWear } from "../lib/lca";
import { equationText } from "../lib/perceivedValue";
import type { LcaResult, Product, PvSettings, Recommendation, Segment } from "../lib/types";
import { signed, signedPct } from "./format";

export function RecommendationPanel({ product, base, rec, segment, settings }: {
  product: Product; base: LcaResult; rec: Recommendation | null; segment: Segment; settings: PvSettings;
}) {
  return (
    <section className="panel sec" aria-labelledby="h-rec">
      <h2 id="h-rec">Recommended redesign</h2>
      <p className="lede">
        Levers are added best-first while each still adds value and the combined price change stays under the JND,
        unless a lever's value is strong enough to justify crossing it.
      </p>
      {!rec ? (
        <p className="lede">No lever adds perceived value for {segment.name.toLowerCase()} customers at these settings. Try another segment or a higher price JND.</p>
      ) : (
        <Body product={product} base={base} rec={rec} segment={segment} settings={settings} />
      )}
    </section>
  );
}

function Body({ product, base, rec, segment, settings }: { product: Product; base: LcaResult; rec: Recommendation; segment: Segment; settings: PvSettings }) {
  const cuts = cutsPerWear(rec.result, base);
  return (
    <>
      <h3>
        {rec.levers.length} lever{rec.levers.length > 1 ? "s" : ""}:{" "}
        {rec.levers.map((l) => l.name + (rec.justifiedOverJnd.includes(l.id) ? " (crosses price JND, justified by value)" : "")).join(" · ")}
      </h3>
      <div className="verdict">
        <span><b className="good">{signedPct(rec.impactCut)}</b> <span className="hint">overall impact per wear</span></span>
        <span><b>{signed(rec.score.value)}</b> <span className="hint">perceived value</span></span>
        <span><b>${rec.newPrice.toFixed(2)}</b> <span className="hint">new price ({rec.pricePct >= 0 ? "+" : ""}{rec.pricePct.toFixed(1)}% from ${product.retailPrice.toFixed(2)})</span></span>
      </div>
      <div className="compare">
        {CATEGORIES.map((c) => (
          <div className="cmp" key={c.key}>
            <div className="k">{c.name}</div>
            <div className={`v ${cuts[c.key] >= 0 ? "good" : "bad"}`}>{signedPct(cuts[c.key])} <span className="hint">per wear</span></div>
          </div>
        ))}
      </div>
      <h3 className="mt">The equation</h3>
      <pre className="eq">{`PV = PB − PS   (segment: ${segment.name}, price JND ${settings.priceJnd}%)\n\n${equationText(rec.score)}`}</pre>
      <p className="hint">Impact is the average change per wear across all six categories. Noticeability scores are placeholders until JND research is added.</p>
    </>
  );
}
