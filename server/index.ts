// Small API server. Holds the Anthropic key so it never reaches the browser.
//   POST /api/critique  -> one round of persona critique for the current bundle
//   GET  /api/health    -> { ok, claude: boolean }
// In production it also serves the built front end from /dist.

import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { claudeCritic } from "./claudeCritic";
import { offlineCritic, type CritiqueRequest } from "../src/lib/critiqueLoop";

const app = express();
app.use(express.json({ limit: "1mb" }));

const hasKey = Boolean(process.env.ANTHROPIC_API_KEY);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, claude: hasKey });
});

app.post("/api/critique", async (req, res) => {
  const body = req.body as CritiqueRequest;
  if (!body || !Array.isArray(body.bundle) || !body.segment) {
    res.status(400).json({ error: "Expected a critique request with bundle and segment." });
    return;
  }
  try {
    const out = hasKey ? await claudeCritic(body) : await offlineCritic(body);
    res.json({ ...out, critic: hasKey ? "claude" : "offline" });
  } catch (err) {
    console.error("[critique] failed, falling back to offline critic:", err);
    const out = await offlineCritic(body);
    res.json({ ...out, critic: "offline", warning: "Claude call failed; used the offline critic for this round." });
  }
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => {
  console.log(`[api] listening on http://localhost:${port} (critic: ${hasKey ? "claude" : "offline"})`);
});
