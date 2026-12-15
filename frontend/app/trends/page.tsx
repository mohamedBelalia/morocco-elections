"use client";

import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { seqColor } from "@/components/charts";
import { useDashboard } from "@/components/Providers";
import { Card, PartyChip, Seg, State, TipBox } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtInt, fmtNum, fmtPct } from "@/lib/format";
import type { Trends } from "@/lib/types";

const OTHERS = "Autres";
type Metric = "vote_share" | "seats" | "seats_all" | "wins";
const METRICS: { value: Metric; label: string; title: string }[] = [
  { value: "vote_share", label: "% voix", title: "Part des voix, listes locales" },
  { value: "seats", label: "Sièges locaux", title: "Comparable sur les 4 scrutins (305 sièges)" },
  { value: "seats_all", label: "Sièges totaux", title: "Toute la Chambre (2011 : listes locales seulement)" },
  { value: "wins", label: "Circ. en tête", title: "Nombre de circonscriptions où le parti arrive 1er" },
];

export default function TrendsPage() {
  const { meta, partyColor, partyName } = useDashboard();
  const { data, error, loading } = useApi<Trends>("/api/trends");
  const [metric, setMetric] = useState<Metric>("vote_share");
  const [focus, setFocus] = useState<string | null>(null);
  const [pair, setPair] = useState<number | null>(null);

  const { rows, series } = useMemo(() => {
    if (!data || !meta) return { rows: [], series: [] as string[] };
    const colored = new Set(meta.parties.filter((p) => p.known).map((p) => p.code));
    const main = meta.parties.map((p) => p.code).filter((c) => colored.has(c)).slice(0, 8);
    const byYear = new Map<number, Record<string, number>>();
    for (const r of data.parties) {
      const row = byYear.get(r.year) ?? { year: r.year };
      const key = main.includes(r.party) ? r.party : OTHERS;
      row[key] = (row[key] ?? 0) + Number(r[metric] ?? 0);
      byYear.set(r.year, row);
    }
    return { rows: Array.from(byYear.values()).sort((a, b) => a.year - b.year), series: [...main, OTHERS] };
  }, [data, meta, metric]);

  const years = useMemo(() => [...new Set(data?.transitions.map((t) => t.year) ?? [])].sort(), [data]);
  const toYear = pair ?? years[years.length - 1];

  const matrix = useMemo(() => {
    if (!data || !toYear) return null;
    const t = data.transitions.filter((x) => x.year === toYear);
    const tot = (k: "from_party" | "to_party") => {
      const m = new Map<string, number>();
      t.forEach((x) => m.set(x[k], (m.get(x[k]) ?? 0) + x.n));
      return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p);
    };
    const cell = new Map(t.map((x) => [`${x.from_party}|${x.to_party}`, x.n]));
    const max = Math.max(1, ...t.map((x) => x.n));
    const kept = t.filter((x) => x.from_party === x.to_party).reduce((a, x) => a + x.n, 0);
    const all = t.reduce((a, x) => a + x.n, 0);
    return { from: tot("from_party"), to: tot("to_party"), cell, max, kept, all, top: t.filter((x) => x.from_party !== x.to_party).slice(0, 3) };
  }, [data, toYear]);

  if (!data) return <State loading={loading} error={error} />;
  const color = (k: string) => (k === OTHERS ? meta?.other_color ?? "#9c9c9c" : partyColor(k));
  const fmt = (v: number | null) => (metric === "vote_share" ? fmtPct(v) : fmtInt(v));
  const last = rows.length - 1;
  const prevYear = years.length ? data.summary.map((s) => s.year).filter((y) => y < toYear).pop() : null;
  const enpRows = data.summary.map((s) => ({ year: s.year, voix: s.enp_votes, sieges: s.enp_seats }));

  return (
    <>
      <Card
        title={METRICS.find((m) => m.value === metric)!.title}
        actions={<Seg value={metric} onChange={setMetric} options={METRICS} label="Indicateur" />}
      >
        <ResponsiveContainer width="100%" height={360}>
          <LineChart data={rows} margin={{ top: 10, right: 60, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="year" tickLine={false} axisLine={{ stroke: "var(--border)" }} padding={{ left: 24, right: 24 }} />
            <YAxis tickFormatter={(v) => (metric === "vote_share" ? fmtPct(v, 0) : String(v))} tickLine={false} axisLine={false} width={52} />
            <Tooltip
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <TipBox title={String(label)}
                          rows={[...payload].sort((a, b) => Number(b.value) - Number(a.value))
                            .map((p) => ({ color: color(String(p.dataKey)), label: String(p.dataKey), value: fmt(Number(p.value)) }))} />
                ) : null
              }
            />
            {series.map((k) => (
              <Line key={k} type="linear" dataKey={k} stroke={color(k)} strokeWidth={focus === k ? 3 : 2}
                    strokeOpacity={focus && focus !== k ? 0.15 : 1} dot={{ r: 4, strokeWidth: 0, fill: color(k) }}
                    activeDot={{ r: 6, stroke: "var(--surface-1)", strokeWidth: 2 }} isAnimationActive={false}>
                <LabelList dataKey={k} content={({ x, y, index, value }) =>
                  focus === k ? (
                    <text x={Number(x) + (index === last ? 8 : 0)} y={Number(y) - 8} textAnchor={index === last ? "start" : "middle"}
                          fontSize={11} fontWeight={600} fill="var(--text-primary)">{fmt(Number(value))}</text>
                  ) : null} />
              </Line>
            ))}
          </LineChart>
        </ResponsiveContainer>
        <div className="legend-row">
          {series.map((k) => (
            <span key={k} style={{ cursor: "pointer", opacity: focus && focus !== k ? 0.4 : 1 }}
                  onClick={() => setFocus(focus === k ? null : k)} title={partyName(k)}>
              <span className="swatch" style={{ background: color(k) }} />{k}
            </span>
          ))}
        </div>
      </Card>

      <div className="grid g-3" style={{ marginTop: 16 }}>
        <Card title="Participation">
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={data.summary} margin={{ top: 18, right: 24, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="year" tickLine={false} axisLine={{ stroke: "var(--border)" }} padding={{ left: 24, right: 24 }} />
              <YAxis tickFormatter={(v) => fmtPct(v, 0)} tickLine={false} axisLine={false} width={48} domain={[0, "auto"]} />
              <Tooltip content={({ active, payload, label }) => active && payload?.length ? (
                <TipBox title={String(label)} rows={[{ label: "Participation", value: fmtPct(Number(payload[0].value)) }]} />) : null} />
              <Line dataKey="turnout" stroke="var(--neutral-series)" strokeWidth={2} dot={{ r: 4, fill: "var(--neutral-series)", strokeWidth: 0 }} isAnimationActive={false}>
                <LabelList dataKey="turnout" position="top" formatter={(v: unknown) => fmtPct(Number(v), 0)} style={{ fontSize: 11, fill: "var(--text-secondary)" }} />
              </Line>
            </LineChart>
          </ResponsiveContainer>
        </Card>

        <Card title="Fragmentation">
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={enpRows} margin={{ top: 16, right: 24, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="year" tickLine={false} axisLine={{ stroke: "var(--border)" }} padding={{ left: 24, right: 24 }} />
              <YAxis tickLine={false} axisLine={false} width={36} domain={[0, "auto"]} />
              <Tooltip content={({ active, payload, label }) => active && payload?.length ? (
                <TipBox title={String(label)} rows={payload.map((p) => ({ label: p.dataKey === "voix" ? "En voix" : "En sièges", value: fmtNum(Number(p.value)) }))} />) : null} />
              <Line dataKey="voix" stroke="var(--text-primary)" strokeWidth={2} dot={{ r: 4, strokeWidth: 0, fill: "var(--text-primary)" }} isAnimationActive={false} />
              <Line dataKey="sieges" stroke="var(--text-primary)" strokeDasharray="5 4" strokeWidth={2} dot={{ r: 4, strokeWidth: 0, fill: "var(--text-secondary)" }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </Card>

        <Card title="Volatilité (Pedersen)">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={data.volatility.map((v) => ({ ...v, label: `${v.year_from}→${v.year_to}` }))} margin={{ top: 20, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--border)" }} />
              <YAxis tickLine={false} axisLine={false} width={36} />
              <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload }) => active && payload?.length ? (
                <TipBox title={String(payload[0].payload.label)} rows={[{ label: "Indice", value: fmtNum(Number(payload[0].value)) + " pts" }]} />) : null} />
              <Bar dataKey="pedersen" fill="var(--neutral-series)" radius={[4, 4, 0, 0]} maxBarSize={56} isAnimationActive={false}>
                <LabelList dataKey="pedersen" position="top" formatter={(v: unknown) => fmtNum(Number(v))} style={{ fontSize: 11, fill: "var(--text-secondary)" }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>

      {matrix && (
        <div style={{ marginTop: 16 }}>
          <Card title={`Qui a pris les circonscriptions à qui ? ${prevYear} → ${toYear}`}
                actions={<Seg value={toYear} onChange={setPair} label="Scrutin"
                              options={years.map((y) => ({ value: y, label: `→ ${y}` }))} />}>
              <div className="table-wrap matrix">
              <table>
                <thead>
                  <tr>
                    <th>{prevYear} ↓ / {toYear} →</th>
                    {matrix.to.map((p) => <th key={p} className="num"><PartyChip code={p} /></th>)}
                  </tr>
                </thead>
                <tbody>
                  {matrix.from.map((f) => (
                    <tr key={f}>
                      <td><PartyChip code={f} /></td>
                      {matrix.to.map((t) => {
                        const n = matrix.cell.get(`${f}|${t}`) ?? 0;
                        const c = seqColor(n / matrix.max);
                        return (
                          <td key={t} className="cell" title={`${f} → ${t} : ${n} circonscription(s)`}
                              style={n ? { background: c.bg, color: c.fg, outline: f === t ? "2px solid var(--text-primary)" : undefined, outlineOffset: -2 } : undefined}>
                            {n || ""}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
