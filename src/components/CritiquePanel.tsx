import { useEffect, useState } from "react";
import { type CritiqueRequest, type CritiqueResponse, type LoopResult, offlineCritic, type RoundLog, runCritiqueLoop } from "../lib/critiqueLoop";
import { LEVERS } from "../lib/levers";
import { equationText } from "../lib/perceivedValue";
import type { LcaResult, Lever, Product, PvSettings, Segment } from "../lib/types";
import { signed, signedPct } from "./format";

type CriticSource = "claude" | "offline";

async function serverCritic(req: CritiqueRequest): Promise<CritiqueResponse & { critic?: CriticSource; warning?: string }> {
  const res = await fetch("/api/critique", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
  if (!res.ok) throw new Error(`Critique server returned ${res.status}`);
  return res.json();
}

const nameOf = (id: string) => LEVERS.find((l) => l.id === id)?.name ?? id;

export function CritiquePanel({ product, segment, settings, levers }: { product: Product; segment: Segment; settings: PvSettings; base: LcaResult; levers?: Lever[] }) {
  const [running, setRunning] = useState(false);
  const [rounds, setRounds] = useState<RoundLog[]>([]);
  const [result, setResult] = useState<LoopResult | null>(null);
  const [source, setSource] = useState<string>("");
  const [error, setError] = useState("");
  const [maxRounds, setMaxRounds] = useState(4);

  // Inputs changed: the old loop no longer describes this product.
  useEffect(() => { setRounds([]); setResult(null); setError(""); }, [product, segment, settings, levers]);

  async function run() {
    setRunning(true); setRounds([]); setResult(null); setError("");
    let used: string = "";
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
        product, segment, settings, critic, maxRounds, levers,
        equationOf: (r) => equationText(r.score),
        onRound: (log) => setRounds((rs) => [...rs, log]),
      });
      setResult(res);
      setSource(used);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="panel sec" aria-labelledby="h-crit">
      <h2 id="h-crit">Critique loop</h2>
      <p className="lede">
        A panel of skeptical customer personas and one business persona attacks the recommended bundle. Each objection
        raises a lever's perceived-sacrifice score, the bundle is rebuilt, and the loop repeats until the design holds.
      </p>
      <div className="controls">
        <button type="button" className="btn" onClick={run} disabled={running}>{running ? "Running…" : "Run critique loop"}</button>
        <label>Max rounds
          <input id="rounds" type="number" min={1} max={8} value={maxRounds} onChange={(e) => setMaxRounds(Math.max(1, Math.min(8, Number(e.target.value) || 1)))} />
        </label>
      </div>
      {error && <p className="hint bad" role="status">{error}</p>}

      {rounds.length > 0 && (
        <ol className="rounds">
          {rounds.map((r) => (
            <li key={r.round} className="round">
              <div className="round-head">
                <h3>Round {r.round}</h3>
                <span className={`chip ${r.critique.verdict === "holds" ? "good" : "warn"}`}>{r.critique.verdict === "holds" ? "Holds" : "Revise"}</span>
                <span className="hint">PV {signed(r.perceivedValue)} · impact {signedPct(r.impactCut)}</span>
              </div>
              <p className="hint">Bundle: {r.bundleIds.map(nameOf).join(" · ")}</p>
              {r.critique.summary && <p>{r.critique.summary}</p>}
              {r.critique.objections.length > 0 && (
                <ul className="objections">
                  {r.critique.objections.map((o, i) => (
                    <li key={i}>
                      <b>{o.persona}</b> on <i>{nameOf(o.leverId)}</i>: {o.reason}{" "}
                      <span className="pct">{o.dimension} {o.delta > 0 ? "+" : ""}{o.delta}</span>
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
            {result.stoppedBecause === "holds" ? "Final design holds up" : result.stoppedBecause === "max-rounds" ? "Stopped at max rounds" : "No bundle survived"}
          </h3>
          {result.final && (
            <p>
              {result.final.levers.map((l) => l.name).join(" · ")}. Impact {signedPct(result.final.impactCut)} per wear, PV{" "}
              {signed(result.final.score.value)}, price {result.final.pricePct >= 0 ? "+" : ""}{result.final.pricePct.toFixed(1)}%.
            </p>
          )}
          <p className="hint">Critic: {source}</p>
        </div>
      )}
    </section>
  );
}
