import { EF_CATEGORIES, EF_GROUPS } from "../data/ef";
import { categoryOf } from "../lib/categories";
import { averageCut, cutsPerWear, singleScoreCut } from "../lib/lca";
import { equationText } from "../lib/perceivedValue";
import type { LcaResult, Product, PvSettings, Recommendation, Segment } from "../lib/types";
import { signed, signedPct } from "./format";
import { BeforeAfter, Figure } from "./visuals";

export function RecommendationPanel({ product, base, rec, segment, settings }: {
  product: Product; base: LcaResult; rec: Recommendation | null; segment: Segment; settings: PvSettings;
}) {
  return (
    <>
    <section className="hero" aria-labelledby="h-rec">
      <h2 id="h-rec">Recommended redesign</h2>
      <p className="lede">
        Levers are added best-first while each still adds value and the combined price change stays under the JND,
        unless a lever’s value is strong enough to justify crossing it.
      </p>
      {!rec ? (
        <p className="lede">No lever adds perceived value for {segment.name.toLowerCase()} customers at these settings. Try another segment or a higher price JND.</p>
      ) : (
        <Verdict product={product} rec={rec} settings={settings} />
      )}
    </section>
    {rec && <Body product={product} base={base} rec={rec} segment={segment} settings={settings} />}
    </>
  );
}

function Verdict({ product, rec, settings }: { product: Product; rec: Recommendation; settings: PvSettings }) {
  const noun = categoryOf(product).useNoun;
  return (
    <>
      <h3>
        {rec.levers.length} lever{rec.levers.length > 1 ? "s" : ""}:{" "}
        {rec.levers.map((l) => l.name + (rec.justifiedOverJnd.includes(l.id) ? " (crosses price JND, justified by value)" : "")).join(" + ")}
      </h3>
      <div className="verdict">
        <span><b><Figure value={rec.impactCut} format={(x) => signedPct(x)} /></b> <span className="hint">{settings.impactMetric === "average" ? "average impact" : "EF single score"} per {noun}</span></span>
        <span><b><Figure value={rec.score.value} format={(x) => signed(x)} /></b> <span className="hint">perceived value</span></span>
        <span><b><Figure value={rec.newPrice} format={(x) => `$${x.toFixed(2)}`} /></b> <span className="hint">new price ({rec.pricePct >= 0 ? "+" : ""}{rec.pricePct.toFixed(1)}% from ${product.retailPrice.toFixed(2)})</span></span>
      </div>
    </>
  );
}

function Body({ product, base, rec, segment, settings }: { product: Product; base: LcaResult; rec: Recommendation; segment: Segment; settings: PvSettings }) {
  const noun = categoryOf(product).useNoun;
  const cuts = cutsPerWear(rec.result, base);
  return (
    <>
      <section className="panel sec" aria-labelledby="h-ba">
      <h2 id="h-ba">Today and after</h2>
      <BeforeAfter product={product} base={base} rec={rec} />
      <p className="hint">
        EF single score {signedPct(singleScoreCut(rec.result, base))} per {noun}; legacy 6-indicator average {signedPct(averageCut(rec.result, base))}.
        Perceived value uses the {settings.impactMetric === "average" ? "legacy average" : "EF single score"}.
      </p>
      <details className="group mt8">
        <summary><span className="gname">Change in all 16 impact categories</span></summary>
        {EF_GROUPS.map((g) => (
        <div key={g}>
          <div className="cmp-group">{g}</div>
          <div className="compare">
            {EF_CATEGORIES.filter((c) => c.group === g).map((c) => (
              <div className="cmp" key={c.key}>
                <div className="k">{c.name}{c.basis === "proxy" ? " (proxy)" : ""}</div>
                <div className={`v ${cuts[c.key] >= 0 ? "good" : "bad"}`}>{signedPct(cuts[c.key])} <span className="hint">per {noun}</span></div>
              </div>
            ))}
          </div>
        </div>
        ))}
        <p className="hint mt8">Proxy categories scale with climate change, so they move together with it.</p>
      </details>
      </section>
      <section className="panel sec" aria-labelledby="h-eq">
      <h2 id="h-eq">The equation</h2>
      <pre className="eq">{`PV = PB − PS   (segment: ${segment.name}, price JND ${settings.priceJnd}%)\n\n${equationText(rec.score)}`}</pre>
      <p className="hint">Noticeability scores marked “assumed” have no research citation yet (see <a href="#/sources">Research evidence</a>).</p>
      </section>
    </>
  );
}
