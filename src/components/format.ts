export const fmt = (v: number, d: number) =>
  Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : v.toFixed(d);

export const signedPct = (v: number, d = 1) => `${v >= 0 ? "−" : "+"}${Math.abs(v).toFixed(d)}%`;

export const signed = (v: number, d = 2) => `${v > 0 ? "+" : ""}${v.toFixed(d)}`;

export const STAGE_COLORS: Record<string, string> = {
  mat: "var(--s1)", dye: "var(--s2)", make: "var(--s3)", trans: "var(--s4)",
  pack: "var(--s5)", use: "var(--s6)", eol: "var(--s7)",
};
