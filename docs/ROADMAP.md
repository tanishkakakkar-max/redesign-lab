# Roadmap: prompts to paste into Claude Code

Work through these one at a time. Each prompt is self-contained; paste it into Claude Code from
the project folder. Commit after each step once `npm test` passes.

---

## 1. Real impact data

> Replace the placeholder factors in `src/data/factors.ts` with sourced values. Add a `source` and
> `year` field to every material, dye, grid and transport factor, and show the source as a tooltip in
> `ImpactPanel`. Use published, citable figures (e.g. EU PEF/EF 3.1 datasets, Textile Exchange
> Material Change reports, Ember for grid intensity, GLEC for freight). Where you can't find a figure,
> keep the placeholder and mark it `source: "placeholder"` so the UI flags it. Update the hand-calculated
> test to the new numbers and show me the before/after totals for the example tee.

## 2. More impact categories

> Extend `CategoryKey` from 6 to the full 16 EF 3.1 categories. Add the missing factors (marked as
> placeholders where unknown), keep the UI readable by grouping categories, and replace
> `averageCut` with an EF 3.1-style normalised and weighted single score. Keep the old average as an
> option. Add tests.

## 3. JND research (RAG)

> I'm going to add consumer psychology papers on just-noticeable differences (price thresholds,
> Weber's law in pricing, textile hand-feel and colour difference thresholds, reference price
> research) as PDFs in `research/`. Build a small retrieval step: chunk and embed the PDFs, and give
> the critic and the lever scoring access to the most relevant passages. Every noticeability score and
> JND threshold in the UI must then show a citation (paper, page). Thresholds without a citation are
> labelled "assumed".

## 4. Critique loop upgrades

> Make the critique loop in `src/lib/critiqueLoop.ts` stronger: let me define personas (name, segment,
> priorities, a quote) in `src/data/personas.ts`; add a business persona that can veto levers for cost
> or supply-chain reasons; let the critic propose a NEW lever variant (e.g. "30% recycled instead of
> 50%") that the engine then evaluates; stop when the design holds for two rounds in a row. Log every
> round to JSON and let me download it.

## 5. AI-brainstormed levers

> Add a "Brainstorm more ideas" button. Send the product, hotspots and existing levers to Claude via
> a new `/api/brainstorm` route and ask for product-specific redesign ideas as structured edits to the
> Product type (material swap, % change, process change, wears change, price %). Validate them,
> turn valid ones into `Lever` objects, and run them through the same LCA and PV scoring. Reject ideas
> that can't be expressed as product edits and show why.

## 6. Save, compare, export

> Add saving with Supabase (products, runs, critique logs) and a compare view for two saved designs.
> Add export of the full report (inputs, LCA by stage, equation, critique rounds, sources) as PDF and
> JSON.

## 7. Beyond apparel

> Generalise the Product type so a category (apparel, footwear, home goods) defines its own stages,
> inputs and levers. Keep apparel working exactly as now (tests must pass), then add footwear.

## 8. Deploy

> Deploy to Vercel: front end as static, `/api/*` as serverless functions, `ANTHROPIC_API_KEY` as an
> environment variable. Add a footer: "Screening-level LCA, not verified."
