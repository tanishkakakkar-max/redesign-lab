import { useState } from "react";
import { CATEGORY_DEFS } from "../lib/categories";
import { applyExtraction, type Extraction } from "../lib/extract";
import type { Product } from "../lib/types";
import { apiFetch } from "./api";

const MAX_BYTES = 3 * 1024 * 1024;
const ACCEPT = ".pdf,.csv,.txt,.md,.tsv,.json,.png,.jpg,.jpeg,.webp,.gif";

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Couldn't read the file."));
    r.readAsDataURL(file);
  });
}

/** Guess a media type from the extension when the browser gives none (common for .csv/.md). */
function mediaType(f: File): string {
  if (f.type) return f.type;
  const ext = f.name.split(".").pop()?.toLowerCase();
  return ({ csv: "text/csv", txt: "text/plain", md: "text/markdown", tsv: "text/tab-separated-values", json: "application/json", pdf: "application/pdf" } as Record<string, string>)[ext ?? ""] ?? "";
}

export function UploadPanel({ product, onChange }: { product: Product; onChange: (p: Product) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<(Extraction & { fileName: string }) | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [useLca, setUseLca] = useState(true);

  async function upload(file: File) {
    setError(""); setResult(null);
    if (file.size > MAX_BYTES) { setError("Files must be 3 MB or smaller."); return; }
    setBusy(true);
    try {
      const r = await apiFetch("/api/extract", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: file.name, mediaType: mediaType(file), data: await readBase64(file), category: product.category ?? "apparel" }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `Server returned ${r.status}`);
      setResult(j);
      setChosen(j.fields.map((f: { field: string }) => f.field));
      setUseLca(!!j.lca?.applicable);
    } catch (e) {
      setError((e as Error).message.includes("fetch") ? "API server not reachable." : (e as Error).message);
    } finally { setBusy(false); }
  }

  function apply() {
    if (!result) return;
    onChange(applyExtraction(product, result, chosen, useLca));
    setResult(null);
  }

  const switching = result && result.category !== (product.category ?? "apparel");

  return (
    <fieldset className="upload">
      <legend>Fill from a file</legend>
      <p className="hint">
        Upload a spec sheet, bill of materials, tech pack, supplier document or an existing LCA report (PDF, CSV, text or
        image, up to 3 MB). Claude reads it; you choose which values to use. Excel: export as CSV first.
      </p>
      <label className="filepick">
        <input type="file" accept={ACCEPT} disabled={busy}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
        <span className="btn secondary">{busy ? "Reading…" : "Choose a file"}</span>
      </label>
      {error && <p className="hint bad" role="status">{error}</p>}

      {result && (
        <div className="extract">
          <p className="hint">
            <b>{result.fileName}</b>: {result.fields.length} value{result.fields.length === 1 ? "" : "s"} found
            {result.categoryDetected ? ` · looks like ${CATEGORY_DEFS[result.category].name.toLowerCase()}` : ""}.
            {switching && <span className="bad"> Applying switches the form to {CATEGORY_DEFS[result.category].name}, starting from its example for anything the file doesn’t give.</span>}
          </p>
          {result.fields.length > 0 && (
            <ul className="found">
              {result.fields.map((f) => (
                <li key={f.field}>
                  <label className="inline">
                    <input type="checkbox" checked={chosen.includes(f.field)}
                      onChange={(e) => setChosen(e.target.checked ? [...chosen, f.field] : chosen.filter((x) => x !== f.field))} />
                    <b>{f.label}:</b>&nbsp;{f.display}
                  </label>
                  <div className="hint">
                    “{f.quote}” · {f.confidence} confidence
                    {f.quoteVerified === true ? " · quote found in the file" : f.quoteVerified === null ? " · from an image, quote not checkable" : ""}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {result.lca && (
            <div className="lcafound">
              <label className="inline">
                <input type="checkbox" checked={useLca} disabled={!result.lca.applicable} onChange={(e) => setUseLca(e.target.checked)} />
                <b>LCA result:</b>&nbsp;{result.lca.climateKgCo2e} kg CO₂e per {result.lca.perUnit || "?"} ({result.lca.boundary}{result.lca.method ? `, ${result.lca.method}` : ""})
              </label>
              <div className="hint">“{result.lca.quote}” · {result.lca.reason}</div>
            </div>
          )}
          {result.rejected.length > 0 && (
            <details>
              <summary className="hint">{result.rejected.length} value{result.rejected.length === 1 ? "" : "s"} rejected</summary>
              <ul className="objections">{result.rejected.map((r, i) => <li key={i} className="hint"><b>{r.field}</b>: {r.reason}</li>)}</ul>
            </details>
          )}
          {result.notFound.length > 0 && <p className="hint">Not in the file: {result.notFound.join(", ")}.</p>}
          {result.notes && <p className="hint">{result.notes}</p>}
          <div className="controls">
            <button type="button" className="btn" disabled={!chosen.length && !(useLca && result.lca?.applicable)} onClick={apply}>Apply to the form</button>
            <button type="button" className="linkbtn" onClick={() => setResult(null)}>Discard</button>
          </div>
        </div>
      )}
    </fieldset>
  );
}
