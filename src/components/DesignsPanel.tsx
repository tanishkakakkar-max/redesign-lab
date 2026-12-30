import { useEffect, useMemo, useState } from "react";
import { EF_CATEGORIES } from "../data/ef";
import { SEGMENTS } from "../data/segments";
import { applyCitations, type CitationStore } from "../lib/citations";
import { ideaToLever } from "../lib/edits";
import { calculateLca, singleScore } from "../lib/lca";
import { categoryOf, leversFor } from "../lib/categories";
import { pluralUse } from "../lib/units";
import { recommend } from "../lib/recommend";
import type { DesignReport } from "../lib/report";
import type { Product, PvSettings } from "../lib/types";
import { sci, signed, signedPct } from "./format";
import { apiFetch } from "./api";
import { downloadReportPdf } from "./reportPdf";

interface Summary { singleScore_uPt: number; co2PerWear: number; recommended: string[]; perceivedValue: number | null; impactCut: number | null }
interface ListItem { id: string; name: string; createdAt: string; segmentId: string; productName: string; hasCritique: boolean; summary: Summary }
export interface SavedDesign { id: string; name: string; createdAt: string; product: Product; segmentId: string; settings: PvSettings; aiIdeas: unknown[]; summary: Summary; critiqueLog: unknown | null }

