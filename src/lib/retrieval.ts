// Retrieval over the JND research corpus (roadmap step 3). Pure: no fs, no fetch.
//
// PDFs in research/ are turned into page-tagged chunks by `npm run research:index`
// (server/research/indexer.ts). This module chunks pages and ranks chunks for a query with
// BM25, a lexical ranking function. Anthropic has no embeddings API, and BM25 needs no second
// key; `Retriever` is the seam where an embedding-based retriever can be swapped in later.

export interface PageText { file: string; title: string; page: number; text: string }

export interface Chunk {
  id: string;
  file: string;
  title: string;
  /** 1-based PDF page the chunk starts on. */
  page: number;
  text: string;
}

export interface Hit { chunk: Chunk; score: number }

export interface Retriever { search(query: string, k?: number): Hit[] }

const STOP = new Set(
  "a an and are as at be but by for from has have in into is it its of on or that the their this to was were which with we our not than these those can may also more most such been".split(" "),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}%]+/gu, " ")
    .split(" ")
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/** Split pages into overlapping word windows, each tagged with its starting page. */
export function chunkPages(pages: PageText[], size = 180, overlap = 40): Chunk[] {
  const out: Chunk[] = [];
  for (const p of pages) {
    const words = p.text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    if (!words.length) continue;
    const step = Math.max(1, size - overlap);
    for (let i = 0, n = 0; i < words.length; i += step, n++) {
      const text = words.slice(i, i + size).join(" ");
      if (text.length < 40 && i > 0) break;
      out.push({ id: `${p.file}#p${p.page}-${n}`, file: p.file, title: p.title, page: p.page, text });
      if (i + size >= words.length) break;
    }
  }
  return out;
}

/** BM25 (k1 = 1.2, b = 0.75). */
export function buildBm25(chunks: Chunk[], k1 = 1.2, b = 0.75): Retriever {
  const docs = chunks.map((c) => tokenize(c.text));
  const avgLen = docs.reduce((a, d) => a + d.length, 0) / Math.max(1, docs.length);
  const df = new Map<string, number>();
  const tfs = docs.map((d) => {
    const tf = new Map<string, number>();
    for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return tf;
  });
  const N = docs.length;
  const idf = (t: string) => {
    const n = df.get(t) ?? 0;
    return Math.log(1 + (N - n + 0.5) / (n + 0.5));
  };

  return {
    search(query: string, k = 5): Hit[] {
      const q = [...new Set(tokenize(query))];
      if (!q.length || !N) return [];
      const hits: Hit[] = [];
      tfs.forEach((tf, i) => {
        let s = 0;
        for (const t of q) {
          const f = tf.get(t);
          if (!f) continue;
          s += idf(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * docs[i].length / avgLen));
        }
        if (s > 0) hits.push({ chunk: chunks[i], score: s });
      });
      return hits.sort((a, b2) => b2.score - a.score).slice(0, k);
    },
  };
}

/** A citation for a noticeability score or JND threshold. */
export interface Citation {
  /** Paper title (or file name). */
  paper: string;
  page: number;
  /** Short supporting excerpt. */
  quote?: string;
}

export const formatCitation = (c: Citation) => `${c.paper}, p. ${c.page}`;

/** Search queries used to find evidence for each lever dimension and threshold. */
export const DIMENSION_QUERIES: Record<string, string> = {
  price: "price increase just noticeable difference threshold reference price Weber law consumers",
  quality: "perceived quality difference detection threshold consumers notice product change",
  look: "colour difference threshold delta E perceptibility consumers fabric",
  feel: "textile hand feel difference threshold softness tactile perception",
  convenience: "consumer effort convenience laundry behaviour compliance care label",
  eco: "eco label sustainability claim consumer perception environmental benefit willingness to pay",
  longevity: "garment durability lifetime consumers perceive value longer lasting",
};

export const THRESHOLD_QUERIES = {
  priceJnd: "just noticeable difference price change percent threshold Weber fraction",
  claimThreshold: "environmental claim magnitude consumers notice percent reduction credibility",
};

/** Which chunk ids a citation could legitimately point to: same file title and page. Used to validate Claude output. */
export function citationMatches(c: Citation, hits: Hit[]): boolean {
  return hits.some((h) => h.chunk.page === c.page && (h.chunk.title === c.paper || h.chunk.file === c.paper));
}
