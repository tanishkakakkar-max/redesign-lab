// Saved designs (roadmap step 6). One interface, two backends:
//   SupabaseStore – when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set (tables: supabase/schema.sql)
//   FileStore     – otherwise, a local JSON file (server/.data/designs.json, gitignored)
// The service-role key stays on the server; the browser only talks to /api/designs.

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Product, PvSettings } from "../src/lib/types.js";

export interface DesignSummary {
  singleScore_uPt: number;
  co2PerWear: number;
  recommended: string[];
  perceivedValue: number | null;
  impactCut: number | null;
}

export interface DesignInput {
  name: string;
  product: Product;
  segmentId: string;
  settings: PvSettings;
  aiIdeas: unknown[];
  summary: DesignSummary;
  critiqueLog: unknown | null;
}

export interface SavedDesign extends DesignInput { id: string; createdAt: string }
export type DesignListItem = Pick<SavedDesign, "id" | "name" | "createdAt" | "segmentId" | "summary"> & { productName: string; hasCritique: boolean };

export interface DesignStore {
  kind: "supabase" | "file" | "none";
  list(): Promise<DesignListItem[]>;
  get(id: string): Promise<SavedDesign | null>;
  save(d: DesignInput): Promise<SavedDesign>;
  remove(id: string): Promise<void>;
}

const toItem = (d: SavedDesign): DesignListItem => ({
  id: d.id, name: d.name, createdAt: d.createdAt, segmentId: d.segmentId, summary: d.summary,
  productName: d.product.name, hasCritique: !!d.critiqueLog,
});

/** Minimal structural check for either product category. */
export function isProductShape(p: unknown): p is Product {
  const x = p as Record<string, unknown> | null;
  if (!x || typeof x !== "object" || typeof x.name !== "string" || !Array.isArray(x.transport)) return false;
  if (x.category === "footwear") {
    const u = x.upper as { materials?: unknown } | undefined, s = x.sole as { materials?: unknown } | undefined;
    return Array.isArray(u?.materials) && Array.isArray(s?.materials) && typeof x.assemblyKwh === "number";
  }
  if (x.category === "bags" || x.category === "furniture" || x.category === "packaged") {
    return Array.isArray(x.parts) && typeof x.processKwh === "number" && typeof x.scrap === "number";
  }
  return (x.category === undefined || x.category === "apparel" || x.category === "home-textiles") && Array.isArray(x.materials) && typeof x.weightKg === "number";
}

/** Reject obviously malformed input before it reaches storage. */
export function checkDesignInput(x: unknown): string | null {
  const d = x as Partial<DesignInput>;
  if (!d || typeof d !== "object") return "Expected a design.";
  if (typeof d.name !== "string" || !d.name.trim() || d.name.length > 120) return "Name must be 1–120 characters.";
  if (!isProductShape(d.product)) return "Missing product.";
  if (typeof d.segmentId !== "string" || !d.settings || typeof d.settings.priceJnd !== "number") return "Missing segment or settings.";
  if (!d.summary || typeof d.summary.singleScore_uPt !== "number") return "Missing summary.";
  if (d.aiIdeas != null && !Array.isArray(d.aiIdeas)) return "aiIdeas must be a list.";
  return null;
}

// ---------------------------------------------------------------------------------------------

export class FileStore implements DesignStore {
  kind = "file" as const;
  constructor(private file: string) {}
  private read(): SavedDesign[] {
    if (!existsSync(this.file)) return [];
    try { return JSON.parse(readFileSync(this.file, "utf8")) as SavedDesign[]; } catch { return []; }
  }
  private write(all: SavedDesign[]) {
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(all, null, 1));
  }
  async list() { return this.read().map(toItem).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async get(id: string) { return this.read().find((d) => d.id === id) ?? null; }
  async save(d: DesignInput) {
    const saved: SavedDesign = { ...d, aiIdeas: d.aiIdeas ?? [], critiqueLog: d.critiqueLog ?? null, id: randomUUID(), createdAt: new Date().toISOString() };
    this.write([...this.read(), saved]);
    return saved;
  }
  async remove(id: string) { this.write(this.read().filter((d) => d.id !== id)); }
}

// ---------------------------------------------------------------------------------------------

/** Supabase over its REST API (PostgREST), so no extra client library is needed. */
export class SupabaseStore implements DesignStore {
  kind = "supabase" as const;
  constructor(private url: string, private key: string) {}

  private async req<T>(pathAndQuery: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.url.replace(/\/$/, "")}/rest/v1/${pathAndQuery}`, {
      ...init,
      headers: { apikey: this.key, Authorization: `Bearer ${this.key}`, "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers ?? {}) },
    });
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return (res.status === 204 ? null : await res.json()) as T;
  }

  private static row(r: RunRow): SavedDesign {
    return {
      id: r.id, name: r.name, createdAt: r.created_at, segmentId: r.segment_id, settings: r.settings, aiIdeas: r.ai_ideas ?? [],
      summary: r.summary, product: r.products.data, critiqueLog: r.critique_logs?.[0]?.log ?? null,
    };
  }

  async list() {
    const rows = await this.req<RunRow[]>("runs?select=id,name,segment_id,settings,ai_ideas,summary,created_at,products(name,data),critique_logs(id)&order=created_at.desc&limit=200");
    return rows.map((r) => ({ ...toItem(SupabaseStore.row({ ...r, critique_logs: [] })), hasCritique: (r.critique_logs?.length ?? 0) > 0 }));
  }
  async get(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const rows = await this.req<RunRow[]>(`runs?id=eq.${id}&select=*,products(name,data),critique_logs(log)`);
    return rows[0] ? SupabaseStore.row(rows[0]) : null;
  }
  async save(d: DesignInput) {
    const [p] = await this.req<{ id: string }[]>("products", { method: "POST", body: JSON.stringify({ name: d.product.name, data: d.product }) });
    const [r] = await this.req<{ id: string }[]>("runs", { method: "POST", body: JSON.stringify({
      product_id: p.id, name: d.name, segment_id: d.segmentId, settings: d.settings, ai_ideas: d.aiIdeas ?? [], summary: d.summary,
    }) });
    if (d.critiqueLog) await this.req("critique_logs", { method: "POST", body: JSON.stringify({ run_id: r.id, log: d.critiqueLog }) });
    return (await this.get(r.id))!;
  }
  async remove(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return;
    const rows = await this.req<{ product_id: string }[]>(`runs?id=eq.${id}&select=product_id`);
    await this.req(`runs?id=eq.${id}`, { method: "DELETE" });
    if (rows[0]) await this.req(`products?id=eq.${rows[0].product_id}`, { method: "DELETE" });
  }
}

interface RunRow {
  id: string; name: string; segment_id: string; settings: PvSettings; ai_ideas: unknown[]; summary: DesignSummary; created_at: string;
  products: { name: string; data: Product }; critique_logs?: { id?: string; log?: unknown }[];
}

/** Serverless hosts (Vercel) have a read-only file system: without Supabase, saving is off. */
export class NoStore implements DesignStore {
  kind = "none" as const;
  async list() { return []; }
  async get() { return null; }
  async save(): Promise<SavedDesign> { throw new Error("Saving needs Supabase on this deployment (set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY)."); }
  async remove() {}
}

export function createStore(): DesignStore {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) return new SupabaseStore(url, key);
  if (process.env.VERCEL) return new NoStore();
  const here = path.dirname(fileURLToPath(import.meta.url));
  return new FileStore(process.env.DESIGNS_FILE ?? path.join(here, ".data", "designs.json"));
}
