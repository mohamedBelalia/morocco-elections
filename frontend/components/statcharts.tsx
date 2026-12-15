"use client";

import { useState } from "react";
import { TipBox } from "./ui";

type Fmt = (v: number) => string;

function niceTicks(lo: number, hi: number, n = 5) {
  const span = hi - lo || 1;
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) ?? raw;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(+t.toFixed(10));
  return out;
}

/* ------------------------------------------------------------------ Histogram */
export function Histogram({ bins, format, marks = [], color = "var(--accent)", unit = "circonscriptions" }: {
  bins: { from: number; to: number; count: number }[];
  format: Fmt;
  marks?: { value: number; label: string; color?: string; dash?: boolean }[];
  color?: string;
  unit?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (!bins.length) return null;
  const W = 560, H = 240, L = 36, R = 12, T = 34, B = 28;
  const lo = bins[0].from, hi = bins[bins.length - 1].to;
  const maxC = Math.max(...bins.map((b) => b.count), 1);
  const x = (v: number) => L + ((v - lo) / (hi - lo || 1)) * (W - L - R);
  const y = (c: number) => T + (1 - c / maxC) * (H - T - B);
  const yt = niceTicks(0, maxC, 4).filter((t) => Number.isInteger(t));
  const h = hover != null ? bins[hover] : null;

  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", display: "block" }} role="img" aria-label="Histogramme">
        {yt.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
            <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="var(--text-secondary)">{t}</text>
          </g>
        ))}
        {bins.map((b, i) => (
          <rect key={i} x={x(b.from) + 1} width={Math.max(0, x(b.to) - x(b.from) - 2)} y={y(b.count)} height={y(0) - y(b.count)}
                fill={color} opacity={hover == null || hover === i ? 0.85 : 0.4} rx={2}
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
        ))}
        {niceTicks(lo, hi, 6).map((t) => (
          <text key={t} x={x(t)} y={H - 10} textAnchor="middle" fontSize="10" fill="var(--text-secondary)">{format(t)}</text>
        ))}
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="var(--text-secondary)" strokeWidth={0.8} />
        {marks.map((m, i) => (
          <g key={m.label}>
            <line x1={x(m.value)} x2={x(m.value)} y1={T - 30 + i * 12} y2={y(0)} stroke={m.color ?? "var(--text-primary)"}
                  strokeWidth={1.5} strokeDasharray={m.dash ? "4 3" : undefined} />
            <text x={x(m.value) + (x(m.value) > W - 130 ? -4 : 4)} y={T - 22 + i * 12} textAnchor={x(m.value) > W - 130 ? "end" : "start"}
                  fontSize="10" fontWeight="600" fill={m.color ?? "var(--text-primary)"}>{m.label} {format(m.value)}</text>
          </g>
        ))}
      </svg>
      {h && (
        <div style={{ position: "absolute", top: 24, right: 8 }}>
          <TipBox title={`${format(h.from)} – ${format(h.to)}`} rows={[{ label: unit, value: String(h.count) }]} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Box plots (horizontal) */
export type BoxRow = { key: string; label: string; color?: string; n: number; min: number; q1: number; median: number;
  q3: number; max: number; mean: number; outliers: number[] };

export function BoxPlots({ rows, format, labelWidth = 120 }: { rows: BoxRow[]; format: Fmt; labelWidth?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!rows.length) return null;
  const W = 560, rowH = 26, T = 8, B = 24, R = 14, L = labelWidth;
  const H = T + rows.length * rowH + B;
  const lo = Math.min(...rows.map((r) => Math.min(r.min, ...r.outliers)));
  const hi = Math.max(...rows.map((r) => Math.max(r.max, ...r.outliers)));
  const ticks = niceTicks(Math.max(0, lo), hi, 6);
  const dLo = Math.min(lo, ticks[0] ?? lo), dHi = Math.max(hi, ticks[ticks.length - 1] ?? hi);
  const x = (v: number) => L + ((v - dLo) / (dHi - dLo || 1)) * (W - L - R);
  const h = hover != null ? rows[hover] : null;

  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", display: "block" }} role="img" aria-label="Boîtes à moustaches">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={T} y2={H - B} stroke="var(--grid)" />
            <text x={x(t)} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--text-secondary)">{format(t)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cy = T + i * rowH + rowH / 2, c = r.color ?? "var(--accent)";
          return (
            <g key={r.key} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={0} y={cy - rowH / 2} width={W} height={rowH} fill={hover === i ? "var(--surface-2)" : "transparent"} />
              <text x={L - 8} y={cy + 4} textAnchor="end" fontSize="11" fontWeight="600" fill="var(--text-primary)">
                {r.label.length > 18 ? r.label.slice(0, 17) + "…" : r.label}
              </text>
              <line x1={x(r.min)} x2={x(r.max)} y1={cy} y2={cy} stroke={c} strokeWidth={1.2} />
              <line x1={x(r.min)} x2={x(r.min)} y1={cy - 5} y2={cy + 5} stroke={c} strokeWidth={1.2} />
              <line x1={x(r.max)} x2={x(r.max)} y1={cy - 5} y2={cy + 5} stroke={c} strokeWidth={1.2} />
              <rect x={x(r.q1)} y={cy - 8} width={Math.max(1, x(r.q3) - x(r.q1))} height={16} fill={c} fillOpacity={0.25} stroke={c} rx={2} />
              <line x1={x(r.median)} x2={x(r.median)} y1={cy - 8} y2={cy + 8} stroke={c} strokeWidth={2.5} />
              <path d={`M${x(r.mean)},${cy - 4} l4,4 l-4,4 l-4,-4 z`} fill="var(--surface-1)" stroke="var(--text-primary)" strokeWidth={1} />
              {r.outliers.map((o, k) => <circle key={k} cx={x(o)} cy={cy} r={2.5} fill="none" stroke={c} />)}
            </g>
          );
        })}
      </svg>
      <div className="legend-row">
        <span>Boîte = Q1 – Q3 · trait = médiane</span>
        <span><svg width="10" height="10"><path d="M5,1 l4,4 l-4,4 l-4,-4 z" fill="none" stroke="var(--text-primary)" /></svg>moyenne</span>
        <span><svg width="10" height="10"><circle cx="5" cy="5" r="3" fill="none" stroke="var(--text-secondary)" /></svg>valeur atypique (&gt; 1,5 × IQR)</span>
      </div>
      {h && (
        <div style={{ position: "absolute", right: 8, top: T + hover! * rowH + rowH }}>
          <TipBox title={`${h.label} (n = ${h.n})`} rows={[
            { label: "Min – Max", value: `${format(h.min)} – ${format(h.max)}` },
            { label: "Q1 / Médiane / Q3", value: `${format(h.q1)} / ${format(h.median)} / ${format(h.q3)}` },
            { label: "Moyenne", value: format(h.mean) },
            { label: "Atypiques", value: String(h.outliers.length) },
          ]} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Paired horizontal bars (previous vs current) */
export function PairedBars({ rows, labels, format, colorOf }: {
  rows: { key: string; a: number | null; b: number | null }[];
  labels: [string, string];
  format: Fmt;
  colorOf: (k: string) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 560, rowH = 30, L = 70, R = 50, T = 6, B = 6;
  const H = T + rows.length * rowH + B;
  const max = Math.max(1e-9, ...rows.flatMap((r) => [r.a ?? 0, r.b ?? 0]));
  const w = (v: number | null) => ((v ?? 0) / max) * (W - L - R);
  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", display: "block" }} role="img" aria-label={`${labels[0]} et ${labels[1]}`}>
        {rows.map((r, i) => {
          const y = T + i * rowH;
          return (
            <g key={r.key} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={0} y={y} width={W} height={rowH} fill={hover === i ? "var(--surface-2)" : "transparent"} />
              <text x={L - 8} y={y + rowH / 2 + 4} textAnchor="end" fontSize="11" fontWeight="600" fill="var(--text-primary)">{r.key}</text>
              <rect x={L} y={y + 5} width={w(r.a)} height={9} rx={2} fill="var(--neutral-series)" fillOpacity={0.45} />
              <rect x={L} y={y + 15} width={w(r.b)} height={10} rx={2} fill={colorOf(r.key)} />
              <text x={L + w(r.b) + 6} y={y + 24} fontSize="10" fill="var(--text-primary)">{r.b != null ? format(r.b) : ""}</text>
            </g>
          );
        })}
      </svg>
      <div className="legend-row">
        <span><span className="swatch" style={{ background: "var(--neutral-series)", opacity: 0.45 }} />{labels[0]}</span>
        <span><span className="swatch" style={{ background: "var(--text-secondary)" }} />{labels[1]}</span>
      </div>
      {hover != null && rows[hover] && (
        <div style={{ position: "absolute", right: 8, top: T + hover * rowH + rowH }}>
          <TipBox title={rows[hover].key} rows={[
            { label: labels[0], value: rows[hover].a != null ? format(rows[hover].a!) : "—" },
            { label: labels[1], value: rows[hover].b != null ? format(rows[hover].b!) : "—" },
            { label: "Écart", value: rows[hover].a != null && rows[hover].b != null
              ? `${((rows[hover].b! - rows[hover].a!) * 100).toFixed(1)} pts` : "—" },
          ]} />
        </div>
      )}
    </div>
  );
}
