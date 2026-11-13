import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { EXAMPLE_TEE } from "../src/data/example.js";
import { DEFAULT_SETTINGS } from "../src/data/segments.js";
import { checkDesignInput, type DesignInput, FileStore, SupabaseStore } from "./storage.js";

const input: DesignInput = {
  name: "Tee v1", product: EXAMPLE_TEE, segmentId: "main", settings: DEFAULT_SETTINGS, aiIdeas: [],
  summary: { singleScore_uPt: 10.1, co2PerWear: 0.069, recommended: ["Durability upgrade"], perceivedValue: 1.8, impactCut: 18 },
  critiqueLog: { rounds: [] },
};

describe("design storage", () => {
  it("validates input", () => {
    expect(checkDesignInput(input)).toBeNull();
    expect(checkDesignInput({ ...input, name: "" })).toMatch(/Name/);
    expect(checkDesignInput({ ...input, product: {} })).toMatch(/product/);
    expect(checkDesignInput(null)).toMatch(/Expected/);
  });

  it("file store saves, lists, loads and deletes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "rl-"));
    try {
      const s = new FileStore(path.join(dir, "d.json"));
      const a = await s.save(input);
      const b = await s.save({ ...input, name: "Tee v2", critiqueLog: null });
      const list = await s.list();
      expect(list.map((d) => d.name).sort()).toEqual(["Tee v1", "Tee v2"]);
      expect(list.find((d) => d.id === a.id)!.hasCritique).toBe(true);
      expect((await s.get(b.id))!.product).toEqual(EXAMPLE_TEE);
      await s.remove(a.id);
      expect((await s.list()).map((d) => d.id)).toEqual([b.id]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("supabase store writes products, runs and critique_logs with the service key", async () => {
    const calls: { url: string; method: string; body?: unknown; auth?: string }[] = [];
    const runId = "11111111-1111-1111-1111-111111111111";
    const fake = vi.fn(async (url: string, init: RequestInit) => {
      const h = init.headers as Record<string, string>;
      calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, auth: h.Authorization });
      const table = url.split("/rest/v1/")[1].split("?")[0];
      const json = table === "products" ? [{ id: "p1" }]
        : table === "runs" && init.method === "POST" ? [{ id: runId }]
        : table === "runs" ? [{ id: runId, name: "Tee v1", segment_id: "main", settings: DEFAULT_SETTINGS, ai_ideas: [], summary: input.summary, created_at: "2026-11-12T00:00:00Z", products: { name: EXAMPLE_TEE.name, data: EXAMPLE_TEE }, critique_logs: [{ log: { rounds: [] } }] }]
        : [{}];
      return new Response(JSON.stringify(json), { status: 201 });
    });
    vi.stubGlobal("fetch", fake);
    try {
      const s = new SupabaseStore("https://abc.supabase.co/", "service-key");
      const saved = await s.save(input);
      expect(saved.id).toBe(runId);
      expect(saved.critiqueLog).toEqual({ rounds: [] });
      expect(calls.map((c) => `${c.method} ${c.url.split("/rest/v1/")[1].split("?")[0]}`)).toEqual(["POST products", "POST runs", "POST critique_logs", "GET runs"]);
      expect(calls[1].body).toMatchObject({ product_id: "p1", segment_id: "main", name: "Tee v1" });
      expect(calls.every((c) => c.auth === "Bearer service-key" && c.url.startsWith("https://abc.supabase.co/rest/v1/"))).toBe(true);
      expect(await s.get("not-a-uuid")).toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });
});
