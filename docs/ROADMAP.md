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

## 4. Critique loop: match the redesign-critique-loop skill

> Read `.claude/skills/redesign-critique-loop/SKILL.md`. Rebuild the app's critique loop so it follows
> that skill as closely as an app can:
> - Put the five personas in `src/data/personas.ts`, adapted per product category and segment.
> - Show a change table per round: attribute, baseline, redesign, % change, benefit/sacrifice, JND
>   threshold, source, over/under. Use the JND data from step 3; mark missing ones "No data - assumption".
> - Each persona returns a verdict (Accept / Accept with logged trade-off / Reject) and one objection.
> - The critic proposes a concrete revision that changes the design (e.g. a new lever variant like
>   "30% recycled instead of 50%" or a price change), which the engine then evaluates for real.
> - Interactive mode: pause after each round and let me accept the revision, overrule a persona, add a
>   counterargument, or change direction. Keep an automatic mode too.
> - Behaviour parameters (care-label compliance, wears before discard, adoption, customer loss) are
>   recorded with confidence levels and fed back into the LCA recalculation.
> - Enforce the honesty rules: no conceding without a design change, no softening, over-JND sacrifices
>   rejected unless an over-JND benefit outweighs them, "not worth it" is a valid result, 5-round limit.
> - Final output matches the skill's: final redesign, change table, behaviour parameters, scored value
>   equation with weights and arithmetic, decision trail, unresolved issues, smallest real-world test.
> Add tests for the honesty rules using a mock critic.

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
