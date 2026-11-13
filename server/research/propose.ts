// Ask Claude to propose a cited value for one noticeability score or JND threshold, using only
// retrieved passages. Output is untrusted: the citation must point at one of the passages shown,
// the quote must appear in that passage, and the value must be in range.

import Anthropic from "@anthropic-ai/sdk";
import type { Hit } from "../../src/lib/retrieval";
import type { CitedValue } from "./store";

export type Target =
  | { kind: "lever"; leverId: string; leverName: string; leverNote: string; dim: string; current: number }
  | { kind: "threshold"; key: "priceJnd" | "claimThreshold"; current: number };

export interface Proposal { value: number; citation: CitedValue; reasoning: string }

const SYSTEM = `You help calibrate a product-redesign tool with consumer psychology research on just-noticeable differences (JND).
You are given numbered passages from research papers, each with its paper title and page.
Propose a value ONLY if a passage directly supports it. Otherwise reply {"value":null}.
Reply with ONLY JSON: {"value": number|null, "passage": number, "quote": string (≤ 30 words, copied exactly from that passage), "reasoning": string (≤ 60 words)}`;

function describe(t: Target): string {
  if (t.kind === "threshold") {
    return t.key === "priceJnd"
      ? `The price JND: the % price increase below which customers barely notice (current assumption ${t.current}%). Value is a percentage, 1–40.`
      : `The eco-claim threshold: the % environmental impact cut below which a sustainability claim reads as meaningless (current assumption ${t.current}%). Value is a percentage, 1–60.`;
  }
  return `How noticeable and disliked is this change on the "${t.dim}" dimension, scored 0–3 (0 = unnoticed, 1 = noticed by some, 2 = clearly noticed, 3 = deal-breaker)? Lever: "${t.leverName}" (${t.leverNote}). Current assumed score: ${t.current}.`;
}

const range = (t: Target): [number, number] => (t.kind === "lever" ? [0, 3] : t.key === "priceJnd" ? [1, 40] : [1, 60]);
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function validateProposal(raw: unknown, hits: Hit[], t: Target): Proposal | null {
  const r = raw as { value?: unknown; passage?: unknown; quote?: unknown; reasoning?: unknown };
  if (typeof r?.value !== "number" || !Number.isFinite(r.value)) return null;
  const [lo, hi] = range(t);
  if (r.value < lo || r.value > hi) return null;
  const idx = Number(r.passage) - 1;
  const hit = hits[idx];
  if (!hit) return null;
  const quote = typeof r.quote === "string" ? r.quote : "";
  if (!quote || !squash(hit.chunk.text).includes(squash(quote))) return null;
  return {
    value: r.value,
    citation: { paper: hit.chunk.title, page: hit.chunk.page, quote, value: r.value },
    reasoning: String(r.reasoning ?? "").slice(0, 400),
  };
}

export async function proposeWithClaude(t: Target, hits: Hit[]): Promise<Proposal | null> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const passages = hits.map((h, i) => `[${i + 1}] ${h.chunk.title}, p. ${h.chunk.page}\n${h.chunk.text}`).join("\n\n");
  const msg = await client.messages.create({
    model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
    max_tokens: 600,
    system: SYSTEM,
    messages: [{ role: "user", content: `${describe(t)}\n\nPassages:\n\n${passages}` }],
  });
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  const s = text.indexOf("{"), e = text.lastIndexOf("}");
  if (s < 0 || e < s) return null;
  return validateProposal(JSON.parse(text.slice(s, e + 1)), hits, t);
}
