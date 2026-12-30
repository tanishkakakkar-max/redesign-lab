export const fmt = (v: number, d: number) =>
  Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : v.toFixed(d);

export const signedPct = (v: number, d = 1) => `${v >= 0 ? "−" : "+"}${Math.abs(v).toFixed(d)}%`;

export const signed = (v: number, d = 2) => `${v > 0 ? "+" : ""}${v.toFixed(d)}`;

export const STAGE_COLORS: Record<string, string> = {
  mat: "var(--s1)", dye: "var(--s2)", make: "var(--s3)", trans: "var(--s4)",
  pack: "var(--s5)", use: "var(--s6)", eol: "var(--s7)",
  upper: "var(--s1)", sole: "var(--s2)", body: "var(--s1)", hardware: "var(--s2)",
  frame: "var(--s1)", upholstery: "var(--s2)", contents: "var(--s1)", container: "var(--s2)",
};

/** Compact number for values spanning many orders of magnitude (EF units). */
export const sci = (v: number) => {
  const a = Math.abs(v);
  if (a === 0) return "0";
  if (a >= 1000) return Math.round(v).toLocaleString();
  if (a >= 0.01) return v.toPrecision(3);
  return v.toExponential(2);
};
