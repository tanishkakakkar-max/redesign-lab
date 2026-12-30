# Redesign Lab

Web app where a product manager enters an existing physical product (apparel, home textiles, footwear,
bags, furniture or packaged goods), or uploads a spec sheet / BOM / LCA report to fill it in, gets a
screening-level cradle-to-grave LCA, and receives the redesign with the best perceived value,
shown as a full equation: **PV = perceived benefit (PB) − perceived sacrifice (PS)**.

Personal portfolio project. Accuracy target: "good enough to work", clearly labelled as
screening-level and unverified. Never present results as ISO-verified.

## Commands
- `npm run dev` — Vite front end (5173) + API server (8787) together
- `npm test` — Vitest engine tests (must stay green)
- `npm run typecheck` / `npm run build`
- `npm start` — production server, serves `dist/` and the API
- `npm run research:index` — index PDFs in research/ for the JND evidence search

## Architecture
```
src/data/       factors.ts (sourced factors: source/year/url per factor; fibres, soles, adhesives, grid, freight)
                ef.ts (16 EF categories, characterise(), normalisation + weights)
                personas.ts (the five critique roles, adapted per category and segment)
                components.ts (bill-of-materials components: metals, woods, foams, plastics, glass, board, contents)
                segments.ts (PV weights), example.ts (tee), exampleShoe.ts (sneaker), examplesMore.ts (duvet, tote,
                chair, bottled drink)
src/lib/        PURE engine, no React, no fetch:
  types.ts        shared types. Product = ApparelProduct (apparel, home-textiles) | FootwearProduct | BomProduct
                  (bags, furniture, packaged); no category = apparel. isTextile / isFootwear / isBom
  categories/     CategoryDef per product category: stages, example, inventory model, levers, sources, describe
                  apparel.ts (+ homeTextiles), footwear.ts, bom.ts (bags, furniture, packaged: one parts-list model,
                  category-specific stages), shared.ts (electricity, freight, packaging, EOL), index.ts (categoryOf, leversFor)
  lca.ts          calculateLca(product) -> category inventory (6 source-unit indicators) + 16 EF categories;
                  singleScore, impactCut(after, before, metric) — EF single score (default) or legacy 6-indicator average
  levers.ts       apparel LEVERS + GENERIC_LEVERS; VARIANTS/buildVariant; conflicts. footwearLevers.ts, bomLevers.ts.
                  Each lever is a pure function Product -> Product (+ price %, noticeability 0–3), guarded by category.
  perceivedValue.ts scorePerceivedValue -> PB, PS, PV with a formula string per term; equationText
  recommend.ts    evaluateLevers (each alone) + recommend (greedy bundle under price JND)
  critiqueLoop.ts the redesign-critique-loop skill as a state machine: startLoop / critiqueRound / decide /
                  runAuto; five-role verdicts, one design-changing revision per round, honesty rules enforced in
                  code (enforceHonesty, withStatus), finalOutput (the skill's 7 parts), loopLog() JSON
  design.ts       Design (levers + price offset) -> evaluateDesign: LCA adjusted for behaviour params, PV, change table
  changeTable.ts  the skill's JND change table + jndCheck; ASSUMED_JND thresholds where no research is cited
  sources.ts      usedSources(product), placeholderCategories, efQuality: provenance for the UI
  edits.ts        ProductEdit DSL (ops per category) + ideaToLever: AI ideas become levers only as validated edits
  extract.ts      fieldSpecs per category, validateExtraction (quotes must appear in the file's text), applyExtraction
  whatif.ts       evaluateSelection / partialAdoption: any lever set, and every subset of the recommendation, each a real LCA
  report.ts       buildReport: full JSON report (inputs, LCA by stage, equation, critique, sources)
  retrieval.ts    chunkPages + BM25 search over research/index.json; citationMatches
  citations.ts    applyCitations / applyThresholdCitations: cited values replace assumed ones (never mutate)
  *.test.ts       hand-calculated fixtures (tee, sneaker) + behaviour tests
src/components/ React UI, one page per section: pages.tsx = page list, hash routing (#/impact), nav; App.tsx keeps every page
                mounted (hidden) so critique and what-if state survives switching (ProductForm, UploadPanel, ImpactPanel, LeverTable, BrainstormPanel, RecommendationPanel, WhatIfPanel, CritiquePanel,
                EvidencePanel, DesignsPanel + reportPdf.ts)
server/         claude.ts = askClaude() (max_tokens/effort/stop-reason handling for every Claude call)
                Express API. app.ts = createApp() with all routes (/api/health, /api/critique, /api/brainstorm,
                /api/designs, /api/research/*), optional ACCESS_CODE gate; index.ts = local listener + dist/
  claudeCritic.ts (Anthropic SDK), brainstorm.ts, extract.ts (/api/extract: PDF/CSV/text/image → form values), storage.ts (Supabase REST if SUPABASE_* set, else server/.data)
  research/       indexer.ts, store.ts (index + citations.json), propose.ts (cited value from Claude)
api/index.ts    Vercel serverless entry (exports createApp()); vercel.json rewrites /api/* to it
supabase/       schema.sql (products, runs, critique_logs)
research/       JND paper PDFs (gitignored) + citations.json (committed)
```

