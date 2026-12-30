import { useState } from "react";
import type { Lever, Product } from "../lib/types";
import { apiFetch } from "./api";

export interface BrainstormState { ideas: unknown[]; rejected: { name: string; reason: string }[] }

export function BrainstormPanel({ product, levers, onIdeas, state, aiLevers }: {
  product: Product; levers: Lever[]; aiLevers: Lever[]; state: BrainstormState; onIdeas: (s: BrainstormState) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true); setError("");
    try {
      const r = await apiFetch("/api/brainstorm", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product, existing: levers.map((l) => ({ id: l.id, name: l.name })) }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `Server returned ${r.status}`);
      onIdeas({ ideas: [...state.ideas, ...j.accepted], rejected: [...j.rejected, ...state.rejected].slice(0, 20) });
    } catch (e) {
      setError((e as Error).message.includes("fetch") ? "Couldn’t reach the server. Try again in a moment." : (e as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <div className="brainstorm">
      <div className="controls">
        <button type="button" className="btn secondary" onClick={run} disabled={busy}>{busy ? "Brainstorming…" : "Brainstorm more ideas"}</button>
        {aiLevers.length > 0 && (
          <button type="button" className="linkbtn" onClick={() => onIdeas({ ideas: [], rejected: [] })}>Clear {aiLevers.length} AI idea{aiLevers.length > 1 ? "s" : ""}</button>
        )}
        <span className="hint">Claude proposes ideas as product edits; each is run through the same LCA and PV scoring. Its perception scores are unverified.</span>
      </div>
      {error && <p className="hint bad" role="status">{error}</p>}
      {state.rejected.length > 0 && (
        <details className="group">
          <summary><span className="gname">Rejected ideas ({state.rejected.length})</span><span className="hint">why they couldn’t become levers</span></summary>
          <ul className="objections">
            {state.rejected.map((r, i) => <li key={i}><b>{r.name}</b>: <span className="hint">{r.reason}</span></li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