const slug = (s: string) => s.replace(/\W+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "design";

function downloadJson(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Recompute a saved design with the current engine (factors may have improved since it was saved). */
function evaluate(d: SavedDesign, citations: CitationStore) {
  const seg = SEGMENTS.find((s) => s.id === d.segmentId) ?? SEGMENTS[0];
  const ai = (d.aiIdeas ?? []).map((i) => ideaToLever(i, d.product)).flatMap((c) => (c.ok ? [c.lever] : []));
  const base = calculateLca(d.product);
  const rec = recommend(d.product, seg.weights, d.settings, applyCitations([...leversFor(d.product), ...ai], citations));
  return { seg, base, rec, after: rec?.result ?? base };
}

export function DesignsPanel({ report, summary, aiIdeas, critiqueLog, citations, onLoad }: {
  report: DesignReport | null; summary: Summary | null; aiIdeas: unknown[]; critiqueLog: unknown | null;
  citations: CitationStore; onLoad: (d: SavedDesign) => void;
}) {
  const [items, setItems] = useState<ListItem[]>([]);
  const [storage, setStorage] = useState<string>("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState("");
  const [pick, setPick] = useState<[string, string]>(["", ""]);
  const [pair, setPair] = useState<[SavedDesign, SavedDesign] | null>(null);

  async function refresh(interactive = false) {
    try {
      const r = await apiFetch("/api/designs", {}, { prompt: interactive });
      const j = await r.json();
      if (r.status === 401) { setStorage("locked"); return; }
      if (!r.ok) throw new Error(j.error);
      setItems(j.designs); setStorage(j.storage);
    } catch { setStorage("unavailable"); }
  }
  useEffect(() => { refresh(); }, []);

  async function save() {
    if (!report || !summary) return;
    setBusy(true); setMsg("");
    try {
      const r = await apiFetch("/api/designs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || report.product.name, product: report.product, segmentId: report.segment.id, settings: report.settings, aiIdeas, summary, critiqueLog }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMsg(`Saved “${j.name}”${critiqueLog ? " with its critique log" : ""}.`); setName("");
      refresh(true);
    } catch (e) { setMsg(`Not saved: ${(e as Error).message}`); }
    finally { setBusy(false); }
  }

  async function load(id: string): Promise<SavedDesign> {
    const r = await apiFetch(`/api/designs/${id}`);
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    return j;
  }

  async function remove(id: string) {
    setConfirming("");
    await apiFetch(`/api/designs/${id}`, { method: "DELETE" });
    if (pick.includes(id)) { setPick(["", ""]); setPair(null); }
    refresh(true);
  }

  async function compare() {
    if (!pick[0] || !pick[1] || pick[0] === pick[1]) return;
    try { setPair([await load(pick[0]), await load(pick[1])]); } catch (e) { setMsg((e as Error).message); }
  }

  const base = report ? `${slug(report.product.name)}-${report.segment.id}` : "design";

  return (
    <section className="panel sec" aria-labelledby="h-save">
      <h2 id="h-save">Save, compare, export</h2>
      <p className="lede">
        Export the full report (inputs, LCA by stage, the equation, critique rounds, sources), save designs, and compare two
        saved designs side by side. Saved designs are recomputed with the current factors when compared.
      </p>
      <div className="controls">
        <button type="button" className="btn secondary" disabled={!report} onClick={() => report && downloadJson(`${base}-report.json`, report)}>Export JSON</button>
        <button type="button" className="btn secondary" disabled={!report} onClick={() => report && downloadReportPdf(report, `${base}-report.pdf`)}>Export PDF</button>
      </div>
      <div className="controls">
        <label className="wide">Save as
          <input value={name} placeholder={report?.product.name ?? ""} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="button" className="btn" disabled={!report || busy || storage === "unavailable" || storage === "none"} onClick={save}>{busy ? "Saving…" : "Save design"}</button>
      </div>
      <p className="hint">
        {storage === "supabase" ? "Saving to Supabase." : storage === "file" ? "Saving to a local file (server/.data). Add Supabase keys to .env to save to Supabase."
          : storage === "none" ? "Saving is off on this deployment (it needs Supabase). Exports still work."
          : storage === "locked" ? <>Saved designs need the access code. <button type="button" className="linkbtn" onClick={() => refresh(true)}>Enter code</button></>
          : storage === "unavailable" ? "API server not reachable: saving is off." : ""}
        {msg && <> · {msg}</>}
      </p>

      {items.length > 0 && (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Compare</th><th>Name</th><th>Segment</th><th className="r">µPt per use</th><th>Recommended</th><th className="r">PV</th><th></th></tr></thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.id}>
                  <td>
                    <label className="inline"><input type="radio" name="cmpA" checked={pick[0] === d.id} onChange={() => setPick([d.id, pick[1]])} />A</label>
                    <label className="inline"><input type="radio" name="cmpB" checked={pick[1] === d.id} onChange={() => setPick([pick[0], d.id])} />B</label>
                  </td>
                  <td><b>{d.name}</b><div className="hint">{d.productName} · {new Date(d.createdAt).toLocaleString()}{d.hasCritique ? " · critique log" : ""}</div></td>
                  <td>{SEGMENTS.find((s) => s.id === d.segmentId)?.name ?? d.segmentId}</td>
                  <td className="num">{d.summary.singleScore_uPt.toFixed(1)}</td>
                  <td className="lever-note">{d.summary.recommended.join(" + ") || "none"}</td>
                  <td className="num">{d.summary.perceivedValue == null ? "–" : signed(d.summary.perceivedValue)}</td>
                  <td>
                    <button type="button" className="linkbtn" onClick={async () => onLoad(await load(d.id))}>Load</button>{" "}
                    {confirming === d.id ? (
                      <span role="group" aria-label={`Delete ${d.name}?`}>
                        <button type="button" className="linkbtn bad" onClick={() => remove(d.id)}>Delete permanently</button>{" "}
                        <button type="button" className="linkbtn" autoFocus onClick={() => setConfirming("")}>Keep</button>
                      </span>
                    ) : <button type="button" className="linkbtn" aria-label={`Delete ${d.name}`} onClick={() => setConfirming(d.id)}>Delete</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {items.length > 1 && (
        <div className="controls mt8">
          <button type="button" className="btn" disabled={!pick[0] || !pick[1] || pick[0] === pick[1]} onClick={compare}>Compare A and B</button>
        </div>
      )}
      {pair && <Compare a={pair[0]} b={pair[1]} citations={citations} />}
    </section>
  );
}

function Compare({ a, b, citations }: { a: SavedDesign; b: SavedDesign; citations: CitationStore }) {
  const [ea, eb] = useMemo(() => [evaluate(a, citations), evaluate(b, citations)], [a, b, citations]);
  const pct = (x: number, y: number) => (x ? ((y - x) / x) * 100 : 0);
  const [na, nb] = [categoryOf(a.product).useNoun, categoryOf(b.product).useNoun];
  const noun = na === nb ? na : "use";
  const uses = pluralUse(noun);
  // The last item marks rows where more is better; everywhere else a lower B is the improvement.
  const rows: [string, string, string, number | null, boolean?][] = [
    ["Segment", ea.seg.name, eb.seg.name, null],
    [`Expected ${uses}`, String(ea.base.wears), String(eb.base.wears), pct(ea.base.wears, eb.base.wears), true],
    [`EF single score (µPt per ${noun}), as entered`, (singleScore(ea.base.perWear) * 1e6).toFixed(1), (singleScore(eb.base.perWear) * 1e6).toFixed(1), pct(singleScore(ea.base.perWear), singleScore(eb.base.perWear))],
    [`Climate (g CO₂e per ${noun}), as entered`, (ea.base.perWear.cc * 1000).toFixed(1), (eb.base.perWear.cc * 1000).toFixed(1), pct(ea.base.perWear.cc, eb.base.perWear.cc)],
    ["Blue water (L / unit)", Math.round(ea.base.inventory.total.water).toString(), Math.round(eb.base.inventory.total.water).toString(), pct(ea.base.inventory.total.water, eb.base.inventory.total.water)],
    ["Recommended redesign", ea.rec?.levers.map((l) => l.name).join(" + ") || "none", eb.rec?.levers.map((l) => l.name).join(" + ") || "none", null],
    [`EF single score after redesign (µPt per ${noun})`, (singleScore(ea.after.perWear) * 1e6).toFixed(1), (singleScore(eb.after.perWear) * 1e6).toFixed(1), pct(singleScore(ea.after.perWear), singleScore(eb.after.perWear))],
    ["Redesign impact cut", ea.rec ? signedPct(ea.rec.impactCut) : "–", eb.rec ? signedPct(eb.rec.impactCut) : "–", null],
    ["Redesign price", ea.rec ? `$${ea.rec.newPrice.toFixed(2)}` : `$${a.product.retailPrice}`, eb.rec ? `$${eb.rec.newPrice.toFixed(2)}` : `$${b.product.retailPrice}`, null],
    ["Perceived value", ea.rec ? signed(ea.rec.score.value) : "–", eb.rec ? signed(eb.rec.score.value) : "–", null],
  ];
  return (
    <div className="compare-view">
      <h3 className="mt">A: {a.name} vs B: {b.name}</h3>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Metric</th><th>A</th><th>B</th><th className="r">B vs A</th></tr></thead>
          <tbody>
            {rows.map(([k, x, y, d, moreIsBetter]) => (
              <tr key={k}><td>{k}</td><td>{x}</td><td>{y}</td>
                <td className={`num ${!d ? "" : (d > 0) === !!moreIsBetter ? "good" : "bad"}`}>{d == null ? "" : `${d > 0 ? "+" : ""}${d.toFixed(1)}%`}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="group">
        <summary><span className="gname">All 16 categories, per {noun} (as entered)</span></summary>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Category</th><th className="r">A</th><th className="r">B</th><th className="r">B vs A</th></tr></thead>
            <tbody>
              {EF_CATEGORIES.map((c) => {
                const d = pct(ea.base.perWear[c.key], eb.base.perWear[c.key]);
                return (
                  <tr key={c.key}><td>{c.name}{c.basis !== "direct" ? <span className="hint"> ({c.basis})</span> : null}<br /><span className="hint">{c.unit}</span></td>
                    <td className="num">{sci(ea.base.perWear[c.key])}</td><td className="num">{sci(eb.base.perWear[c.key])}</td>
                    <td className={`num ${d <= 0 ? "good" : "bad"}`}>{`${d > 0 ? "+" : ""}${d.toFixed(1)}%`}</td></tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