## Project skill: redesign-critique-loop
`.claude/skills/redesign-critique-loop/SKILL.md` is the source of truth for how redesigns are critiqued:
five personas (price-sensitive regular, convenience-first user, habit-driven loyalist, lapsed
eco-intender, business-side critic), a JND change table, Accept / Accept with trade-off / Reject
verdicts, no conceding to persuasion, no softening, behaviour parameters that feed the LCA, and a
5-round limit.
- Use the skill directly when I ask you to critique a specific redesign in chat.
- The app's automated loop (`src/lib/critiqueLoop.ts`, `server/claudeCritic.ts`) is a simplified
  version of it. When you change the critique loop, move it closer to the skill, not away from it,
  and keep the SYSTEM prompt in claudeCritic.ts in sync with the skill.
- The app's loop follows the skill: five roles, change table, verdicts, one design-changing revision per
  round, interactive or automatic mode, behaviour parameters fed to the LCA (careCompliance blends the use
  phase; wearsRealised = share of the redesign's EXTRA wears used), the 5-round limit and the 7-part final
  output. Honesty rules are enforced in code, not just the prompt; src/lib/critique.test.ts covers them.
- App-specific choices: a design that the panel accepts but that no longer cuts impact is "not worth it";
  at the round limit the last revision is reported, not applied, so the final output is a judged design.

## Adding a product category
Add its Product type to the `Product` union in types.ts, write a `CategoryDef` in src/lib/categories/, register it in
`CATEGORY_DEFS`, add its edit ops to `OPS_BY_CATEGORY` (edits.ts) and its form fields to ProductForm. Existing
categories must keep passing their hand-calculated tests.

## Rules
- Keep `src/lib` pure and framework-free so it can move behind an API or be swapped for Brightway.
- Levers must never mutate their input (there is a test). Always recalculate the LCA; never estimate a lever's effect.
- Every PV term must carry a human-readable `formula` so the UI can show where the number came from.
- Functional unit is **one use** (CategoryDef.useNoun: wear, use, day of use, serving). Compare designs per use,
  not per unit. The engine still calls the field expectedWears / perWear.
- The Anthropic key and the Supabase service-role key live only in `.env` on the server. Never import the SDK in `src/`.
- Claude output is untrusted: validate it (`validate()` in claudeCritic.ts, `validateProposal()` in research/propose.ts,
  `ideaToLever()` in edits.ts) before it touches scores. Citations must match a retrieved passage; quotes must appear in it.
- When adding a factor or JND threshold, add its source in a comment (and later in the UI).
- Run `npm test` and `npm run typecheck` before calling a change done.

## Current placeholders (replace in order, see docs/ROADMAP.md)
1. Some factors in `src/data/factors.ts` are still `source: "placeholder"` (dye, packaging, laundry, most fibres'
   non-climate categories, and nearly all footwear factors). Material factors are cradle-to-fibre-gate;
   spinning/knitting are modelled as electricity. Every bill-of-materials component (components.ts) is a
   placeholder. Footwear assembly energy is calibrated so the example sneaker
   lands near Cheah et al. (2013), 14 ± 2.7 kg CO₂e per pair.
2. Noticeability scores and thresholds are "assumed" until a citation is saved (Research evidence panel).
   No papers are in research/ yet. Segment weights are still guesses.
3. 14 of 16 EF categories are converted or proxied from 6 inventory indicators with placeholder constants
   (`CHAR` in ef.ts). Normalisation/weights are EF 3.0 values (EF 3.1 weights are the same).
