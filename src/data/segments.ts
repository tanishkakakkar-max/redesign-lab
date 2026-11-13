import type { PvSettings, Segment } from "../lib/types.js";

// Weights say how much each perception dimension matters to a segment.
// Placeholders: calibrate from survey/conjoint data or the JND research corpus.
export const SEGMENTS: Segment[] = [
  { id: "eco", name: "Eco-motivated",
    weights: { price: 0.6, quality: 0.8, look: 0.7, convenience: 0.5, eco: 1.5, longevity: 1.0, feel: 0.6 } },
  { id: "main", name: "Mainstream",
    weights: { price: 1.0, quality: 1.0, look: 1.0, convenience: 0.8, eco: 0.6, longevity: 0.8, feel: 0.6 } },
  { id: "cheap", name: "Price-sensitive",
    weights: { price: 1.6, quality: 0.9, look: 0.9, convenience: 1.0, eco: 0.3, longevity: 0.6, feel: 0.4 } },
];

export const DEFAULT_SETTINGS: PvSettings = { priceJnd: 10, claimThreshold: 15, impactMetric: "ef-single" };
