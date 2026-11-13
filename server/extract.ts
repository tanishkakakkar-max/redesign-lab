// "Fill from a file": send an uploaded document to Claude and validate what comes back
// (src/lib/extract.ts). PDFs and images go to Claude as document/image blocks; CSV and text go as
// text. For files with a text layer we keep the text to verify Claude's quotes.

import type Anthropic from "@anthropic-ai/sdk";
import { extractText, getDocumentProxy } from "unpdf";
import { CATEGORY_DEFS } from "../src/lib/categories/index.js";
import { type Extraction, fieldSpecs, validateExtraction } from "../src/lib/extract.js";
import type { ProductCategory } from "../src/lib/types.js";
import { askClaude, extractJson } from "./claude.js";

/** Decoded size limit. Vercel caps a request body at 4.5 MB, and base64 adds a third. */
export const MAX_BYTES = 3 * 1024 * 1024;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const TEXT_TYPES = ["text/csv", "text/plain", "text/markdown", "text/tab-separated-values", "application/json"];

class UserError extends Error { userFacing = true; }

const SYSTEM = `You read product documents (spec sheets, bills of materials, tech packs, supplier documents, product pages, and existing LCA or EPD reports) and pull out the data a screening LCA tool needs.

Rules:
- Only report values the document actually states. Never guess or fill gaps with typical values; list missing items under "notFound".
- Every value needs a short quote (≤ 25 words) copied EXACTLY from the document that shows it.
- Use the field names, units and allowed keys given. Convert units where the document gives them (g → kg, % → share 0–1 where the field says share). Map materials to the closest allowed key only when the match is clear (e.g. "recycled polyester" → rpet); otherwise skip it and mention it in "notes".
- If the document is an LCA/EPD, report its headline climate result in "lca": the number in kg CO₂e, what it is per (perUnit), whether it is per one whole product (perProduct), the system boundary, and the method or standard.
- Pick the product category the document is about from the list. If unclear, use null.

Reply with ONLY JSON:
{"category": string|null,
 "fields": [{"field": string, "value": any, "quote": string, "confidence": "high"|"medium"|"low"}],
 "lca": null | {"climateKgCo2e": number, "perUnit": string, "perProduct": boolean, "boundary": "cradle-to-grave"|"cradle-to-gate"|"other", "method": string, "quote": string},
 "notFound": [string],
 "notes": string}`;

/** Field schema for every category, compact enough for the prompt. */
function schema(): unknown {
  return Object.fromEntries((Object.keys(CATEGORY_DEFS) as ProductCategory[]).map((c) => [c, {
    name: CATEGORY_DEFS[c].name,
    fields: Object.fromEntries(Object.entries(fieldSpecs(c)).map(([k, s]) => [k, {
      label: s.label, kind: s.kind,
      ...(s.min !== undefined ? { min: s.min, max: s.max } : {}),
      ...(s.options ? { allowed: s.options } : {}),
      ...(s.kind === "lines" ? { item: s.lineUnit === "kg" ? "{part, component, kg}" : "{material, percent}" } : {}),
      ...(s.kind === "transport" ? { item: "{mode: sea|truck|rail|air, km}" } : {}),
    }])),
  }]));
}

export async function extractFromFile(f: { fileName: string; mediaType: string; data: string; category: string }): Promise<Extraction & { fileName: string }> {
  const category = (f.category in CATEGORY_DEFS ? f.category : "apparel") as ProductCategory;
  const type = f.mediaType.toLowerCase();
  if (/spreadsheetml|ms-excel|\.xlsx?$/i.test(type) || /\.xlsx?$/i.test(f.fileName)) {
    throw new UserError("Excel files aren't supported yet. Export the sheet as CSV (File → Save As → CSV) and upload that.");
  }
  const bytes = Buffer.from(f.data, "base64");
  if (!bytes.length) throw new UserError("The file is empty.");
  if (bytes.length > MAX_BYTES) throw new UserError("Files must be 3 MB or smaller.");

  let block: Anthropic.ContentBlockParam;
  let sourceText: string | null;
  if (type === "application/pdf") {
    block = { type: "document", source: { type: "base64", media_type: "application/pdf", data: bytes.toString("base64") } } as Anthropic.ContentBlockParam;
    try {
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const { text } = await extractText(pdf, { mergePages: true });
      const t = String(text);
      sourceText = t.trim().length > 50 ? t : null; // scanned PDF: no text layer to verify against
    } catch { sourceText = null; }
  } else if (IMAGE_TYPES.includes(type)) {
    block = { type: "image", source: { type: "base64", media_type: type as "image/png", data: bytes.toString("base64") } };
    sourceText = null;
  } else if (TEXT_TYPES.includes(type) || /\.(csv|txt|md|tsv|json)$/i.test(f.fileName)) {
    sourceText = bytes.toString("utf8").slice(0, 150_000);
    block = { type: "text", text: `File "${f.fileName}":\n\n${sourceText}` };
  } else {
    throw new UserError("Upload a PDF, CSV, text file or image (PNG, JPG, WebP).");
  }

  const text = await askClaude({
    system: SYSTEM,
    user: [
      block,
      { type: "text", text: `The tool's form is currently set to "${category}". Categories and their fields:\n${JSON.stringify(schema())}` },
    ],
    effort: "medium",
  });
  return { ...validateExtraction(extractJson(text), category, sourceText), fileName: f.fileName.slice(0, 120) };
}
