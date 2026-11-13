# Redesign Lab

Web app where a product manager enters an existing physical product (apparel first), gets a
screening-level cradle-to-grave LCA, and receives the redesign with the best perceived value,
shown as a full equation: **PV = perceived benefit (PB) − perceived sacrifice (PS)**.

Personal portfolio project. Accuracy target: "good enough to work", clearly labelled as
screening-level and unverified. Never present results as ISO-verified.

## Commands
- `npm run dev` — Vite front end (5173) + API server (8787) together
- `npm test` — Vitest engine tests (must stay green)
- `npm run typecheck` / `npm run build`
- `npm start` — production server, serves `dist/` and the API

## Architecture
```
src/data/       personas.ts (critique panel: customer personas per segment + business personas)
                factors.ts (sourced factors: source/year/url per factor), ef.ts (16 EF categories, characterise(),
                normalisation + weights), segments.ts (PV weights), example.ts (fixture)
src/lib/        PURE engine, no React, no fetch:
  types.ts        shared types
  lca.ts          calculateLca(product) -> inventory (6 source-unit indicators) + 16 EF categories; singleScore,
                  impactCut(after, before, metric) — EF single score (default) or legacy 6-indicator average
  levers.ts       LEVERS: each lever is a pure function Product -> Product (+ price %, noticeability 0–3)
  perceivedValue.ts scorePerceivedValue -> PB, PS, PV with a formula string per term; equationText
  recommend.ts    evaluateLevers (each alone) + recommend (greedy bundle under price JND)
  critiqueLoop.ts runCritiqueLoop(critic injected): objections (sacrifice or benefit), business vetoes, lever
                  variants (VARIANTS/buildVariant in levers.ts); stops after 2 holding rounds; loopLog() JSON
  sources.ts      usedSources(product), placeholderCategories, efQuality: provenance for the UI
  edits.ts        ProductEdit DSL + ideaToLever: AI ideas become levers only as validated product edits
  report.ts       buildReport: full JSON report (inputs, LCA by stage, equation, critique, sources)
  retrieval.ts    chunkPages + BM25 search over research/index.json; citationMatches
  citations.ts    applyCitations / applyThresholdCitations: cited values replace assumed ones (never mutate)
  engine.test.ts  hand-calculated fixture + behaviour tests
src/components/ React UI (ProductForm, ImpactPanel, LeverTable, BrainstormPanel, RecommendationPanel, CritiquePanel,
                EvidencePanel, DesignsPanel + reportPdf.ts)
server/         Express API. index.ts (/api/health, /api/critique, /api/brainstorm, /api/designs, /api/research/*),
                brainstorm.ts, storage.ts (Supabase REST if SUPABASE_* set, else server/.data/designs.json)
supabase/       schema.sql (products, runs, critique_logs), claudeCritic.ts (Anthropic SDK)
  research/       indexer.ts (npm run research:index), store.ts (index + citations.json), propose.ts (cited value)
research/       JND paper PDFs (gitignored) + citations.json (committed)
```

## Rules
- Keep `src/lib` pure and framework-free so it can move behind an API or be swapped for Brightway.
- Levers must never mutate their input (there is a test). Always recalculate the LCA; never estimate a lever's effect.
- Every PV term must carry a human-readable `formula` so the UI can show where the number came from.
- Functional unit is **one wear**. Compare designs per wear, not per unit.
- The Anthropic key and the Supabase service-role key live only in `.env` on the server. Never import the SDK in `src/`.
- Claude output is untrusted: validate it (`validate()` in claudeCritic.ts, `validateProposal()` in research/propose.ts)
  before it touches scores. Citations must match a retrieved passage; quotes must appear in it.
- When adding a factor or JND threshold, add its source in a comment (and later in the UI).
- Run `npm test` and `npm run typecheck` before calling a change done.

## Current placeholders (replace in order, see docs/ROADMAP.md)
1. Some factors in `src/data/factors.ts` are still `source: "placeholder"` (dye, packaging, laundry, most fibres'
   non-climate categories). Material factors are cradle-to-fibre-gate; spinning/knitting are modelled as electricity.
2. Noticeability scores and thresholds are "assumed" until a citation is saved (Research evidence panel).
   No papers are in research/ yet. Segment weights are still guesses.
3. 14 of 16 EF categories are converted or proxied from 6 inventory indicators with placeholder constants
   (`CHAR` in ef.ts). Normalisation/weights are EF 3.0 values (EF 3.1 weights are the same).
