// The API as an Express app, shared by the local server (server/index.ts) and the Vercel
// function (api/index.ts). Holds the Anthropic and Supabase keys so they never reach the browser.
//   GET  /api/health    -> { ok, claude, storage, accessCodeRequired, research }
//   POST /api/critique  -> one round of persona critique for the current bundle
//   GET/POST /api/designs, GET/DELETE /api/designs/:id -> saved designs (Supabase or local file)
//   POST /api/brainstorm -> AI redesign ideas as validated product edits
//   GET  /api/research/status | /search?q=&k= | /citations ; POST /api/research/citations | /propose
//
// If ACCESS_CODE is set, every route that calls Claude or touches saved designs needs the
// header x-access-code. Use it on any public deployment so strangers can't spend your credits.

import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { claudeCritic } from "./claudeCritic.js";
import { personasFor } from "../src/data/personas.js";
import { categoryOf } from "../src/lib/categories/index.js";
import { offlineCritic, type CritiqueRequest } from "../src/lib/critiqueLoop.js";
import { DIMENSION_QUERIES, THRESHOLD_QUERIES } from "../src/lib/retrieval.js";
import type { PerceptionDim, Product } from "../src/lib/types.js";
import { proposeWithClaude, type Target } from "./research/propose.js";
import { brainstorm } from "./brainstorm.js";
import { extractFromFile } from "./extract.js";
import { checkDesignInput, createStore, type DesignInput, isProductShape } from "./storage.js";
import { type CitationStore, type CitedValue, getIndex, getRetriever, isIndexedPage, loadCitations, loadIndex, saveCitations } from "./research/store.js";

/** Constant-time check of the x-access-code header against ACCESS_CODE (if set). */
export function accessGranted(header: unknown, code = process.env.ACCESS_CODE): boolean {
  if (!code) return true;
  if (typeof header !== "string") return false;
  const a = Buffer.from(header), b = Buffer.from(code);
  return a.length === b.length && timingSafeEqual(a, b);
}

function requireAccess(req: Request, res: Response, next: NextFunction) {
  if (accessGranted(req.header("x-access-code"))) { next(); return; }
  res.status(401).json({ error: "Access code required.", accessCode: true });
}

