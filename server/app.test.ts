import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { accessGranted, createApp } from "./app.js";
import { createStore } from "./storage.js";

async function withServer(env: Record<string, string | undefined>, fn: (base: string) => Promise<void>) {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  const server: Server = createApp().listen(0);
  try {
    await new Promise((r) => server.once("listening", r));
    await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}

describe("API app (shared by local server and Vercel function)", () => {
  it("compares access codes exactly", () => {
    expect(accessGranted(undefined, undefined)).toBe(true);
    expect(accessGranted("letmein", "letmein")).toBe(true);
    expect(accessGranted("letmei", "letmein")).toBe(false);
    expect(accessGranted(undefined, "letmein")).toBe(false);
  });

  it("with ACCESS_CODE set, gates Claude and design routes but not health", async () => {
    await withServer({ ACCESS_CODE: "s3cret", ANTHROPIC_API_KEY: undefined }, async (base) => {
      const health = await (await fetch(`${base}/api/health`)).json();
      expect(health.accessCodeRequired).toBe(true);
      for (const [method, path] of [["POST", "/api/critique"], ["POST", "/api/brainstorm"], ["POST", "/api/research/propose"], ["GET", "/api/designs"]]) {
        const r = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined });
        expect(r.status).toBe(401);
        expect((await r.json()).accessCode).toBe(true);
      }
      const ok = await fetch(`${base}/api/critique`, { method: "POST", headers: { "content-type": "application/json", "x-access-code": "s3cret" }, body: "{}" });
      expect(ok.status).toBe(400); // past the gate, then rejected as malformed
    });
  }, 20_000); // starts a real HTTP server

  it("without ACCESS_CODE, routes are open", async () => {
    await withServer({ ACCESS_CODE: undefined }, async (base) => {
      expect((await fetch(`${base}/api/health`)).status).toBe(200);
      const r = await fetch(`${base}/api/critique`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      expect(r.status).toBe(400);
    });
  }, 20_000);

  it("on Vercel without Supabase, saving is off with a clear message", async () => {
    const prev = process.env.VERCEL;
    process.env.VERCEL = "1";
    try {
      const s = createStore();
      expect(s.kind).toBe("none");
      await expect(s.save({} as never)).rejects.toThrow(/needs Supabase/);
    } finally { if (prev === undefined) delete process.env.VERCEL; else process.env.VERCEL = prev; }
  });
});
