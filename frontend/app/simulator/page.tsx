"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useDashboard } from "@/components/Providers";
import { Card, Kpi, PartyChip, Seg, State, TipBox } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtDelta, fmtInt, fmtNum, fmtPct } from "@/lib/format";
import type { Simulation } from "@/lib/types";

const QUOTAS = [
  { value: "valid", label: "Quotient : exprimés", title: "Règle de 2011 et 2016 : quotient = voix des listes au-dessus du seuil / sièges" },
  { value: "registered", label: "Quotient : inscrits", title: "Réforme de 2021 : quotient = inscrits / sièges" },
];

export default function SimulatorPage() {
  return (
    <Suspense fallback={<State loading />}>
      <Simulator />
    </Suspense>
  );
}

const nz = (v: number, digits = 1) => (Math.abs(v) < 0.05 ? null : fmtDelta(v, "", digits));

function Simulator() {
  const params = useSearchParams();
  const { year, meta, partyColor } = useDashboard();
  const [quota, setQuota] = useState<string>(params.get("quota") ?? "valid");
  const [threshold, setThreshold] = useState<number>(Number(params.get("threshold") ?? 0.03));
  const { data, error, loading } = useApi<Simulation>(year ? `/api/simulate?year=${year}&quota=${quota}&threshold=${threshold}` : null);
  const legal = data?.legal_rule;

  // when the year changes without explicit URL params, start from that year's legal rule
  const [init, setInit] = useState(!!params.get("quota"));
  useEffect(() => {
    if (init || !legal?.quota) return;
    setQuota(legal.quota);
    setThreshold(legal.threshold);
    setInit(true);
  }, [legal, init]);

  const thresholds = meta?.simulator.thresholds ?? [0, 0.03, 0.06];
  const isLegal = legal && legal.quota === quota && legal.threshold === threshold;
  const resetLegal = () => { if (legal?.quota) { setQuota(legal.quota); setThreshold(legal.threshold); } };

  return (
    <>
      <Card title={`Et si le mode de scrutin avait été différent ? — ${year ?? ""}`}>
        <div className="row-actions">
          <Seg value={quota} onChange={setQuota} options={QUOTAS} label="Quotient" />
          <Seg value={threshold} onChange={setThreshold} label="Seuil"
               options={thresholds.map((t) => ({ value: t, label: t ? `Seuil ${t * 100} %` : "Sans seuil" }))} />
          <button className={`btn ${isLegal ? "" : "primary"}`} onClick={resetLegal} disabled={!!isLegal}>
            {isLegal ? "✓ Règle légale de ce scrutin" : "Revenir à la règle légale"}
          </button>
        </div>
      </Card>

      {!data ? <State loading={loading || !year} error={error} /> : (
        <>
          <div className="kpis" style={{ marginTop: 16 }}>
            <Kpi label="Circonscriptions modifiées" value={`${data.constituencies_changed} / ${data.n_constituencies}`}
                 sub="répartition différente de la règle légale" />
            <Kpi label="Partis représentés" value={fmtInt(data.indices.parties_with_seats_sim)}
                 delta={nz(data.indices.parties_with_seats_sim - data.indices.parties_with_seats, 0)}
                 sub={`${data.indices.parties_with_seats} avec la règle légale`} />
            <Kpi label="NEP en sièges" value={fmtNum(data.indices.enp_seats_sim)}
                 delta={nz(data.indices.enp_seats_sim - data.indices.enp_seats)} sub={`${fmtNum(data.indices.enp_seats)} légal`} />
            <Kpi label="Indice de Gallagher" value={fmtNum(data.indices.gallagher_sim)}
                 delta={nz(data.indices.gallagher_sim - data.indices.gallagher)} sub={`${fmtNum(data.indices.gallagher)} légal · plus bas = plus proportionnel`} />
          </div>

          <div className="grid g-2">
            <Card title="Sièges locaux : règle légale vs simulation">
              <ResponsiveContainer width="100%" height={320}>
                <BarChart data={data.parties} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="var(--grid)" vertical={false} />
                  <XAxis dataKey="party" tickLine={false} axisLine={{ stroke: "var(--border)" }} interval={0} fontSize={11} />
                  <YAxis tickLine={false} axisLine={false} width={36} />
                  <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload }) => active && payload?.length ? (
                    <TipBox title={String(payload[0].payload.party)} rows={[
                      { label: "Règle légale", value: fmtInt(payload[0].payload.seats) },
                      { color: partyColor(String(payload[0].payload.party)), label: "Simulation", value: fmtInt(payload[0].payload.seats_sim) },
                      { label: "Part des voix", value: fmtPct(payload[0].payload.vote_share) },
                    ]} />) : null} />
                  <Bar dataKey="seats" fill="var(--neutral-series)" fillOpacity={0.3} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="seats_sim" radius={[3, 3, 0, 0]} isAnimationActive={false}
                       shape={(props: unknown) => {
                         const p = props as { x: number; y: number; width: number; height: number; payload: { party: string } };
                         return <rect x={p.x} y={p.y} width={p.width} height={p.height} rx={3} fill={partyColor(p.payload.party)} />;
                       }} />
                </BarChart>
              </ResponsiveContainer>
              <div className="legend-row">
                <span><span className="swatch" style={{ background: "var(--neutral-series)", opacity: 0.3 }} />Règle légale</span>
                <span><span className="swatch" style={{ background: "var(--neutral-series)" }} />Simulation</span>
              </div>
            </Card>
            <Card title="Gagnants et perdants de la règle simulée">
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Parti</th><th className="num">% voix</th><th className="num">Légal</th><th className="num">Simulé</th><th className="num">Écart</th><th className="num">% sièges simulé</th></tr></thead>
                  <tbody>
                    {data.parties.map((p) => (
                      <tr key={p.party}>
                        <td><PartyChip code={p.party} /></td>
                        <td className="num">{fmtPct(p.vote_share)}</td>
                        <td className="num">{fmtInt(p.seats)}</td>
                        <td className="num"><b>{fmtInt(p.seats_sim)}</b></td>
                        <td className="num" style={{ color: p.delta > 0 ? "var(--good)" : p.delta < 0 ? "var(--critical)" : undefined, fontWeight: 600 }}>
                          {p.delta ? fmtDelta(p.delta, "", 0) : "="}
                        </td>
                        <td className="num">{fmtPct(p.seat_share_sim)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
