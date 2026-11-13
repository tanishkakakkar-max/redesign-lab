# Research corpus (JND papers)

Drop consumer-psychology PDFs here: just-noticeable differences, Weber's law in pricing, reference
prices, textile hand-feel and colour-difference thresholds, eco-claim perception.

```bash
npm run research:index   # PDFs → research/index.json (page-tagged passages)
```

Then use **Research evidence** in the app to find passages for any noticeability score or threshold,
get a cited value from Claude, and save it. Saved citations live in `citations.json` and replace the
assumed values in the scoring. Every score without a citation is labelled "assumed" in the UI.

- PDFs and `index.json` are gitignored (they contain the papers' text). `citations.json` is committed.
- Scanned PDFs without a text layer index as empty; run OCR first.
- Retrieval is BM25 (keyword ranking, see `src/lib/retrieval.ts`), not embeddings.
