// Local / self-hosted server: the API (server/app.ts) plus, in production, the built front end.
//   npm run dev    -> API on :8787 (Vite serves the front end on :5173 and proxies /api)
//   npm start      -> API + dist/ on :8787
// On Vercel, api/index.ts serves the same app as a serverless function instead.

import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";

const app = createApp();

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => {
  console.log(`[api] listening on http://localhost:${port} (critic: ${process.env.ANTHROPIC_API_KEY ? "claude" : "offline"}${process.env.ACCESS_CODE ? ", access code on" : ""})`);
});
