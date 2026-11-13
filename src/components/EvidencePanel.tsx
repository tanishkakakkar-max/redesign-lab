import { useEffect, useState } from "react";
import { type CitationStore, type CitedValue, citationLabel } from "../lib/citations";
import type { Hit } from "../lib/retrieval";
import type { Lever, PerceptionDim, PvSettings } from "../lib/types";
import { apiFetch } from "./api";

const DIMS: PerceptionDim[] = ["price", "quality", "look", "convenience", "eco", "longevity", "feel"];

export interface ResearchStatus { papers: { file: string; title: string; pages: number }[]; chunks: number; builtAt: string | null }

type TargetKey = string; // "t:priceJnd" | "t:claimThreshold" | "l:<leverId>:<dim>"

interface ProposeResult {
  hits: Hit[];
  proposal: { value: number; citation: CitedValue; reasoning: string } | null;
  note?: string;
}

export function EvidencePanel({ levers, settings, citations, status, onSaved }: {
  levers: Lever[]; settings: PvSettings; citations: CitationStore; status: ResearchStatus | null;
  onSaved: (c: CitationStore) => void;
}) {
  const [target, setTarget] = useState<TargetKey>("t:priceJnd");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ProposeResult | null>(null);
  const [error, setError] = useState("");

  useEffect(() => { setResult(null); setError(""); }, [target]);

  const parsed = (() => {
    if (target.startsWith("t:")) {
      const key = target.slice(2) as "priceJnd" | "claimThreshold";
      return { kind: "threshold" as const, key, current: settings[key], cited: citations.thresholds[key] };
    }
    const [, leverId, dim] = target.split(":") as [string, string, PerceptionDim];
    const l = levers.find((x) => x.id === leverId)!;
    return { kind: "lever" as const, leverId, dim, lever: l, current: l?.sacrifice[dim] ?? 0, cited: citations.levers[leverId]?.[dim] };
  })();

  async function find() {
    setBusy(true); setError(""); setResult(null);
    const body = parsed.kind === "threshold"
      ? { kind: "threshold", key: parsed.key, current: parsed.current }
      : { kind: "lever", leverId: parsed.leverId, leverName: parsed.lever.name, leverNote: parsed.lever.note, dim: parsed.dim, current: parsed.current };
    try {
      const r = await apiFetch("/api/research/propose", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(`Server returned ${r.status}`);
      setResult(await r.json());
    } catch (e) {
      setError(`Research API unavailable (${(e as Error).message}). Is npm run dev running?`);
    } finally { setBusy(false); }
  }

  async function save(citation: CitedValue | null) {
    const t = parsed.kind === "threshold" ? { kind: "threshold", key: parsed.key } : { kind: "lever", leverId: parsed.leverId, dim: parsed.dim };
    const r = await apiFetch("/api/research/citations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target: t, citation }) });
    const j = await r.json();
    if (!r.ok) { setError(j.error ?? "Could not save."); return; }
    onSaved(j);
  }

  const empty = !status || status.chunks === 0;
  return (
    <section className="panel sec" aria-labelledby="h-ev">
      <h2 id="h-ev">Research evidence</h2>
      <p className="lede">
        Find passages in your JND papers for any noticeability score or threshold, get a cited value from Claude, and
        save it. Saved values replace the assumed ones in the scoring. Anything without a citation is labelled assumed.
      </p>
      <p className={`hint ${empty ? "bad" : ""}`}>
        {status === null ? "Research API not reachable." : empty
          ? "No papers indexed yet. Put PDFs in research/ and run npm run research:index."
          : `${status.papers.length} paper(s), ${status.chunks} passages indexed${status.builtAt ? ` (${new Date(status.builtAt).toLocaleDateString()})` : ""}.`}
      </p>
      <div className="controls">
        <label className="wide">Score or threshold
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <optgroup label="Thresholds">
              <option value="t:priceJnd">Price JND ({settings.priceJnd}%)</option>
              <option value="t:claimThreshold">Eco claim threshold ({settings.claimThreshold}%)</option>
            </optgroup>
            {levers.map((l) => (
              <optgroup key={l.id} label={l.name}>
                {DIMS.map((d) => <option key={d} value={`l:${l.id}:${d}`}>{d}: {l.sacrifice[d] ?? 0}{l.citations?.[d] ? " (cited)" : ""}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <button type="button" className="btn" onClick={find} disabled={busy}>{busy ? "Searching…" : "Find evidence"}</button>
      </div>
      <p className="hint">
        Current: <b>{parsed.current}{parsed.kind === "threshold" ? "%" : ""}</b> · {parsed.cited ? `cited: ${citationLabel(parsed.cited)}` : "assumed"}
        {parsed.cited && <> · <button type="button" className="linkbtn" onClick={() => save(null)}>remove citation</button></>}
      </p>
      {error && <p className="hint bad" role="status">{error}</p>}

      {result && (
        <div className="evidence">
          {result.note && <p className="hint">{result.note}</p>}
          {result.proposal && (
            <div className="proposal">
              <h3>Proposed: {result.proposal.value}{parsed.kind === "threshold" ? "%" : ""}</h3>
              <p>“{result.proposal.citation.quote}” <span className="hint">({citationLabel(result.proposal.citation)})</span></p>
              <p className="hint">{result.proposal.reasoning}</p>
              <button type="button" className="btn" onClick={() => save(result.proposal!.citation)}>Save cited value</button>
            </div>
          )}
          {result.hits.length > 0 && (
            <ol className="passages">
              {result.hits.map((h) => (
                <li key={h.chunk.id}>
                  <div className="hint"><b>{h.chunk.title}</b>, p. {h.chunk.page} · relevance {h.score.toFixed(1)}</div>
                  <p>{h.chunk.text.length > 600 ? h.chunk.text.slice(0, 600) + "…" : h.chunk.text}</p>
                  <button type="button" className="linkbtn" onClick={() => save({ paper: h.chunk.title, page: h.chunk.page, quote: h.chunk.text.slice(0, 160) })}>
                    Cite this passage (keep current value)
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
