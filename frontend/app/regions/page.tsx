"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { HBars, SeqLegend, seqColor } from "@/components/charts";
import { useDashboard } from "@/components/Providers";
import { Badge, Card, PartyChip, Seg, State, TipBox } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtDelta, fmtInt, fmtNum, fmtPct } from "@/lib/format";
import type { Constituency, RegionResult, RegionSummary } from "@/lib/types";

type Payload = { year: number; summary: RegionSummary[]; results: RegionResult[] };
type Sort = "region" | "turnout" | "seats_total" | "flipped";

export default function RegionsPage() {
  const { year, partyColor } = useDashboard();
  const { data, error, loading } = useApi<Payload>(year ? `/api/regions?year=${year}` : null);
  const [hover, setHover] = useState<{ region: string; party: string; v: number; x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("seats_total");
  const circs = useApi<{ items: Constituency[] }>(year && selected ? `/api/constituencies?year=${year}&region=${encodeURIComponent(selected)}` : null);

  const heat = useMemo(() => {
    if (!data) return null;
    const totals = new Map<string, number>();
    data.results.forEach((r) => totals.set(r.party, (totals.get(r.party) ?? 0) + r.votes));
    const parties = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([p]) => p);
    const cell = new Map(data.results.map((r) => [`${r.region}|${r.party}`, r]));
    const max = Math.max(...data.results.filter((r) => parties.includes(r.party)).map((r) => r.vote_share));
    return { parties, cell, max };
  }, [data]);

  if (!data || !heat) return <State loading={loading || !year} error={error} />;
  const rows = [...data.summary].sort((a, b) =>
    sort === "region" ? a.region.localeCompare(b.region, "fr") : Number(b[sort] ?? 0) - Number(a[sort] ?? 0));
  const sel = data.summary.find((r) => r.region === selected);
  const selResults = data.results.filter((r) => r.region === selected).sort((a, b) => b.votes - a.votes);
  const nationalTurnout = data.summary.reduce((a, r) => a + (r.voters ?? 0), 0) / data.summary.reduce((a, r) => a + (r.registered ?? 0), 0);

  return (
    <>
      <div className="grid g-21">
        <Card title={`Implantation régionale des partis — ${data.year}`}
              actions={<Seg value={sort} onChange={setSort} label="Tri" options={[
                { value: "seats_total", label: "Sièges" }, { value: "turnout", label: "Participation" },
                { value: "flipped", label: "Bascules" }, { value: "region", label: "A→Z" },
              ]} />}>
          <div className="table-wrap heat" style={{ position: "relative" }} onMouseLeave={() => setHover(null)}>
            <table>
              <thead>
                <tr>
                  <th>Région</th>
                  {heat.parties.map((p) => <th key={p} className="num"><PartyChip code={p} /></th>)}
                  <th>En tête</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.region} className={`clickable ${selected === r.region ? "selected" : ""}`} onClick={() => setSelected(r.region)}>
                    <td>{r.region} <span className="muted small">· {r.seats_total} s.</span></td>
                    {heat.parties.map((p) => {
                      const v = heat.cell.get(`${r.region}|${p}`)?.vote_share ?? 0;
                      const c = seqColor(v / heat.max);
                      return (
                        <td key={p} className="cell" style={{ background: c.bg, color: c.fg, borderBottom: "2px solid var(--surface-1)", borderRight: "2px solid var(--surface-1)" }}
                            onMouseEnter={(e) => setHover({ region: r.region, party: p, v, x: e.currentTarget.offsetLeft, y: e.currentTarget.offsetTop })}>
                          {(v * 100).toFixed(0)}
                        </td>
                      );
                    })}
                    <td>
                      <PartyChip code={r.leader} /> <span className="muted small">{fmtPct(r.leader_share, 0)}</span>
                      {r.prev_leader && r.prev_leader !== r.leader && <> <Badge tone="alert">ex-{r.prev_leader}</Badge></>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {hover && (
              <div style={{ position: "absolute", left: Math.min(hover.x, 600), top: hover.y + 36, pointerEvents: "none", zIndex: 2 }}>
                <TipBox title={hover.region} rows={[
                  { color: partyColor(hover.party), label: hover.party, value: fmtPct(hover.v) },
                  { label: "Sièges locaux", value: fmtInt(heat.cell.get(`${hover.region}|${hover.party}`)?.seats ?? 0) },
                ]} />
              </div>
            )}
          </div>
          <SeqLegend max={heat.max} />
        </Card>

        <Card title={sel ? sel.region : "Détail d'une région"}>
          {!sel ? <div className="state">← Choisissez une région</div> : (
            <>
              <div className="kpis" style={{ gridTemplateColumns: "1fr 1fr" }}>
                <div className="kpi"><span className="kpi-label">Participation</span><span className="kpi-value">{fmtPct(sel.turnout)}</span>
                  <span className="kpi-sub">{fmtDelta(sel.turnout_delta_pp, " pts") ?? "—"} · national {fmtPct(nationalTurnout)}</span></div>
                <div className="kpi"><span className="kpi-label">Nb effectif de partis</span><span className="kpi-value">{fmtNum(sel.enp)}</span>
                  <span className="kpi-sub">{sel.flipped ?? 0} circ. ont changé de mains</span></div>
              </div>
              <h3 style={{ margin: "4px 0 8px" }}>Part des voix</h3>
              <HBars labelWidth={70} colorOf={partyColor}
                     rows={selResults.slice(0, 10).map((r) => ({ key: r.party, label: r.party, value: r.vote_share,
                                                                  extra: `${fmtInt(r.votes)} voix · ${r.seats} siège(s) local(aux)` }))} />
              <h3 style={{ margin: "16px 0 8px" }}>Circonscriptions</h3>
              {!circs.data ? <State loading={circs.loading} error={circs.error} /> : (
                <div className="table-wrap" style={{ maxHeight: 300 }}>
                  <table>
                    <thead><tr><th>Circonscription</th><th>En tête</th><th className="num">Écart</th></tr></thead>
                    <tbody>
                      {circs.data.items.map((c) => (
                        <tr key={c.circ_id}>
                          <td><Link href={`/constituencies?circ=${c.circ_id}`}><b>{c.circonscription}</b></Link></td>
                          <td><PartyChip code={c.winner} />{c.flipped && <> <Badge tone="alert">ex-{c.prev_winner}</Badge></>}</td>
                          <td className="num">{fmtNum(c.margin_pp)} pts</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      <div className="grid g-2" style={{ marginTop: 16 }}>
        <Card title="Participation par région">
          <HBars rows={[...data.summary].sort((a, b) => (b.turnout ?? 0) - (a.turnout ?? 0)).map((r) => ({
            key: r.region, label: r.region, value: r.turnout,
            extra: r.turnout_delta_pp != null ? `${fmtDelta(r.turnout_delta_pp, " pts")} vs scrutin précédent` : undefined }))} />
        </Card>
        <Card title="Évolution de la participation">
          {data.summary.some((r) => r.turnout_delta_pp != null) ? (
            <HBars
                   colorOf={(k) => ((data.summary.find((r) => r.region === k)?.turnout_delta_pp ?? 0) >= 0 ? "var(--good)" : "var(--critical)")}
                   rows={[...data.summary].sort((a, b) => (b.turnout_delta_pp ?? 0) - (a.turnout_delta_pp ?? 0))
                     .map((r) => ({ key: r.region, label: r.region, value: Math.abs(r.turnout_delta_pp ?? 0),
                                    display: fmtDelta(r.turnout_delta_pp, " pts") ?? "—" }))} />
          ) : <div className="state">Premier scrutin de la série : pas de comparaison.</div>}
        </Card>
      </div>
    </>
  );
}
