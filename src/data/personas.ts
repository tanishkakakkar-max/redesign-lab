import type { PerceptionDim, ProductCategory } from "../lib/types.js";

// Critique panel: the five roles from .claude/skills/redesign-critique-loop/SKILL.md, adapted to the
// product category and customer segment. Every panel always has all five roles.
// These are illustrative archetypes, not research-derived segments.

export type RoleId = "price" | "convenience" | "loyalist" | "eco-intender" | "business";

export interface Persona {
  /** Stable role id: the loop's honesty rules track verdicts per role across rounds. */
  role: RoleId;
  /** Role name from the skill. */
  name: string;
  kind: "customer" | "business";
  /** Who this is for this product and segment. */
  profile: string;
  /** What they care about most, highest first. */
  priorities: PerceptionDim[];
  /** How they talk, so the critic stays in character. */
  quote: string;
}

const ROLES: Record<RoleId, Omit<Persona, "profile" | "quote"> & { brief: string }> = {
  price: { role: "price", name: "Price-sensitive regular", kind: "customer", priorities: ["price", "quality"],
    brief: "Reacts to any cost increase, compares to alternatives, asks \"why am I paying more?\"" },
  convenience: { role: "convenience", name: "Convenience-first user", kind: "customer", priorities: ["convenience", "price"],
    brief: "Counts extra steps, effort, care changes, waiting." },
  loyalist: { role: "loyalist", name: "Habit-driven loyalist", kind: "customer", priorities: ["feel", "look", "quality"],
    brief: "Notices and resents changes to the familiar sensory experience. Channels the paper-straw backlash." },
  "eco-intender": { role: "eco-intender", name: "Lapsed eco-intender", kind: "customer", priorities: ["eco", "longevity", "convenience"],
    brief: "Supports the redesign in principle but behaves inconsistently. Predicts actual behaviour, not stated attitudes." },
  business: { role: "business", name: "Business-side critic", kind: "business", priorities: ["price"],
    brief: "Unit cost, supply-chain risk, operations, staff training, and \"would customers feel tricked if they found out?\"" },
};

/** Per category: who each role is and how they talk. */
const CONTEXT: Record<ProductCategory, Record<RoleId, { profile: string; quote: string }>> = {
  apparel: {
    price: { profile: "Buys basics on sale, compares to fast-fashion alternatives.", quote: "It's a tee. If it costs more, I'll get the cheaper one." },
    convenience: { profile: "One hot wash for everything, into the dryer.", quote: "I'm not hand-sorting laundry or line drying." },
    loyalist: { profile: "Rebuys the same tee every year and knows how it feels and hangs.", quote: "If it feels different, I notice, and I don't rebuy." },
    "eco-intender": { profile: "Says sustainability matters; still washes warm and replaces clothes on trend.", quote: "I'd tick the eco box, then do what I always do." },
    business: { profile: "Head of sourcing and merchandising.", quote: "Can our mills supply this at volume and margin by next season?" },
  },
  footwear: {
    price: { profile: "Buys trainers on promotion, compares across brands.", quote: "Why is this pair more than last year's?" },
    convenience: { profile: "Wants shoes that need no break-in, no special care, easy returns.", quote: "If it needs breaking in or babying, it goes back." },
    loyalist: { profile: "Has worn the same model for years and knows its cushioning and fit.", quote: "Change the foam and I'll feel it on the first run." },
    "eco-intender": { profile: "Likes recycled materials; still retires shoes when they look worn, not when they wear out.", quote: "I'd buy the greener pair, then replace it when it looks tired." },
    business: { profile: "Head of product and factory relations.", quote: "Will the factory hit quality and cost on this, and will returns go up?" },
  },
};

/** How the segment shifts each role. */
const SEGMENT_TWIST: Record<string, string> = {
  eco: "Segment: eco-motivated. Cares about credible claims and longevity; distrusts vague green marketing.",
  main: "Segment: mainstream. Balanced on price, quality and look; eco is a tie-breaker.",
  cheap: "Segment: price-sensitive. Every percent of price matters more than anything else.",
};

/** The five-role panel for a product category and customer segment. */
export function personasFor(category: ProductCategory, segmentId: string): Persona[] {
  const ctx = CONTEXT[category];
  const twist = SEGMENT_TWIST[segmentId] ?? "";
  return (Object.keys(ROLES) as RoleId[]).map((r) => ({
    role: r, name: ROLES[r].name, kind: ROLES[r].kind, priorities: ROLES[r].priorities,
    profile: `${ROLES[r].brief} ${ctx[r].profile}${r === "business" ? "" : ` ${twist}`}`.trim(),
    quote: ctx[r].quote,
  }));
}

export const ROLE_IDS = Object.keys(ROLES) as RoleId[];
