"use client";

import { useMemo, useState } from "react";
import { fmtPct } from "@/lib/format";
import { useDashboard } from "./Providers";
import { TipBox } from "./ui";

/* ------------------------------------------------------------------ Hemicycle (seats) */
export function Hemicycle({ parties, label = "sièges", selected, onToggle, majority }: {
  parties: { party: string; seats: number | null }[];
  label?: string;
  /** parties highlighted (coalition); others are dimmed when the set is not empty */
  selected?: Set<string>;
  onToggle?: (party: string) => void;
  majority?: number;
}) {
  const { partyColor, partyName } = useDashboard();
  const [hover, setHover] = useState<string | null>(null);
  const dim = (p: string) => (hover ? hover !== p : selected && selected.size ? !selected.has(p) : false);
  const items = parties.filter((p) => (p.seats ?? 0) > 0).sort((a, b) => (b.seats ?? 0) - (a.seats ?? 0));
  const total = items.reduce((s, p) => s + (p.seats ?? 0), 0);

  const dots = useMemo(() => {
    if (!total) return [];
    const R = 1, r0 = 0.42;
    const rows = Math.max(3, Math.round(Math.sqrt(total / 1.6)));
    const radii = Array.from({ length: rows }, (_, i) => r0 + (i * (R - r0)) / (rows - 1));
    const sumR = radii.reduce((a, b) => a + b, 0);
    const counts = radii.map((r) => Math.round((total * r) / sumR));
    counts[rows - 1] += total - counts.reduce((a, b) => a + b, 0);
    const pts: { x: number; y: number; a: number; r: number }[] = [];
    radii.forEach((r, i) => {
      const n = counts[i];
      for (let j = 0; j < n; j++) {
        const a = n === 1 ? Math.PI / 2 : Math.PI - (j * Math.PI) / (n - 1);
        pts.push({ x: r * Math.cos(a), y: r * Math.sin(a), a, r });
      }
    });
    pts.sort((p, q) => q.a - p.a || p.r - q.r);
    const owners: string[] = [];
    items.forEach((p) => { for (let k = 0; k < (p.seats ?? 0); k++) owners.push(p.party); });
    const dotR = Math.min(((R - r0) / (rows - 1)) * 0.42, 0.045);
    return pts.map((p, i) => ({ ...p, party: owners[i], dotR }));
  }, [items, total]);

  if (!total) return <div className="state">Pas de sièges disponibles pour cette année.</div>;
  const hovered = items.find((p) => p.party === hover);

  return (
    <div style={{ position: "relative" }}>
      <svg viewBox="-1.08 -1.06 2.16 1.16" style={{ width: "100%", display: "block" }} role="img"
           aria-label={`Hémicycle : ${total} sièges`}>
        <g transform="scale(1,-1)">
          {majority && <line x1={0} y1={0.36} x2={0} y2={1.04} stroke="var(--text-secondary)" strokeWidth={0.006} strokeDasharray="0.02 0.015" />}
          {dots.map((d, i) => (
            <circle key={i} cx={d.x} cy={d.y} r={d.dotR} fill={partyColor(d.party)}
                    opacity={dim(d.party) ? 0.2 : 1} style={{ cursor: onToggle ? "pointer" : undefined }}
                    onClick={() => onToggle?.(d.party)}
                    onMouseEnter={() => setHover(d.party)} onMouseLeave={() => setHover(null)} />
          ))}
        </g>
        <text x="0" y="-0.1" textAnchor="middle" fontSize="0.15" fontWeight="700" fill="var(--text-primary)">{total}</text>
        <text x="0" y="-0.02" textAnchor="middle" fontSize="0.05" fill="var(--text-secondary)">{label}</text>      </svg>
      {hovered && (
        <div style={{ position: "absolute", top: 4, left: 4 }}>
          <TipBox title={partyName(hovered.party)} rows={[
            { color: partyColor(hovered.party), label: "Sièges", value: `${hovered.seats} (${fmtPct((hovered.seats ?? 0) / total)})` },
          ]} />
        </div>
      )}
      <div className="hemi-legend">
        {items.map((p) => (
          <span key={p.party} onMouseEnter={() => setHover(p.party)} onMouseLeave={() => setHover(null)}
                onClick={() => onToggle?.(p.party)}
                style={{ cursor: onToggle ? "pointer" : undefined, opacity: dim(p.party) ? 0.45 : 1 }}>
            <span className="swatch" style={{ background: partyColor(p.party) }} />
            {p.party} <b>{p.seats}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Dumbbell: votes vs seats */
export function VotesVsSeats({ parties }: { parties: { party: string; vote_share: number | null; seat_share: number | null }[] }) {
  const { partyColor, partyName } = useDashboard();
  const [hover, setHover] = useState<number | null>(null);
  const rows = parties.filter((p) => (p.vote_share ?? 0) > 0.005);
  const raw = Math.max(0.05, ...rows.map((r) => Math.max(r.vote_share ?? 0, r.seat_share ?? 0)));
  const step = raw > 0.4 ? 0.1 : raw > 0.2 ? 0.05 : 0.025;
  const max = Math.ceil(raw / step) * step;
  const W = 560, rowH = 28, left = 120, right = 20, top = 22;
  const H = top + rows.length * rowH + 10;
  const x = (v: number) => left + (v / max) * (W - left - right);
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);

  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", display: "block" }} role="img"
           aria-label="Part des voix comparée à la part des sièges">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={top - 6} y2={H - 6} stroke="var(--grid)" />
            <text x={x(t)} y={12} textAnchor="middle" fontSize="11" fill="var(--text-secondary)">{fmtPct(t, step < 0.05 ? 1 : 0)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const y = top + i * rowH + rowH / 2;
          const v = r.vote_share ?? 0, s = r.seat_share ?? 0;
          const c = partyColor(r.party);
          return (
            <g key={r.party} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={0} y={y - rowH / 2} width={W} height={rowH} fill={hover === i ? "var(--surface-2)" : "transparent"} />
              <text x={left - 10} y={y + 4} textAnchor="end" fontSize="12" fontWeight="600" fill="var(--text-primary)">{r.party.length > 16 ? r.party.slice(0, 15) + "…" : r.party}</text>
              <line x1={x(Math.min(v, s))} x2={x(Math.max(v, s))} y1={y} y2={y} stroke={c} strokeWidth={2} />
              <circle cx={x(v)} cy={y} r={5} fill="var(--surface-1)" stroke={c} strokeWidth={2} />
              {r.seat_share != null && <circle cx={x(s)} cy={y} r={5} fill={c} stroke="var(--surface-1)" strokeWidth={2} />}
            </g>
          );
        })}
      </svg>
      <div className="legend-row">
        <span><svg width="12" height="12"><circle cx="6" cy="6" r="4" fill="none" stroke="var(--text-secondary)" strokeWidth="2" /></svg>Part des voix</span>
        <span><svg width="12" height="12"><circle cx="6" cy="6" r="5" fill="var(--text-secondary)" /></svg>Part des sièges</span>
      </div>
      {hover !== null && rows[hover] && (
        <div style={{ position: "absolute", right: 8, top: top + hover * rowH }}>
          <TipBox title={partyName(rows[hover].party)} rows={[
            { label: "Part des voix", value: fmtPct(rows[hover].vote_share) },
            { label: "Part des sièges", value: fmtPct(rows[hover].seat_share) },
            { label: "Écart", value: rows[hover].seat_share == null ? "—" :
              `${(((rows[hover].seat_share ?? 0) - (rows[hover].vote_share ?? 0)) * 100).toFixed(1)} pts` },
          ]} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Horizontal bars (HTML, responsive) */
export function HBars({ rows, format = fmtPct, colorOf, labelWidth = 170 }: {
  rows: { key: string; label: string; value: number | null; extra?: string; display?: string }[];
  format?: (v: number | null) => string;
  colorOf?: (key: string) => string;
  labelWidth?: number;
}) {
  const max = Math.max(1e-9, ...rows.map((r) => r.value ?? 0));
  return (
    <div className="hbars" role="list">
      {rows.map((r) => (
        <div key={r.key} className="hbar" role="listitem" style={{ gridTemplateColumns: `${labelWidth}px 1fr` }}
             title={`${r.label} : ${r.display ?? format(r.value)}${r.extra ? ` — ${r.extra}` : ""}`}>
          <span className="hbar-label">{r.label}</span>
          <span className="hbar-track">
            <span className="hbar-fill" style={{ width: `${((r.value ?? 0) / max) * 82}%`,
                                                 background: colorOf ? colorOf(r.key) : "var(--neutral-series)" }} />
            <span className="hbar-value">{r.display ?? format(r.value)}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Sequential cell colour */
const SEQ = ["#cce3fd", "#b6d5f8", "#9dc8f7", "#84b9f3", "#6aabf1", "#519ced", "#338ced", "#257de0", "#2370cd", "#1b64be", "#1757ac", "#0f4a96", "#0e3d7e"];
export function seqColor(t: number) {
  const i = Math.max(0, Math.min(SEQ.length - 1, Math.round(t * (SEQ.length - 1))));
  return { bg: SEQ[i], fg: i >= 6 ? "#ffffff" : "#191919" };
}
export function SeqLegend({ max }: { max: number }) {
  return (
    <div className="legend-row">
      <span>0 %</span>
      <span style={{ display: "inline-flex" }}>
        {SEQ.map((c) => <span key={c} style={{ width: 14, height: 10, background: c }} />)}
      </span>
      <span>{fmtPct(max, 0)}</span>
    </div>
  );
}

