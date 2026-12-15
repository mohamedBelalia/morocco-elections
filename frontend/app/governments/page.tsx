"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useDashboard } from "@/components/Providers";
import { Card, Kpi, PartyChip, State, TipBox } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtInt, fmtPct } from "@/lib/format";
import type { Government, GovernmentParty } from "@/lib/types";

type Payload = { governments: Government[]; parties: GovernmentParty[] };
const ts = (d: string) => new Date(d).getTime();

export default function GovernmentsPage() {
  return (
    <Suspense fallback={<State loading />}>
      <Governments />
    </Suspense>
  );
}

function Governments() {
  const params = useSearchParams();
  const { meta, partyColor } = useDashboard();
  const { data, error, loading } = useApi<Payload>("/api/governments");
  const [sel, setSel] = useState<number | null>(params.get("gov") ? Number(params.get("gov")) : null);

  const scale = useMemo(() => {
    if (!data?.governments.length) return null;
    const now = meta ? ts(meta.generated_at) : Date.now();
    const min = ts(data.governments[0].start);
    const max = Math.max(now, ...data.governments.map((g) => (g.end ? ts(g.end) : now)));
    const years: number[] = [];
    for (let y = new Date(min).getFullYear() + 1; y <= new Date(max).getFullYear(); y++) years.push(y);
    return { now, x: (t: number) => ((t - min) / (max - min)) * 100, years };
  }, [data, meta]);

  if (!data || !scale) return <State loading={loading} error={error} />;
  const govs = data.governments;
  const current = govs.find((g) => g.gov_id === sel) ?? govs[govs.length - 1];
  const comp = data.parties.filter((p) => p.gov_id === current.gov_id);
  const coalition = comp.filter((p) => p.party !== "SAP");
  const coalSeats = coalition.reduce((a, p) => a + (p.seats_all ?? 0), 0);

  return (
    <>
      <Card title="Gouvernements successifs 2012 → aujourd'hui">
        <div className="timeline">
          {govs.map((g) => {
            const left = scale.x(ts(g.start));
            const right = scale.x(g.end ? ts(g.end) : scale.now);
            const parts = data.parties.filter((p) => p.gov_id === g.gov_id);
            return (
              <div key={g.gov_id} className={`tl-row ${g.gov_id === current.gov_id ? "on" : ""}`} onClick={() => setSel(g.gov_id)}>
                <span className="tl-name">{g.name}</span>
                <span className="tl-track">
                  <span className="tl-bar" style={{ left: `${left}%`, width: `${Math.max(0.6, right - left)}%` }}
                        title={`${g.name} : ${g.start} → ${g.end ?? "en cours"}`}>
                    {parts.map((p) => (
                      <span key={p.party} style={{ width: `${p.minister_share * 100}%`, background: p.party === "SAP" ? "var(--neutral-series)" : partyColor(p.party) }} />
                    ))}
                  </span>
                </span>
              </div>
            );
          })}
          <div className="tl-axis">
            <span />
            <span className="ticks">
              {scale.years.map((y) => <span key={y} style={{ left: `${scale.x(new Date(`${y}-01-01`).getTime())}%` }}>{y}</span>)}
            </span>
          </div>
        </div>
      </Card>

      <div className="kpis" style={{ marginTop: 16 }}>
        <Kpi label="Gouvernement" value={current.name} sub={`${current.start} → ${current.end ?? "en cours"}`} />
        <Kpi label="Issu des élections de" value={String(current.election_year ?? "—")}
             sub={current.head_party_rank === 1 ? `${current.head_party}, 1er parti, dirige` : `${current.head_party} dirige`} />
        <Kpi label="Sièges de la coalition" value={fmtInt(coalSeats)} hint="Sièges estimés des partis représentés au gouvernement"
             sub={`${fmtPct(current.coalition_seat_share)} de la Chambre · ${coalition.length} partis`} />
        <Kpi label="Ministres" value={fmtInt(current.n_ministers)}
             sub={`${fmtInt(current.n_women)} femmes (${fmtPct(current.women_share, 0)}) · ${fmtInt(current.technocrats)} sans parti`} />
      </div>

      <div className="grid g-2">
        <Card title={`Poids électoral vs poids gouvernemental — ${current.name}`}>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Parti</th><th className="num">Sièges</th><th className="num">Ministres</th><th style={{ width: "40%" }}>sièges (haut) / ministres (bas)</th></tr></thead>
              <tbody>
                {comp.map((p) => {
                  const seatShare = p.party === "SAP" || !coalSeats ? null : (p.seats_all ?? 0) / coalSeats;
                  return (
                    <tr key={p.party}>
                      <td>{p.party === "SAP" ? <span className="muted">Sans appartenance</span> :
                        <Link href={`/parties?party=${p.party}`}><PartyChip code={p.party} /></Link>}</td>
                      <td className="num">{p.party === "SAP" ? "—" : fmtInt(p.seats_all)}</td>
                      <td className="num">{p.ministers}</td>
                      <td>
                        <div style={{ display: "grid", gap: 3 }}>
                          <div className="split"><span style={{ width: `${(seatShare ?? 0) * 100}%`, background: partyColor(p.party), opacity: 0.45 }} /></div>
                          <div className="split"><span style={{ width: `${p.minister_share * 100}%`, background: p.party === "SAP" ? "var(--neutral-series)" : partyColor(p.party) }} /></div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Féminisation et taille des gouvernements">
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={govs} margin={{ top: 20, right: 24, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: "var(--border)" }} fontSize={10} interval={0} angle={-25} textAnchor="end" height={50} />
              <YAxis yAxisId="w" tickFormatter={(v) => fmtPct(v, 0)} tickLine={false} axisLine={false} width={44} domain={[0, "auto"]} />
              <YAxis yAxisId="n" orientation="right" tickLine={false} axisLine={false} width={30} domain={[0, "auto"]} />
              <Tooltip content={({ active, payload, label }) => active && payload?.length ? (
                <TipBox title={String(label)} rows={[
                  { label: "Femmes", value: `${payload[0].payload.n_women} (${fmtPct(payload[0].payload.women_share, 0)})` },
                  { label: "Ministres", value: fmtInt(payload[0].payload.n_ministers) },
                ]} />) : null} />
              <Line yAxisId="w" dataKey="women_share" stroke="var(--accent)" strokeWidth={2} dot={{ r: 4, strokeWidth: 0, fill: "var(--accent)" }} isAnimationActive={false}>
                <LabelList dataKey="women_share" position="top" formatter={(v: unknown) => fmtPct(Number(v), 0)} style={{ fontSize: 10, fill: "var(--text-secondary)" }} />
              </Line>
              <Line yAxisId="n" dataKey="n_ministers" stroke="var(--neutral-series)" strokeDasharray="5 4" strokeWidth={2} dot={{ r: 3, strokeWidth: 0, fill: "var(--neutral-series)" }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
          <div className="legend-row">
            <span><span className="swatch" style={{ background: "var(--accent)" }} />Part de femmes (axe gauche)</span>
            <span><span className="swatch" style={{ background: "var(--neutral-series)" }} />Nombre de ministres (axe droit)</span>
          </div>
        </Card>
      </div>
    </>
  );
}