export function createApp() {
  const app = express();
    app.disable("x-powered-by");
  // Uploads (/api/extract) carry a base64 file; everything else stays small.
  const smallJson = express.json({ limit: "1mb" });
  const uploadJson = express.json({ limit: "6mb" });
  app.use((req, res, next) => (req.path === "/api/extract" ? uploadJson : smallJson)(req, res, next));

  const hasKey = Boolean(process.env.ANTHROPIC_API_KEY);
  loadIndex();

  function researchStatus() {
    const idx = getIndex();
    return { papers: idx?.papers ?? [], chunks: idx?.chunks.length ?? 0, builtAt: idx?.builtAt ?? null };
  }

  app.get("/api/health", (_req, res) => {
    const r = researchStatus();
    res.json({ ok: true, claude: hasKey, storage: store.kind, accessCodeRequired: Boolean(process.env.ACCESS_CODE), research: { papers: r.papers.length, chunks: r.chunks } });
  });

  const store = createStore();

  app.get("/api/designs", requireAccess, async (_req, res) => {
    try { res.json({ storage: store.kind, designs: await store.list() }); }
    catch (err) { console.error("[designs] list failed:", err); res.status(502).json({ error: "Could not load saved designs." }); }
  });

  app.get("/api/designs/:id", requireAccess, async (req, res) => {
    try {
      const d = await store.get(req.params.id);
      if (!d) { res.status(404).json({ error: "Not found." }); return; }
      res.json(d);
    } catch (err) { console.error("[designs] get failed:", err); res.status(502).json({ error: "Could not load the design." }); }
  });

  app.post("/api/designs", requireAccess, async (req, res) => {
    const why = checkDesignInput(req.body);
    if (why) { res.status(400).json({ error: why }); return; }
    try { res.json(await store.save(req.body as DesignInput)); }
    catch (err) { console.error("[designs] save failed:", err); res.status(502).json({ error: (err as Error).message.startsWith("Saving needs") ? (err as Error).message : "Could not save the design." }); }
  });

  app.delete("/api/designs/:id", requireAccess, async (req, res) => {
    try { await store.remove(req.params.id); res.json({ ok: true }); }
    catch (err) { console.error("[designs] delete failed:", err); res.status(502).json({ error: "Could not delete the design." }); }
  });

  app.post("/api/brainstorm", requireAccess, async (req, res) => {
    const { product, existing } = req.body as { product?: Product; existing?: { id: string; name: string }[] };
    if (!isProductShape(product)) { res.status(400).json({ error: "Expected a product." }); return; }
    if (!hasKey) { res.status(503).json({ error: "Brainstorming needs ANTHROPIC_API_KEY on the server." }); return; }
    try {
      res.json(await brainstorm(product, Array.isArray(existing) ? existing : []));
    } catch (err) {
      console.error("[brainstorm] failed:", err);
      res.status(502).json({ error: "Claude call failed. Try again." });
    }
  });

  app.get("/api/research/status", (_req, res) => {
    loadIndex(); // pick up a freshly built index without a restart
    res.json(researchStatus());
  });

  app.get("/api/research/search", (req, res) => {
    const q = String(req.query.q ?? "").slice(0, 500);
    const k = Math.max(1, Math.min(10, Number(req.query.k) || 5));
    const r = getRetriever();
    res.json({ hits: r ? r.search(q, k) : [] });
  });

  app.get("/api/research/citations", (_req, res) => {
    res.json(loadCitations());
  });

  /** Save (or clear, with citation: null) a citation. It must point at an indexed page. */
  app.post("/api/research/citations", requireAccess, (req, res) => {
    const { target, citation } = req.body as { target?: { kind: string; leverId?: string; dim?: string; key?: string }; citation?: CitedValue | null };
    if (!target) { res.status(400).json({ error: "Missing target." }); return; }
    if (citation && (typeof citation.paper !== "string" || !Number.isInteger(citation.page) || !isIndexedPage(citation))) {
      res.status(400).json({ error: "Citation must point at an indexed paper and page." }); return;
    }
    const store: CitationStore = loadCitations();
    if (target.kind === "lever" && target.leverId && target.dim && target.dim in DIMENSION_QUERIES) {
      const dim = target.dim as keyof typeof DIMENSION_QUERIES & PerceptionDim;
      const forLever = (store.levers[target.leverId] ??= {});
      if (citation) forLever[dim] = citation; else delete forLever[dim];
    } else if (target.kind === "threshold" && (target.key === "priceJnd" || target.key === "claimThreshold")) {
      if (citation) store.thresholds[target.key] = citation; else delete store.thresholds[target.key];
    } else {
      res.status(400).json({ error: "Unknown target." }); return;
    }
    try { saveCitations(store); }
    catch { res.status(503).json({ error: "Citations can only be saved when running locally (this deployment's file system is read-only)." }); return; }
    res.json(store);
  });

  /** Retrieve passages for a target and (with a key) ask Claude for a cited value. Nothing is saved. */
  app.post("/api/research/propose", requireAccess, async (req, res) => {
    const t = req.body as Target;
    const r = getRetriever();
    if (!t || (t.kind !== "lever" && t.kind !== "threshold")) { res.status(400).json({ error: "Expected a lever or threshold target." }); return; }
    const query = t.kind === "lever" ? `${t.leverName} ${t.leverNote} ${DIMENSION_QUERIES[t.dim] ?? ""}` : THRESHOLD_QUERIES[t.key];
    const hits = r ? r.search(query, 6) : [];
    if (!hits.length) { res.json({ hits, proposal: null, note: "No indexed research matches. Add PDFs to research/ and run npm run research:index." }); return; }
    if (!hasKey) { res.json({ hits, proposal: null, note: "No API key: showing passages only." }); return; }
    try {
      const proposal = await proposeWithClaude(t, hits);
      res.json({ hits, proposal, note: proposal ? "" : "Claude found no passage that directly supports a value." });
    } catch (err) {
      console.error("[propose] failed:", err);
      res.json({ hits, proposal: null, note: "Claude call failed; showing passages only." });
    }
  });

  /** Read an uploaded file (spec sheet, BOM, LCA report) and return validated values for the form. */
  app.post("/api/extract", requireAccess, async (req, res) => {
    if (!hasKey) { res.status(503).json({ error: "Reading files needs ANTHROPIC_API_KEY on the server." }); return; }
    const { fileName, mediaType, data, category } = (req.body ?? {}) as { fileName?: string; mediaType?: string; data?: string; category?: string };
    try {
      res.json(await extractFromFile({ fileName: String(fileName ?? "file"), mediaType: String(mediaType ?? ""), data: String(data ?? ""), category: String(category ?? "apparel") }));
    } catch (err) {
      const e = err as Error & { userFacing?: boolean };
      if (e.userFacing) { res.status(400).json({ error: e.message }); return; }
      console.error("[extract] failed:", err);
      res.status(502).json({ error: "Couldn't read that file. Try again, or try a PDF or CSV export." });
    }
  });

  app.post("/api/critique", requireAccess, async (req, res) => {
    const body = req.body as CritiqueRequest;
    if (!body || !isProductShape(body.product) || !body.segment || !body.design || !Array.isArray(body.design.levers) || !Array.isArray(body.changeTable)) {
      res.status(400).json({ error: "Expected a critique request with product, segment, design and change table." });
      return;
    }
    // The panel is always the five roles for this category and segment; never trust personas from the browser.
    body.personas = personasFor(categoryOf(body.product).id, body.segment.id);
    body.history = Array.isArray(body.history) ? body.history.slice(-10) : [];
    body.counterarguments = Array.isArray(body.counterarguments) ? body.counterarguments.slice(-10).map((c) => String(c).slice(0, 1000)) : [];
    body.availableLevers = Array.isArray(body.availableLevers) ? body.availableLevers : [];
    body.variants = Array.isArray(body.variants) ? body.variants : [];
    body.behaviour = Array.isArray(body.behaviour) ? body.behaviour : [];
    try {
      const out = hasKey ? await claudeCritic(body) : await offlineCritic(body);
      res.json({ ...out, critic: hasKey ? "claude" : "offline" });
    } catch (err) {
      console.error("[critique] failed, falling back to offline critic:", err);
      const out = await offlineCritic(body);
      res.json({ ...out, critic: "offline", warning: "Claude call failed; used the offline critic for this round." });
    }
  });

  return app;
}
