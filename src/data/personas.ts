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
  "home-textiles": {
    price: { profile: "Buys bedding and towels in sales, compares by price per set.", quote: "A duvet cover is a duvet cover. Why is this one dearer?" },
    convenience: { profile: "Washes bedding hot and tumble-dries it so it's back on the bed the same day.", quote: "I'm not line-drying a double duvet cover." },
    loyalist: { profile: "Knows exactly how their favourite sheets feel after a wash.", quote: "If it's scratchier or creases more, I'll notice the first night." },
    "eco-intender": { profile: "Likes organic labels; still replaces bedding when the colours go out of style.", quote: "I'll pick the greener set, then redecorate in two years." },
    business: { profile: "Head of home buying and sourcing.", quote: "Can the mill hold colour and handle at this price across the whole range?" },
  },
  bags: {
    price: { profile: "Buys bags on promotion, compares with high-street alternatives.", quote: "It holds my stuff. Why pay more?" },
    convenience: { profile: "Wants it light, wipe-clean and with pockets that work.", quote: "If it's heavier or needs special care, it's out." },
    loyalist: { profile: "Has carried the same style for years and knows how the material and hardware feel.", quote: "Change the canvas or the zip and I'll feel it straight away." },
    "eco-intender": { profile: "Likes recycled materials; still buys a new bag when trends change.", quote: "I'd choose the recycled one, then buy another next season." },
    business: { profile: "Head of product and sourcing for accessories.", quote: "Will recycled fabric and new hardware pass our quality tests and stay on cost?" },
  },
  furniture: {
    price: { profile: "Compares the piece with flat-pack alternatives online.", quote: "Why is this chair dearer than the one next to it?" },
    convenience: { profile: "Wants easy assembly, easy cleaning and nothing to maintain.", quote: "If I have to oil it or re-tighten it, I won't." },
    loyalist: { profile: "Cares how the seat feels and how sturdy the frame is.", quote: "If it wobbles or the cushion is firmer, I'll notice every day." },
    "eco-intender": { profile: "Says they'll keep furniture for decades; often moves house and replaces it.", quote: "I'll buy it for life, then sell it when I move." },
    business: { profile: "Head of product, sourcing and logistics.", quote: "Can the supplier hold tolerances on this, and will damage in transit go up?" },
  },
  packaged: {
    price: { profile: "Compares price per unit on the shelf, often buys multipacks.", quote: "Ten cents more a bottle adds up." },
    convenience: { profile: "Grabs it on the go; wants it resealable and ready to drink.", quote: "If I have to refill or decant it, I'll buy something else." },
    loyalist: { profile: "Buys the same product every week and knows exactly how it tastes and looks.", quote: "Change the bottle or the taste and I'll notice right away." },
    "eco-intender": { profile: "Supports refills and recycled packaging; often forgets the refill at home.", quote: "I'd buy the refill, then grab a bottle when I'm out." },
    business: { profile: "Head of packaging and supply chain.", quote: "Will this pack run on our filling line and survive distribution?" },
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
