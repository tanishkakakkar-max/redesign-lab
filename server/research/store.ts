// Research corpus on the server: the BM25 index over research/index.json and the saved citations
// (research/citations.json). Citations are only accepted if they point at an indexed page.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CitationStore, CitedValue } from "../../src/lib/citations.js";
import { buildBm25, type Chunk, type Citation, type Retriever } from "../../src/lib/retrieval.js";

export type { CitationStore, CitedValue };

const here = path.dirname(fileURLToPath(import.meta.url));
export const RESEARCH_DIR = path.resolve(here, "../../research");
export const INDEX_PATH = path.join(RESEARCH_DIR, "index.json");
export const CITATIONS_PATH = path.join(RESEARCH_DIR, "citations.json");

export interface ResearchIndex {
  builtAt: string;
  papers: { file: string; title: string; pages: number }[];
  chunks: Chunk[];
}

let index: ResearchIndex | null = null;
let retriever: Retriever | null = null;

export function loadIndex(): ResearchIndex | null {
  if (!existsSync(INDEX_PATH)) { index = null; retriever = null; return null; }
  index = JSON.parse(readFileSync(INDEX_PATH, "utf8")) as ResearchIndex;
  retriever = buildBm25(index.chunks);
  return index;
}

export const getIndex = () => index;
export const getRetriever = () => retriever;

export function loadCitations(): CitationStore {
  if (!existsSync(CITATIONS_PATH)) return { levers: {}, thresholds: {} };
  try {
    const c = JSON.parse(readFileSync(CITATIONS_PATH, "utf8")) as Partial<CitationStore>;
    return { levers: c.levers ?? {}, thresholds: c.thresholds ?? {} };
  } catch {
    return { levers: {}, thresholds: {} };
  }
}

export function saveCitations(store: CitationStore): void {
  writeFileSync(CITATIONS_PATH, JSON.stringify(store, null, 2) + "\n");
}

/** Does this citation point at a real indexed page? */
export function isIndexedPage(c: Citation): boolean {
  return !!index?.chunks.some((ch) => ch.page === c.page && (ch.title === c.paper || ch.file === c.paper));
}
