// Build the research index: every PDF in research/ → page-tagged chunks in research/index.json.
//   npm run research:index
// Re-run whenever you add or remove PDFs. Titles come from PDF metadata, else the file name.

import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { extractText, getDocumentProxy, getMeta } from "unpdf";
import { chunkPages, type PageText } from "../../src/lib/retrieval.js";
import { INDEX_PATH, RESEARCH_DIR, type ResearchIndex } from "./store.js";

async function readPdf(file: string): Promise<PageText[]> {
  const buf = new Uint8Array(await readFile(path.join(RESEARCH_DIR, file)));
  const pdf = await getDocumentProxy(buf);
  let title = file.replace(/\.pdf$/i, "");
  try {
    const meta = await getMeta(pdf);
    const t = (meta.info as Record<string, unknown> | undefined)?.Title;
    if (typeof t === "string" && t.trim().length > 5) title = t.trim();
  } catch { /* keep file name */ }
  const { text } = await extractText(pdf, { mergePages: false });
  return (text as string[]).map((t, i) => ({ file, title, page: i + 1, text: t }));
}

async function main() {
  const files = (await readdir(RESEARCH_DIR)).filter((f) => f.toLowerCase().endsWith(".pdf")).sort();
  if (!files.length) {
    console.log(`No PDFs in ${RESEARCH_DIR}. Add papers there and run again.`);
  }
  const pages: PageText[] = [];
  const papers: ResearchIndex["papers"] = [];
  for (const f of files) {
    try {
      const p = await readPdf(f);
      pages.push(...p);
      const chars = p.reduce((a, x) => a + x.text.length, 0);
      papers.push({ file: f, title: p[0]?.title ?? f, pages: p.length });
      console.log(`  ${f}: ${p.length} pages, ${chars.toLocaleString()} chars${chars < 200 ? "  (no text layer? scanned PDFs need OCR first)" : ""}`);
    } catch (e) {
      console.error(`  ${f}: failed (${(e as Error).message})`);
    }
  }
  const chunks = chunkPages(pages);
  const index: ResearchIndex = { builtAt: new Date().toISOString(), papers, chunks };
  await writeFile(INDEX_PATH, JSON.stringify(index));
  console.log(`Indexed ${papers.length} paper(s), ${chunks.length} chunks → ${path.relative(process.cwd(), INDEX_PATH)}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
