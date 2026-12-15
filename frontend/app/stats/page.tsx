"use client";

import { useState } from "react";
import { seqColor } from "@/components/charts";
import { useDashboard } from "@/components/Providers";
import { BoxPlots, Histogram } from "@/components/statcharts";
import { Card, PartyChip, Seg, State } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtNum, fmtPct } from "@/lib/format";
import type { Stats, Summary } from "@/lib/types";

type Var = "turnout" | "winner_share" | "margin_pp";
const ROWS = ["turnout", "winner_share", "margin_pp", "enp", "n_lists"] as const;
const isPct = (k: string) => k === "turnout" || k === "winner_share";
const fmtFor = (k: string) => (v: number) => (isPct(k) ? fmtPct(v) : k === "margin_pp" ? `${fmtNum(v)} pts` : fmtNum(v));
const pct0 = (v: number) => fmtPct(v, 0);
const num = (v: number | null | undefined, d = 2) => (v == null ? "—" : v.toFixed(d).replace(".", ","));

export default function StatsPage() {
  const { year, partyColor } = useDashboard();
  const [variable, setVariable] = useState<Var>("turnout");
  const { data, error, loading } = useApi<Stats>(year ? `/api/stats?year=${year}` : null);
  if (!data) return <State loading={loading || !year} error={error} />;

  const d = data.descriptive;
  const ct = data.contingency;
  const ctMax = Math.max(1, ...ct.observed.flat());

  return (
    <>
      <h2 className="section-title">Statistique descriptive <span className="muted small">· unité = circonscription locale (n = {data.n}), {data.year}</span></h2>

      <Card title="Résumé statistique">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Variable</th><th className="num">n</th><th className="num">Moyenne</th><th className="num">Écart-type</th>
                <th className="num">Min</th><th className="num">Q1</th><th className="num">Médiane</th><th className="num">Q3</th>
                <th className="num">Max</th><th className="num">CV</th><th className="num">Asymétrie</th><th className="num">Aplatissement</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((k) => {
                const s: Summary = d[k], f = fmtFor(k);
                return (
                  <tr key={k}>
                    <td><b>{s.label}</b></td>
                    <td className="num">{s.n}</td>
                    <td className="num">{f(s.mean)}</td>
                    <td className="num">{f(s.sd)}</td>
                    <td className="num">{f(s.min)}</td>
                    <td className="num">{f(s.q1)}</td>
                    <td className="num">{f(s.median)}</td>
                    <td className="num">{f(s.q3)}</td>
                    <td className="num">{f(s.max)}</td>
                    <td className="num">{s.cv != null ? fmtPct(s.cv, 0) : "—"}</td>
                    <td className="num">{num(s.skew)}</td>
                    <td className="num">{num(s.kurtosis)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid g-2" style={{ marginTop: 16 }}>
        <Card title={`Histogramme — ${d[variable].label}`}
              actions={<Seg value={variable} onChange={setVariable} label="Variable" options={[
                { value: "turnout", label: "Participation" },
                { value: "winner_share", label: "Score du 1er" },
                { value: "margin_pp", label: "Écart 1er–2e" },
              ]} />}>
          <Histogram bins={data.histograms[variable]} format={isPct(variable) ? pct0 : (v) => fmtNum(v, 0)} marks={[
            { value: d[variable].mean, label: "moyenne", color: "var(--critical)" },
            { value: d[variable].median, label: "médiane", dash: true },
          ]} />
        </Card>
        <Card title="Participation par région (boîtes à moustaches)">
          <BoxPlots rows={data.region_box.map((b) => ({ ...b, key: b.region, label: b.region }))} format={pct0} labelWidth={150} />
        </Card>
      </div>

      <div className="grid g-2" style={{ marginTop: 16 }}>
        <Card title="Part des voix par circonscription — principaux partis">
          <BoxPlots rows={data.party_box.map((b) => ({ ...b, key: b.party, label: b.party, color: partyColor(b.party) }))}
                    format={pct0} labelWidth={70} />
        </Card>
        <Card title="Contingence : région × parti vainqueur (effectifs)">
          <div className="table-wrap">
            <table className="matrix">
              <thead>
                <tr><th>Région</th>{ct.cols.map((k) => <th key={k} className="num">{k === "Autres" ? k : <PartyChip code={k} />}</th>)}<th className="num">Total</th></tr>
              </thead>
              <tbody>
                {ct.rows.map((r, i) => (
                  <tr key={r}>
                    <td>{r}</td>
                    {ct.observed[i].map((v, j) => {
                      const col = seqColor(v / ctMax);
                      return <td key={j} className="num" style={{ background: v ? col.bg : undefined, color: v ? col.fg : undefined }}>{v || ""}</td>;
                    })}
                    <td className="num"><b>{ct.observed[i].reduce((a, b) => a + b, 0)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
