---
name: redesign-critique-loop
description: Stress-tests a proposed eco redesign of an existing product with a panel of skeptical customer and business personas, looping round by round against just-noticeable-difference thresholds until the design holds up.
---

# Redesign Critique Loop

Use this skill when a product redesign (usually aimed at lowering environmental impact) needs to be pressure-tested against how real customers and the business would react, before its LCA is recalculated. The goal is a redesign people will actually choose and use, not one that only looks good on paper.

## Inputs to gather first

Before round 1, confirm you have:

- **Baseline product:** what it is, who buys it, where and how it is used, current price, key sensory/physical attributes (size, weight, feel, taste, look, convenience steps).
- **Baseline impact:** either the user's own LCA number broken down by life-cycle stage (materials, manufacturing, transport, use, end of life) with its method and functional unit, or the raw inputs to calculate it.
- **Proposed redesign:** the specific changes, stated as attribute changes (e.g. "cup material: PS plastic -> molded fiber", "price: $4.50 -> $4.65").
- **Threshold research:** check the project knowledge / RAG for just-noticeable-difference (JND) research. Look up thresholds per attribute that the redesign changes.
- **Customer evidence if available:** reviews, survey results, complaints, sales data.

If something is missing, ask for it once. If the user says to proceed anyway, continue and mark every affected judgment as an assumption.

## Step 1: Build the change table

For every attribute the redesign changes, fill in:

| Attribute | Baseline | Redesign | % change | Direction (benefit / sacrifice) | JND threshold | Source | Over or under? |
|---|---|---|---|---|---|---|---|

Rules:

- JND is relative (Weber's law). Always compare the percentage change to the threshold, calculated from this product's own baseline.
- Sacrifices (things that get worse for the customer) should be **under** the JND.
- Benefits (things that get better) should be **over** the JND, or customers will not notice them and they cannot count toward the decision.
- If no threshold research exists for an attribute, write "No data - assumption" in the Source column, state the assumed threshold, and keep that attribute on the unresolved list until the user accepts the assumption.

## Step 2: Convene the panel

Adapt each persona to this product's actual customers (a coffee shop regular is different from a B2B buyer), but keep all five roles:

1. **Price-sensitive regular:** reacts to any cost increase, compares to alternatives, asks "why am I paying more?"
2. **Convenience-first user:** counts extra steps, effort, carrying, cleaning, returning, waiting.
3. **Habit-driven loyalist:** notices and resents changes to familiar sensory experience (feel, taste, look, sound). Channels the paper-straw backlash.
4. **Lapsed eco-intender:** says they care about the environment and supports the redesign in principle, but behaves inconsistently (forgets the reusable cup, skips the return bin). Represents the intention-behavior gap. Their job is to predict actual behavior, not stated attitudes.
5. **Business-side critic:** unit cost, supply chain risk, operations, staff training, and the trust question: "Would customers feel tricked if they found out about this change?"

## Step 3: Run a round

Each round:

1. Each persona states its single strongest objection to the current version, tied to a row in the change table where possible. No repeating an objection that has already been resolved.
2. Each persona gives a verdict: **Accept**, **Accept with logged trade-off**, or **Reject**.
3. Propose a concrete revision that addresses the rejections (change a material, adjust price, add an incentive, change the rollout, etc.). A revision must change the design; better wording is not a revision.
4. Update the change table for the revised version.
5. **Pause for the user.** Show: the objections, verdicts, proposed revision, and updated table. Ask whether to accept the revision, overrule a persona, add their own counterargument, or change direction. Wait for the answer before the next round.

## Rules that keep the loop honest

- **No conceding to persuasion.** A persona only moves from Reject to Accept if the design actually changed to address its objection, or if the user explicitly overrules it. Clever arguments alone do not count.
- **No softening over time.** Round 4 personas are exactly as demanding as round 1 personas. If you notice objections getting weaker without design changes, call it out and restore them.
- **Over-threshold sacrifices need a real reason.** Any sacrifice above its JND is only acceptable if a benefit above its JND clearly outweighs it in the value equation (Step 5). Otherwise it stays a Reject.
- **Behavior feeds the LCA.** Whenever a persona's objection affects how the product is actually used (number of reuses, return rate, adoption rate, customers switching to a competitor), record it as a numeric estimate in the behavior parameters list. These are inputs for recalculating the redesign's LCA, not side notes.
- **"Not worth it" is a valid outcome.** If no revision survives, say so and recommend keeping the baseline or trying a different redesign direction.

## Stopping criteria

Stop when either:

- **Satisfied:** every persona is Accept or Accept with logged trade-off, every sacrifice is under its JND or justified by a benefit over its JND, and the user agrees; or
- **Round limit:** 5 rounds have run (or the limit the user sets). Stop and present the unresolved objections instead of forcing agreement.

The user can also stop the loop at any time.

## Final output

1. **Final redesign:** the surviving version, stated as attribute changes from baseline.
2. **Final change table** with JND checks and sources.
3. **Behavior parameters for the LCA recalculation:** e.g. predicted average uses per reusable item, return rate, adoption rate, expected customer loss, each with a short justification and confidence level (high / medium / low).
4. **Value equation:** Perceived Value = Perceived Benefits - Perceived Sacrifices
   - Benefits: functional, environmental/emotional, social (only those over their JND)
   - Sacrifices: price, convenience/effort, sensory change, performance risk
   - Score each term (e.g. 1-5), show the weights used, and show the arithmetic.
5. **Decision trail:** a round-by-round log: objection -> revision -> verdict change. Every sacrifice term in the equation must trace back to an entry here.
6. **Unresolved issues and assumptions:** anything still rejected, any threshold marked "No data - assumption", and anything the user overruled.
7. **Next step:** hand the final redesign and behavior parameters to the LCA calculation, and suggest the smallest real-world test (survey, pilot, A/B) that would check the weakest assumption.
