"use client";

import { useDashboard } from "./Providers";

export function Card({ title, subtitle, children, actions, className = "" }: {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p className="muted small">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label, value, delta, hint, sub }: {
  label: string; value: string; delta?: string | null; hint?: string; sub?: string;
}) {
  const dir = delta?.startsWith("+") ? "up" : delta?.startsWith("-") || delta?.startsWith("−") ? "down" : "";
  return (
    <div className="kpi" title={hint}>
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">{value}</span>
      {delta && (
        <span className={`kpi-delta ${dir}`}>
          {dir === "up" ? "▲" : dir === "down" ? "▼" : ""} {delta}
        </span>
      )}
      {sub && <span className="kpi-sub">{sub}</span>}
    </div>
  );
}

export function PartyChip({ code }: { code: string }) {
  const { partyColor, partyName } = useDashboard();
  return (
    <span className="chip" title={partyName(code)}>
      <span className="swatch" style={{ background: partyColor(code) }} />
      {code}
    </span>
  );
}

export function YearSelect() {
  const { meta, year, setYear } = useDashboard();
  if (!meta || year === null) return null;
  return (
    <div className="seg" role="tablist" aria-label="Année">
      {meta.years.map((y) => (
        <button key={y} role="tab" aria-selected={y === year} className={y === year ? "on" : ""} onClick={() => setYear(y)}>
          {y}
        </button>
      ))}
    </div>
  );
}

export function State({ loading, error }: { loading?: boolean; error?: string | null }) {
  if (error) return <div className="state error">⚠ {error}</div>;
  if (loading) return <div className="state">Chargement…</div>;
  return null;
}

/** Shared tooltip shell for Recharts (text in text inks, colour only on the swatch). */
export function TipBox({ title, rows }: { title: string; rows: { color?: string; label: string; value: string }[] }) {
  return (
    <div className="tip">
      <div className="tip-title">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="tip-row">
          {r.color && <span className="swatch" style={{ background: r.color }} />}
          <span className="tip-label">{r.label}</span>
          <span className="tip-value">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Segmented control (single choice). */
export function Seg<T extends string | number>({ options, value, onChange, label }: {
  options: { value: T; label: string; title?: string }[];
  value: T;
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="seg" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} role="tab" aria-selected={o.value === value} title={o.title}
                className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Short explanation of an indicator, shown under a chart. */
export function Explain({ children }: { children: React.ReactNode }) {
  return <p className="explain">{children}</p>;
}

export function Badge({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "up" | "down" | "alert" }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
