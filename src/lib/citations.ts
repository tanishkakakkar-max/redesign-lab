// Cited noticeability scores and JND thresholds (roadmap step 3). Pure.
//
// Citations are saved in research/citations.json via the API. A citation with a `value` overrides
// the assumed score, so research actually feeds the scoring; scores without one are "assumed".

import type { Citation } from "./retrieval.js";
import type { Lever, PerceptionDim, PvSettings } from "./types.js";

export interface CitedValue extends Citation {
  /** The value the citation supports (noticeability 0–3, or a threshold in %), if any. */
  value?: number;
}

export interface CitationStore {
  levers: Record<string, Partial<Record<PerceptionDim, CitedValue>>>;
  thresholds: Partial<Record<"priceJnd" | "claimThreshold", CitedValue>>;
}

export const EMPTY_CITATIONS: CitationStore = { levers: {}, thresholds: {} };

/** Returns NEW levers with cited values applied to `sacrifice` and citations attached. Never mutates. */
export function applyCitations(levers: Lever[], store: CitationStore): Lever[] {
  return levers.map((l) => {
    const cited = store.levers[l.id];
    if (!cited || !Object.keys(cited).length) return l;
    const sacrifice = { ...l.sacrifice };
    for (const [dim, c] of Object.entries(cited) as [PerceptionDim, CitedValue][]) {
      if (typeof c.value === "number") sacrifice[dim] = Math.max(0, Math.min(3, c.value));
    }
    return { ...l, sacrifice, citations: { ...cited } };
  });
}

/** Thresholds with cited values applied. Never mutates. */
export function applyThresholdCitations(s: PvSettings, store: CitationStore): PvSettings {
  const out = { ...s };
  const p = store.thresholds.priceJnd?.value, c = store.thresholds.claimThreshold?.value;
  if (typeof p === "number") out.priceJnd = p;
  if (typeof c === "number") out.claimThreshold = c;
  return out;
}

export const citationLabel = (c?: Citation) => (c ? `${c.paper}, p. ${c.page}` : "assumed");
