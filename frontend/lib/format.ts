const nf = new Intl.NumberFormat("fr-FR");

export const fmtInt = (v: number | null | undefined) => (v == null ? "—" : nf.format(Math.round(v)));

export const fmtPct = (v: number | null | undefined, digits = 1) =>
  v == null ? "—" : `${(v * 100).toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`;

export const fmtNum = (v: number | null | undefined, digits = 1) =>
  v == null ? "—" : v.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const fmtCompact = (v: number | null | undefined) =>
  v == null ? "—" : new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 }).format(v);

export const fmtDelta = (v: number | null | undefined, unit = "", digits = 1) => {
  if (v == null || Number.isNaN(v)) return null;
  const s = v.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${v > 0 ? "+" : ""}${s}${unit}`;
};
