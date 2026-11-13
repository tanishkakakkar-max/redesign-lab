import type { PerceptionDim } from "../lib/types";

// Critique panel personas. Edit freely: the critique loop sends the personas for the selected
// segment (plus every business persona) to the critic.
//   kind "customer": raises objections that adjust perceived-sacrifice scores.
//   kind "business": can also VETO a lever for cost, capacity or supply-chain reasons.
// These are illustrative archetypes, not research-derived segments.

export interface Persona {
  id: string;
  name: string;
  kind: "customer" | "business";
  /** Segment id this persona belongs to (customers only). */
  segmentId?: string;
  /** What they care about most, highest first. */
  priorities: PerceptionDim[];
  /** How they talk, so the critic stays in character. */
  quote: string;
}

export const PERSONAS: Persona[] = [
  // Eco-motivated
  { id: "eco-researcher", name: "Label reader", kind: "customer", segmentId: "eco", priorities: ["eco", "longevity", "quality"],
    quote: "If you say it's better, show me the number. Vague green claims make me trust you less." },
  { id: "eco-minimalist", name: "Capsule wardrobe minimalist", kind: "customer", segmentId: "eco", priorities: ["longevity", "quality", "feel"],
    quote: "I buy fewer things. Each one has to last years and still look good." },
  // Mainstream
  { id: "main-basics", name: "Basics loyalist", kind: "customer", segmentId: "main", priorities: ["quality", "feel", "price"],
    quote: "I rebuy the same tee every year. If it feels different, I notice." },
  { id: "main-parent", name: "Busy parent", kind: "customer", segmentId: "main", priorities: ["convenience", "price", "longevity"],
    quote: "Everything goes in one wash, hot, and into the dryer. I don't read care labels." },
  { id: "main-style", name: "Trend follower", kind: "customer", segmentId: "main", priorities: ["look", "price", "feel"],
    quote: "Colour and fit first. I'll pay a bit more if it looks right." },
  // Price-sensitive
  { id: "cheap-student", name: "Student on a budget", kind: "customer", segmentId: "cheap", priorities: ["price", "convenience", "look"],
    quote: "Lasting longer doesn't help me if I can't afford it at the shelf." },
  { id: "cheap-bulk", name: "Multipack buyer", kind: "customer", segmentId: "cheap", priorities: ["price", "quality", "convenience"],
    quote: "I compare price per item. A few cents matters across a five-pack." },
  // Business
  { id: "biz-sourcing", name: "Head of sourcing", kind: "business", priorities: ["price"],
    quote: "Can our mills actually supply this at volume, at this margin, by next season?" },
];

export function personasFor(segmentId: string): Persona[] {
  return PERSONAS.filter((p) => p.kind === "business" || p.segmentId === segmentId);
}
