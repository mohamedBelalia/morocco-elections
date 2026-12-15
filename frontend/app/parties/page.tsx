"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, LabelList, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { HBars } from "@/components/charts";
import { useDashboard } from "@/components/Providers";
import { Badge, Card, Kpi, PartyChip, State, TipBox } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtDelta, fmtInt, fmtPct } from "@/lib/format";
import type { PartyProfile, PlaceRow } from "@/lib/types";

export default function PartiesPage() {
  return (
    <Suspense fallback={<State loading />}>
      <Parties />
    </Suspense>
  );
}

function Parties() {
  const params = useSearchParams();
  const { meta, year, partyColor } = useDashboard();
  const [code, setCode] = useState<string>(params.get("party") ?? "");
  useEffect(() => {
    if (!code && meta?.parties.length) setCode(meta.parties[0].code);
  }, [meta, code]);

  const { data, error, loading } = useApi<PartyProfile>(code && year ? `/api/parties/${encodeURIComponent(code)}?year=${year}` : null);
  const party = meta?.parties.find((p) => p.code === code);
  const color = partyColor(code);
  const now = data?.history.find((h) => h.year === year);

  return (
    <>
      <div className="filters">
        <select value={code} onChange={(e) => setCode(e.target.value)} aria-label="Parti">
          {meta?.parties.map((p) => <option key={p.code} value={p.code}>{p.code} — {p.name_fr}</option>)}
        </select>
        {party?.name_ar && <span className="muted" dir="rtl" lang="ar">{party.name_ar}</span>}
        {party && <span className="muted small">Présent en {party.years.replaceAll(",", ", ")}</span>}
      </div>

      {!data ? <State loading={loading || !code} error={error} /> : (
        <>
          <div className="kpis">
            <Kpi label={`Voix ${year}`} value={fmtInt(now?.votes)} sub="listes locales" />
            <Kpi label="Part des voix" value={fmtPct(now?.vote_share)} delta={fmtDelta(now?.delta_share_pp, " pts")} />
            <Kpi label="Sièges (estimés)" value={fmtInt(now?.seats_all)}
                 delta={now?.delta_seats_all != null ? fmtDelta(now.delta_seats_all, "", 0)
                        : now?.delta_seats != null ? fmtDelta(now.delta_seats, " locaux", 0) : null}
                 sub={`${fmtInt(now?.seats)} locaux · ${fmtPct(now?.seat_share_all)} de la Chambre`} />
            <Kpi label="Circonscriptions en tête" value={`${data.constituencies_won} / ${data.constituencies_contested}`}
                 hint="Arrivé 1er / listes présentées" sub={`${data.gained.length} gagnées · ${data.lost.length} perdues`} />
          </div>

          <div className="grid g-2">
            <Card title="Trajectoire électorale">
              <ResponsiveContainer width="100%" height={260}>
                <ComposedChart data={data.history} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="var(--grid)" vertical={false} />
                  <XAxis dataKey="year" tickLine={false} axisLine={{ stroke: "var(--border)" }} />
                  <YAxis yAxisId="s" tickLine={false} axisLine={false} width={36} />
                  <YAxis yAxisId="v" orientation="right" tickFormatter={(v) => fmtPct(v, 0)} tickLine={false} axisLine={false} width={44} domain={[0, "auto"]} />
                  <Tooltip content={({ active, payload, label }) => active && payload?.length ? (
                    <TipBox title={String(label)} rows={[
                      { color, label: "Part des voix", value: fmtPct(payload[0].payload.vote_share) },
                      { label: "Sièges (Chambre)", value: fmtInt(payload[0].payload.seats_all) },
                      { label: "Sièges locaux", value: fmtInt(payload[0].payload.seats) },
                    ]} />) : null} />
                  <Bar yAxisId="s" dataKey="seats_all" fill={color} fillOpacity={0.35} radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false}>
                    <LabelList dataKey="seats_all" position="top" style={{ fontSize: 11, fill: "var(--text-secondary)" }} />
                  </Bar>
                  <Line yAxisId="v" dataKey="vote_share" stroke={color} strokeWidth={2} dot={{ r: 4, fill: color, strokeWidth: 0 }} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </Card>
            <Card title={`Part des voix par région — ${year}`}>
              <HBars colorOf={() => color} rows={data.regions.map((r) => ({ key: r.region, label: r.region, value: r.vote_share,
                                                                      extra: `${fmtInt(r.votes)} voix · ${r.seats} siège(s) locaux` }))} />
            </Card>
          </div>

          <div className="grid g-3" style={{ marginTop: 16 }}>
            <Card title="Bastions">
              <RankTable rows={data.strongholds} />
            </Card>
            <Card title="Terres de mission">
              <RankTable rows={data.weakest} />
            </Card>
            <Card title="Bascules">
              {!data.gained.length && !data.lost.length && <div className="state">Aucune bascule (ou premier scrutin).</div>}
              <div className="table-wrap" style={{ maxHeight: 320 }}>
                <table>
                  <tbody>
                    {data.gained.map((g) => (
                      <tr key={`g${g.circ_id}`}>
                        <td><Badge tone="up">gagnée</Badge></td>
                        <td><Link href={`/constituencies?circ=${g.circ_id}`}><b>{g.circonscription}</b></Link></td>
                        <td>sur <PartyChip code={g.prev_winner} /></td>
                      </tr>
                    ))}
                    {data.lost.map((g) => (
                      <tr key={`l${g.circ_id}`}>
                        <td><Badge tone="down">perdue</Badge></td>
                        <td><Link href={`/constituencies?circ=${g.circ_id}`}><b>{g.circonscription}</b></Link></td>
                        <td>au profit de <PartyChip code={g.winner} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <div style={{ marginTop: 16 }}>
            <Card title="Participation aux gouvernements">
              {data.governments.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Gouvernement</th><th>Période</th><th>Chef</th><th className="num">Ministres</th><th className="num">dont femmes</th></tr></thead>
                    <tbody>
                      {data.governments.map((g) => (
                        <tr key={g.gov_id}>
                          <td><Link href={`/governments?gov=${g.gov_id}`}><b>{g.name}</b></Link></td>
                          <td className="muted">{g.start} → {g.end ?? "en cours"}</td>
                          <td><PartyChip code={g.head_party} /></td>
                          <td className="num">{g.ministers}</td>
                          <td className="num">{g.women}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="state">{code} n&apos;a participé à aucun gouvernement de la période.</div>}
            </Card>
          </div>
        </>
      )}
    </>
  );
}

function RankTable({ rows }: { rows: PlaceRow[] }) {
  return (
    <div className="table-wrap" style={{ maxHeight: 320 }}>
      <table>
        <thead><tr><th>Circonscription</th><th className="num">%</th><th className="num">Sièges</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.circ_id}>
              <td><Link href={`/constituencies?circ=${r.circ_id}`}><b>{r.circonscription}</b></Link><div className="muted small">{r.region}</div></td>
              <td className="num">{fmtPct(r.vote_share)}</td>
              <td className="num">{fmtInt(r.seats)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
