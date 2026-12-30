import { useEffect, useMemo, useRef, useState } from "react";
import type { RoleId } from "../data/personas";
import type { ChangeRow } from "../lib/changeTable";
import type { CitationStore } from "../lib/citations";
import {
  type Critic, type CritiqueRequest, type CritiqueResponse, critiqueRound, decide, type Decision, describeRevision, effectiveVerdict,
  evaluate, type FinalOutput, finalOutput, isDone, type LoopState, loopLog, offlineCritic, type PanelEntry, type RoundLog, runAuto, startLoop,
} from "../lib/critiqueLoop";
import { BEHAVIOUR_INFO } from "../lib/design";
import type { LcaResult, Lever, Product, PvSettings, Segment } from "../lib/types";
import { apiFetch } from "./api";
import { signed, signedPct } from "./format";

type Mode = "interactive" | "auto";

/** The visitor has no access code, so Claude is off limits for this run. */
class NoAccess extends Error {}

async function serverCritic(req: CritiqueRequest): Promise<CritiqueResponse & { critic?: "claude" | "offline"; warning?: string }> {
  const res = await apiFetch("/api/critique", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
  if (res.status === 401) throw new NoAccess();
  if (!res.ok) throw new Error(`Critique server returned ${res.status}`);
  return res.json();
}

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const VERDICT_LABEL = { accept: "Accept", "accept-tradeoff": "Accept + trade-off", reject: "Reject" } as const;
const VERDICT_CLASS = { accept: "good", "accept-tradeoff": "part", reject: "bad" } as const;
const STATUS_LABEL: Record<string, string> = {
  satisfied: "Satisfied", "round-limit": "Round limit reached", "not-worth-it": "Not worth it", stopped: "Stopped",
};

export function CritiquePanel({ product, segment, settings, levers, citations, onResult }: {
  product: Product; segment: Segment; settings: PvSettings; base: LcaResult; levers: Lever[];
  citations?: CitationStore; onResult?: (log: ReturnType<typeof loopLog>) => void;
}) {
  const [mode, setMode] = useState<Mode>("interactive");
  const [roundLimit, setRoundLimit] = useState(5);
  const [loop, setLoop] = useState<LoopState | null>(null);
  const [running, setRunning] = useState(false);
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const usedRef = useRef("");
  const builtInRef = useRef(false); // set once a visitor skips the access code, so later rounds do not ask again

  // Inputs changed: the old loop no longer describes this product.
  useEffect(() => { setLoop(null); setError(""); }, [product, segment, settings, levers]);

  const critic: Critic = async (req) => {
    if (builtInRef.current) return offlineCritic(req);
    try {
      const r = await serverCritic(req);
      usedRef.current = r.critic === "claude" ? "Claude" : "built-in critic (Claude is not set up on this server)";
      if (r.warning) setError(r.warning);
      return r;
    } catch (e) {
      builtInRef.current = e instanceof NoAccess;
      usedRef.current = builtInRef.current ? "built-in critic (Claude needs an access code)" : "built-in critic (Claude could not be reached)";
      return offlineCritic(req);
    }
  };

  function finish(s: LoopState) {
    setSource(usedRef.current);
    if (isDone(s.status)) onResult?.(loopLog(s, { critic: usedRef.current, mode }));
  }

  async function start() {
    setRunning(true); setError(""); builtInRef.current = false;
    try {
      let s = startLoop({ product, segment, settings, pool: levers, roundLimit, citations });
      setLoop(s);
      if (isDone(s.status)) { finish(s); return; }
      s = mode === "auto" ? await runAuto(s, critic, setLoop) : await critiqueRound(s, critic);
      setLoop(s); finish(s);
    } catch (e) { setError((e as Error).message); }
    finally { setRunning(false); }
  }

  async function continueWith(d: Decision) {
    if (!loop) return;
    setRunning(true); setError("");
    try {
      let s = decide(loop, d);
      setLoop(s);
      if (!isDone(s.status)) { s = await critiqueRound(s, critic); setLoop(s); }
      finish(s);
    } catch (e) { setError((e as Error).message); }
    finally { setRunning(false); }
  }

  const final = useMemo(() => (loop && isDone(loop.status) ? finalOutput(loop) : null), [loop]);
  const awaiting = loop?.status === "awaiting-user" ? loop.rounds[loop.rounds.length - 1] : null;

  return (
    <section className="panel sec" aria-labelledby="h-crit">
      <h2 id="h-crit">Critique loop</h2>
      <p className="lede">
        Five personas stress-test the recommended redesign round by round: a price-sensitive regular, a convenience-first
        user, a habit-driven loyalist, a lapsed eco-intender and a business-side critic. Each gives one objection and a
        verdict against the JND change table, and the panel proposes one revision that changes the design, which gets a
        real LCA. Accepts after a reject only count if the design changed.
      </p>

      <details className="group" open>
        <summary><span className="gname">Panel</span><span className="hint">five roles from the redesign-critique-loop skill, adapted to this product and segment</span></summary>
        <ul className="personas">
          {(loop?.personas ?? startLoop({ product, segment, settings, pool: levers }).personas).map((p) => (
            <li key={p.role}>
              <b>{p.name}</b> <span className={`chip ${p.kind === "business" ? "part" : "good"}`}>{p.kind}</span>
              <div className="hint">{p.profile}</div>
              <div className="hint">“{p.quote}”</div>
            </li>
          ))}
        </ul>
      </details>

      <div className="controls">
        <div className="seg" role="group" aria-label="Mode">
          <button type="button" aria-pressed={mode === "interactive"} onClick={() => setMode("interactive")} disabled={running}>Interactive</button>
          <button type="button" aria-pressed={mode === "auto"} onClick={() => setMode("auto")} disabled={running}>Automatic</button>
        </div>
        <label>Round limit
          <input type="number" min={1} max={10} value={roundLimit} disabled={running}
            onChange={(e) => setRoundLimit(Math.max(1, Math.min(10, Number(e.target.value) || 5)))} />
        </label>
        <button type="button" className="btn" onClick={start} disabled={running}>{running && !loop?.rounds.length ? "Running…" : loop ? "Restart" : "Start critique"}</button>
        {loop && loop.rounds.length > 0 && (
          <button type="button" className="btn secondary"
            onClick={() => download(`critique-${product.name.replace(/\W+/g, "-").toLowerCase()}-${segment.id}.json`, loopLog(loop, { critic: usedRef.current || source, mode }))}>
            Download log (JSON)
          </button>
        )}
      </div>
      <p className="hint">
        {mode === "interactive" ? "Interactive: the loop pauses after every round so you can accept the revision, overrule a persona, argue back, or change direction." : "Automatic: every valid revision is accepted until the panel is satisfied or the round limit is hit."}
      </p>
      {error && <p className="hint bad" role="status">{error}</p>}
      {loop && !loop.rounds.length && isDone(loop.status) && <p className="hint bad">{loop.statusReason}</p>}

      {loop && loop.rounds.length > 0 && (
        <ol className="rounds">
          {loop.rounds.map((r, i) => (
            <Round key={r.round} r={r} latest={i === loop.rounds.length - 1} pool={loop.pool} />
          ))}
        </ol>
      )}

      {running && loop && loop.rounds.length > 0 && <p className="hint">The panel is deliberating…</p>}
      {awaiting && !running && <DecisionForm key={awaiting.round} loop={loop!} round={awaiting} onDecide={continueWith} />}
      {loop && loop.status === "ready" && loop.statusReason && !running && <p className="hint">{loop.statusReason}</p>}
      {final && loop && <Final f={final} status={loop.status} reason={loop.statusReason} critic={source} />}
    </section>
  );
}

/** Over the JND is good for a benefit and bad for a sacrifice; a neutral change is neither. */
function statusTone(r: ChangeRow) {
  if (r.direction !== "benefit" && r.direction !== "sacrifice") return "quiet";
  return (r.direction === "sacrifice") === (r.status === "over") ? "warn" : "good";
}

function ChangeTable({ rows }: { rows: ChangeRow[] }) {
  if (!rows.length) return <p className="hint">No attribute changes.</p>;
  return (
    <div className="tablewrap">
      <table className="change">
        <thead><tr><th>Attribute</th><th>Baseline</th><th>Redesign</th><th className="r">Change</th><th>Benefit / sacrifice</th><th>JND</th><th>Source</th><th>Over / under</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>{r.attribute}</td><td>{r.baseline}</td><td>{r.redesign}</td>
              <td className="num">{r.changePct === null ? "–" : `${r.changePct > 0 ? "+" : ""}${r.changePct.toFixed(1)}%`}</td>
              <td>{r.direction}</td><td>{r.thresholdLabel}</td>
              <td className={r.assumed ? "cite assumed" : "cite"}>{r.source}</td>
              <td>{r.status === "n/a" ? "–" : <span className={`chip ${statusTone(r)}`}>{r.status}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PanelTable({ panel }: { panel: PanelEntry[] }) {
  return (
    <ul className="objections">
      {panel.map((p) => {
        const v = effectiveVerdict(p);
        return (
          <li key={p.role}>
            <b>{p.persona}</b> <span className={`chip ${VERDICT_CLASS[v]}`}>{VERDICT_LABEL[v]}</span>
            {p.overruled && <span className="chip warn">overruled</span>}
            {p.objection && <> {p.objection}</>}
            {p.tradeoff && <span className="hint"> Trade-off: {p.tradeoff}</span>}
            {p.adjustment && <span className="pct">{p.adjustment.target} · {p.adjustment.dimension} {p.adjustment.delta > 0 ? "+" : ""}{p.adjustment.delta}</span>}
            {p.behaviour && <div className="hint">Behaviour: {BEHAVIOUR_INFO[p.behaviour.key].label} = {p.behaviour.value} ({p.behaviour.confidence}). {p.behaviour.reason}</div>}
            {p.citation && <span className="cite"> ({p.citation.paper}, p. {p.citation.page})</span>}
            {p.enforced && <div className="hint bad">{p.enforced}</div>}
            {p.overruled && <div className="hint">Overruled: {p.overruled}</div>}
          </li>
        );
      })}
    </ul>
  );
}

function Round({ r, latest, pool }: { r: RoundLog; latest: boolean; pool: Lever[] }) {
  const rejects = r.panel.filter((p) => effectiveVerdict(p) === "reject").length;
  return (
    <li className="round">
      <div className="round-head">
        <h3>Round {r.round}</h3>
        <span className={`chip ${rejects ? "warn" : "good"}`}>{rejects ? `${rejects} reject${rejects > 1 ? "s" : ""}` : "All accept"}</span>
        <span className="hint meta"><span>PV {signed(r.designSummary.perceivedValue)}</span><span>impact {signedPct(r.designSummary.impactCut)}</span><span>price {r.designSummary.pricePct >= 0 ? "+" : ""}{r.designSummary.pricePct.toFixed(1)}%</span></span>
      </div>
      <p className="hint">Design: {r.designSummary.levers.map((l) => l.name).join(" + ") || "none"}{r.design.priceOffsetPct ? `, price offset ${r.design.priceOffsetPct > 0 ? "+" : ""}${r.design.priceOffsetPct} pts` : ""}</p>
      {r.behaviourNotes.length > 0 && <p className="hint">LCA adjusted for behaviour: {r.behaviourNotes.join(" ")}</p>}
      <details open={latest}>
        <summary className="hint">Change table ({r.changeTable.length} rows), JND rule: {r.jnd.ok ? "passes" : "fails"}</summary>
        <ChangeTable rows={r.changeTable} />
        <p className={`hint ${r.jnd.ok ? "" : "bad"}`}>{r.jnd.reason}</p>
      </details>
      {r.summary && <p>{r.summary}</p>}
      <PanelTable panel={r.panel} />
      <p className="revision">
        <b>Revision:</b> {describeRevision(r.revision, pool)}{r.revision.reason ? `. ${r.revision.reason}` : ""}
        {!r.revisionValid && r.revision.kind !== "none" && <span className="hint bad"> Invalid: {r.revisionNote}</span>}
        {r.decision && <span className="hint"> · {r.decision.designChanged ? (r.decision.direction ? "You changed direction." : "Accepted.") : r.revision.kind === "none" ? "" : "Not applied."}{r.decision.counter ? ` Your counterargument: “${r.decision.counter}”` : ""}</span>}
      </p>
    </li>
  );
}

function DecisionForm({ loop, round, onDecide }: { loop: LoopState; round: RoundLog; onDecide: (d: Decision) => void }) {
  const [accept, setAccept] = useState(round.revisionValid);
  const [overrule, setOverrule] = useState<Record<string, string | null>>({});
  const [counter, setCounter] = useState("");
  const [redirect, setRedirect] = useState(false);
  const [ids, setIds] = useState<string[]>(loop.design.leverIds);
  const [offset, setOffset] = useState(loop.design.priceOffsetPct);
  const product = evaluate({ ...loop, design: { leverIds: [], priceOffsetPct: 0 } }).product;
  const choices = loop.pool.filter((l) => l.applies(product) || ids.includes(l.id));
  const rejects = round.panel.filter((p) => p.verdict === "reject");

  const decision = (stop = false): Decision => ({
    revision: accept ? "accept" : "reject",
    overrules: Object.entries(overrule).filter(([, v]) => v !== null).map(([role, reason]) => ({ role: role as RoleId, reason: reason || "Overruled by the user." })),
    counter: counter.trim() || undefined,
    direction: redirect ? { leverIds: ids, priceOffsetPct: offset } : undefined,
    stop,
  });

  return (
    <div className="decision">
      <h3>Your call on round {round.round}</h3>
      <fieldset className="plain">
        <label className="inline"><input type="radio" name="rev" checked={accept} disabled={!round.revisionValid || redirect} onChange={() => setAccept(true)} />Accept the revision{round.revisionValid ? `: ${describeRevision(round.revision, loop.pool)}` : " (none valid)"}</label>
        <label className="inline"><input type="radio" name="rev" checked={!accept} disabled={redirect} onChange={() => setAccept(false)} />Keep the current design</label>
      </fieldset>
      {rejects.length > 0 && (
        <fieldset className="plain">
          <legend className="hint">Overrule a persona (logged as unresolved)</legend>
          {rejects.map((p) => (
            <div key={p.role} className="overrule">
              <label className="inline"><input type="checkbox" checked={overrule[p.role] != null}
                onChange={(e) => setOverrule({ ...overrule, [p.role]: e.target.checked ? "" : null })} />{p.persona}</label>
              {overrule[p.role] != null && <input placeholder="Why (optional)" value={overrule[p.role] ?? ""} onChange={(e) => setOverrule({ ...overrule, [p.role]: e.target.value })} />}
            </div>
          ))}
        </fieldset>
      )}
      <label>Counterargument for the panel (optional; arguments alone don't flip a verdict)
        <textarea rows={2} value={counter} maxLength={1000} onChange={(e) => setCounter(e.target.value)} />
      </label>
      <details className="group" open={redirect} onToggle={(e) => setRedirect((e.target as HTMLDetailsElement).open)}>
        <summary><span className="gname">Change direction</span><span className="hint">pick the levers and price yourself</span></summary>
        <div className="levers-pick">
          {choices.map((l) => (
            <label key={l.id} className="inline"><input type="checkbox" checked={ids.includes(l.id)}
              onChange={(e) => setIds(e.target.checked ? [...ids, l.id] : ids.filter((x) => x !== l.id))} />{l.name}</label>
          ))}
        </div>
        <label>Price offset (percentage points)
          <input type="number" step={0.5} min={-20} max={20} value={offset} onChange={(e) => setOffset(Number(e.target.value) || 0)} />
        </label>
      </details>
      <div className="controls">
        <button type="button" className="btn" onClick={() => onDecide(decision())}>Continue</button>
        <button type="button" className="btn secondary" onClick={() => onDecide(decision(true))}>Stop and show the result</button>
      </div>
    </div>
  );
}

function Final({ f, status, reason, critic }: { f: FinalOutput; status: string; reason: string; critic: string }) {
  return (
    <div className="final">
      <h3>{STATUS_LABEL[status] ?? status}: {f.recommendation}</h3>
      <p className="hint">{reason}{critic ? ` · Critic: ${critic}` : ""}</p>

      <h3 className="mt">1. Final redesign</h3>
      <p>{f.finalRedesign.levers.join(" + ") || "No levers (baseline)"}. Price {f.finalRedesign.priceChangePct >= 0 ? "+" : ""}{f.finalRedesign.priceChangePct.toFixed(1)}% (${f.finalRedesign.newPrice.toFixed(2)}), impact {signedPct(f.finalRedesign.impactCut)} per use.</p>

      <h3 className="mt">2. Final change table</h3>
      <ChangeTable rows={f.changeTable} />
      <p className={`hint ${f.jnd.ok ? "" : "bad"}`}>{f.jnd.reason}</p>

      <h3 className="mt">3. Behaviour parameters for the LCA</h3>
      {f.behaviour.length ? (
        <ul className="objections">
          {f.behaviour.map((b) => <li key={b.key}><b>{b.label}</b>: {b.value} ({b.confidence} confidence, from {b.persona} in round {b.round}). {b.reason}{b.feedsLca ? " (fed into the LCA)" : " (reported, not in the LCA)"}</li>)}
        </ul>
      ) : <p className="hint">No behaviour estimates were made.</p>}
      {f.behaviourNotes.length > 0 && <p className="hint">{f.behaviourNotes.join(" ")}</p>}

      <h3 className="mt">4. Value equation</h3>
      <p className="hint">Segment weights: {Object.entries(f.valueEquation.weights).map(([k, v]) => `${k} ${v}`).join(", ")}</p>
      <pre className="eq">{f.valueEquation.equation}</pre>
      {f.valueEquation.trace.some((t) => t.adjustedBy.length) && (
        <ul className="objections">{f.valueEquation.trace.filter((t) => t.adjustedBy.length).map((t) => <li key={t.term}><b>{t.term}</b>: {t.adjustedBy.join("; ")}</li>)}</ul>
      )}

      <h3 className="mt">5. Decision trail</h3>
      <ol className="trail">
        {f.decisionTrail.map((t) => (
          <li key={t.round}>
            Round {t.round} (PV {signed(t.perceivedValue)}): {t.objections.filter((o) => o.verdict === "reject").map((o) => `${o.persona}: ${o.objection}`).join(" | ") || "no rejections"}
            {" → "}{t.revision}{t.revisionAccepted ? " (applied)" : ""}
            {t.verdictChanges.length > 0 && <span className="hint"> · {t.verdictChanges.map((c) => `${c.persona} ${c.from} → ${c.to}`).join(", ")}</span>}
            {t.counter && <span className="hint"> · Your counterargument: “{t.counter}”</span>}
          </li>
        ))}
      </ol>

      <h3 className="mt">6. Unresolved issues and assumptions</h3>
      <ul className="objections">
        {f.unresolved.rejects.map((r) => <li key={r.persona}><b>{r.persona}</b> still rejects: {r.objection}</li>)}
        {f.unresolved.jnd && <li className="bad">{f.unresolved.jnd}</li>}
        {f.unresolved.overrules.map((o) => <li key={o}>{o}</li>)}
        {f.unresolved.assumptions.map((a) => <li key={a} className="hint">{a}</li>)}
        {f.unresolved.skippedLevers.map((s) => <li key={s} className="hint">Lever {s} no longer applies and was skipped.</li>)}
        {f.unresolved.notEvaluated && <li>{f.unresolved.notEvaluated}</li>}
      </ul>

      <h3 className="mt">7. Next step</h3>
      <p>{f.nextTest}</p>
    </div>
  );
}
