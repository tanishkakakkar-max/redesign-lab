import { useEffect, useState } from "react";
import { personasFor } from "../data/personas";
import {
  type CritiqueRequest, type CritiqueResponse, HOLD_ROUNDS, type LoopResult, loopLog, offlineCritic, type RoundLog, runCritiqueLoop,
} from "../lib/critiqueLoop";
import { leversFor } from "../lib/categories";
import { buildVariant } from "../lib/levers";
import { equationText } from "../lib/perceivedValue";
import type { LcaResult, Lever, Product, PvSettings, Segment } from "../lib/types";
import { apiFetch } from "./api";
import { signed, signedPct } from "./format";

type CriticSource = "claude" | "offline";

async function serverCritic(req: CritiqueRequest): Promise<CritiqueResponse & { critic?: CriticSource; warning?: string }> {
  const res = await apiFetch("/api/critique", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
  if (!res.ok) throw new Error(`Critique server returned ${res.status}`);
  return res.json();
}

function nameOf(id: string, levers: Lever[]): string {
  const l = levers.find((x) => x.id === id) ;
  if (l) return l.name;
  const [base, amt] = id.split("@");
  return buildVariant(base, Number(amt))?.name ?? id;
}

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CritiquePanel({ product, segment, settings, levers, onResult }: {
  product: Product; segment: Segment; settings: PvSettings; base: LcaResult; levers?: Lever[]; onResult?: (log: ReturnType<typeof loopLog>) => void;
}) {
  const [running, setRunning] = useState(false);
  const [rounds, setRounds] = useState<RoundLog[]>([]);
  const [result, setResult] = useState<LoopResult | null>(null);
  const [source, setSource] = useState<string>("");
  const [error, setError] = useState("");
  const [maxRounds, setMaxRounds] = useState(6);
  const personas = personasFor(segment.id);
  const pool = levers ?? leversFor(product);

  // Inputs changed: the old loop no longer describes this product.
  useEffect(() => { setRounds([]); setResult(null); setError(""); }, [product, segment, settings, levers]);

  async function run() {
    setRunning(true); setRounds([]); setResult(null); setError("");
    let used = "";
    const critic = async (req: CritiqueRequest) => {
      try {
        const r = await serverCritic(req);
        used = r.critic === "claude" ? "Claude" : "offline critic (no API key on the server)";
        if (r.warning) setError(r.warning);
        return r;
      } catch {
        used = "offline critic (API server not running)";
        return offlineCritic(req);
      }
    };
    try {
      const res = await runCritiqueLoop({
        product, segment, settings, critic, maxRounds, levers: pool, personas,
        equationOf: (r) => equationText(r.score),
        onRound: (log) => setRounds((rs) => [...rs, log]),
      });
      setResult(res);
      setSource(used);
      onResult?.(loopLog(res, { product, segment, settings, personas, critic: used }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const all = result?.adjustedLevers ?? pool;

  return (
    <section className="panel sec" aria-labelledby="h-crit">
      <h2 id="h-crit">Critique loop</h2>
      <p className="lede">
        The {segment.name.toLowerCase()} personas and the business persona attack the recommended bundle. Customers raise
        objections that change perceived-sacrifice scores; the business persona can veto a lever; anyone can propose a
        variant (for example a smaller recycled share), which gets its own LCA. The loop stops once the design holds for
        {" "}{HOLD_ROUNDS} rounds in a row.
      </p>

      <details className="group">
        <summary><span className="gname">Panel ({personas.length})</span><span className="hint">edit in src/data/personas.ts</span></summary>
        <ul className="personas">
          {personas.map((p) => (
            <li key={p.id}>
              <b>{p.name}</b> <span className={`chip ${p.kind === "business" ? "part" : "good"}`}>{p.kind}</span>
              <span className="hint"> cares about {p.priorities.join(", ")}</span>
              <div className="hint">“{p.quote}”</div>
            </li>
          ))}
        </ul>
      </details>

      <div className="controls">
        <button type="button" className="btn" onClick={run} disabled={running}>{running ? "Running…" : "Run critique loop"}</button>
        <label>Max rounds
          <input id="rounds" type="number" min={2} max={10} value={maxRounds} onChange={(e) => setMaxRounds(Math.max(2, Math.min(10, Number(e.target.value) || 2)))} />
        </label>
        {result && (
          <button type="button" className="btn secondary"
            onClick={() => download(`critique-${product.name.replace(/\W+/g, "-").toLowerCase()}-${segment.id}.json`,
              loopLog(result, { product, segment, settings, personas, critic: source }))}>
            Download log (JSON)
          </button>
        )}
      </div>
      {error && <p className="hint bad" role="status">{error}</p>}

      {rounds.length > 0 && (
        <ol className="rounds">
          {rounds.map((r) => (
            <li key={r.round} className="round">
              <div className="round-head">
                <h3>Round {r.round}</h3>
                <span className={`chip ${r.holds ? "good" : "warn"}`}>{r.holds ? "Holds" : "Revise"}</span>
                <span className="hint">PV {signed(r.perceivedValue)} · impact {signedPct(r.impactCut)} · price {r.pricePct >= 0 ? "+" : ""}{r.pricePct.toFixed(1)}%</span>
              </div>
              <p className="hint">Bundle: {r.bundleIds.map((id) => nameOf(id, all)).join(" · ")}</p>
              {r.critique.summary && <p>{r.critique.summary}</p>}
              {(r.critique.objections.length > 0 || (r.critique.vetoes?.length ?? 0) > 0 || (r.critique.variants?.length ?? 0) > 0) && (
                <ul className="objections">
                  {r.critique.vetoes?.map((v, i) => (
                    <li key={`v${i}`}>
                      <span className="chip bad">veto</span> <b>{v.persona}</b> on <i>{nameOf(v.leverId, all)}</i>: {v.reason}
                      {!r.applied.vetoed.includes(v.leverId) && <span className="hint"> (not applied)</span>}
                    </li>
                  ))}
                  {r.critique.variants?.map((v, i) => {
                    const ok = !r.applied.rejectedVariants.includes(v);
                    return (
                      <li key={`n${i}`}>
                        <span className="chip part">variant</span> <b>{v.persona}</b> proposes <i>{nameOf(`${v.baseLeverId}@${Math.round(v.amount)}`, all)}</i>: {v.reason}
                        {!ok && <span className="hint bad"> (rejected: out of range)</span>}
                      </li>
                    );
                  })}
                  {r.critique.objections.map((o, i) => (
                    <li key={i}>
                      <b>{o.persona}</b> on <i>{nameOf(o.leverId, all)}</i>: {o.reason}{" "}
                      <span className="pct">{o.target === "benefit" ? "benefit" : "sacrifice"} · {o.dimension} {o.delta > 0 ? "+" : ""}{o.delta}</span>
                      {o.citation && <span className="cite"> ({o.citation.paper}, p. {o.citation.page})</span>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}

      {result && (
        <div className="final">
          <h3>
            {result.stoppedBecause === "holds" ? `Final design held for ${HOLD_ROUNDS} rounds` : result.stoppedBecause === "max-rounds" ? "Stopped at max rounds" : "No bundle survived"}
          </h3>
          {result.final && (
            <p>
              {result.final.levers.map((l) => l.name).join(" · ")}. Impact {signedPct(result.final.impactCut)} per wear, PV{" "}
              {signed(result.final.score.value)}, price {result.final.pricePct >= 0 ? "+" : ""}{result.final.pricePct.toFixed(1)}%.
            </p>
          )}
          {result.vetoed.length > 0 && <p className="hint">Vetoed: {result.vetoed.map((id) => nameOf(id, all)).join(", ")}</p>}
          <p className="hint">Critic: {source}</p>
        </div>
      )}
    </section>
  );
}
