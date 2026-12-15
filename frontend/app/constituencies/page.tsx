"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { HBars } from "@/components/charts";
import { useDashboard } from "@/components/Providers";
import { Badge, Card, PartyChip, State, TipBox } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtDelta, fmtInt, fmtNum, fmtPct } from "@/lib/format";
import type { Constituency, ConstituencyDetail } from "@/lib/types";

type SortKey = "circonscription" | "region" | "turnout" | "margin_pp" | "seats_total" | "enp" | "pedersen";
const COLS: { key: SortKey; label: string; num?: boolean }[] = [
  { key: "circonscription", label: "Circonscription" },
  { key: "region", label: "Région" },
  { key: "seats_total", label: "Sièges", num: true },
  { key: "turnout", label: "Participation", num: true },
  { key: "margin_pp", label: "Écart 1er-2e", num: true },
  { key: "enp", label: "NEP", num: true },
  { key: "pedersen", label: "Volatilité", num: true },
];

export default function ConstituenciesPage() {
  return (
    <Suspense fallback={<State loading />}>
      <Constituencies />
    </Suspense>
  );
}

function Constituencies() {
  const params = useSearchParams();
  const { year, meta } = useDashboard();
  const [region, setRegion] = useState("");
  const [party, setParty] = useState(params.get("party") ?? "");
  const [flipped, setFlipped] = useState(params.get("flipped") === "1");
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "margin_pp", dir: 1 });
  const [selected, setSelected] = useState<string | null>(params.get("circ"));

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  const qs = new URLSearchParams({ year: String(year ?? "") });
  if (region) qs.set("region", region);
  if (debounced) qs.set("q", debounced);
  if (party) qs.set("party", party);
  if (flipped) qs.set("flipped", "1");
  const { data, error, loading } = useApi<{ items: Constituency[]; count: number }>(year ? `/api/constituencies?${qs}` : null);

  const items = useMemo(() => {
    const arr = [...(data?.items ?? [])];
    arr.sort((a, b) => {
      const va = a[sort.key], vb = b[sort.key];
      if (typeof va === "string" || typeof vb === "string") return String(va).localeCompare(String(vb), "fr") * sort.dir;
      return ((va ?? -Infinity) as number) > ((vb ?? -Infinity) as number) ? sort.dir : -sort.dir;
    });
    return arr;
  }, [data, sort]);

  const maxTurnout = Math.max(0.01, ...items.map((i) => i.turnout ?? 0));
  const parties = meta?.parties.filter((p) => p.local_votes_total > 0).slice(0, 15) ?? [];

  return (
    <div className="grid g-21">
      <Card title={`${data?.count ?? "…"} circonscriptions`}>
        <div className="filters">
          <select value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Région">
            <option value="">Toutes les régions</option>
            {meta?.regions.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <select value={party} onChange={(e) => setParty(e.target.value)} aria-label="Parti">
            <option value="">Tous les partis</option>
            {parties.map((p) => <option key={p.code} value={p.code}>{p.code} — en tête ou élu</option>)}
          </select>
          <input type="search" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="small" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={flipped} onChange={(e) => setFlipped(e.target.checked)} />
            Seulement celles qui ont changé de parti en tête
          </label>
        </div>
        {!data ? <State loading={loading || !year} error={error} /> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {COLS.slice(0, 2).map((c) => <SortTh key={c.key} c={c} sort={sort} setSort={setSort} />)}
                  <th>En tête</th>
                  <th>Élus (estimés)</th>
                  {COLS.slice(2).map((c) => <SortTh key={c.key} c={c} sort={sort} setSort={setSort} />)}
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.circ_id} className={`clickable ${selected === c.circ_id ? "selected" : ""}`} onClick={() => setSelected(c.circ_id)}>
                    <td><b>{c.circonscription}</b></td>
                    <td className="muted">{c.region}</td>
                    <td>
                      <PartyChip code={c.winner} /> <span className="muted small">{fmtPct(c.winner_share, 0)}</span>
                      {c.flipped && <> <Badge tone="alert">ex-{c.prev_winner}</Badge></>}
                    </td>
                    <td className="small">{c.seat_split}</td>
                    <td className="num">{fmtInt(c.seats_total)}</td>
                    <td className="num">
                      <div className="bar-cell">
                        {fmtPct(c.turnout)}
                        <span className="bar" style={{ width: `${((c.turnout ?? 0) / maxTurnout) * 50}px`, background: "var(--neutral-series)" }} />
                      </div>
                    </td>
                    <td className="num">{fmtNum(c.margin_pp)} pts</td>
                    <td className="num">{fmtNum(c.enp)}</td>
                    <td className="num">{c.pedersen == null ? "—" : fmtNum(c.pedersen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Detail circ={selected} />
    </div>
  );
}

function Detail({ circ }: { circ: string | null }) {
  const { year, partyColor } = useDashboard();
  const detail = useApi<ConstituencyDetail>(circ ? `/api/constituencies/${encodeURIComponent(circ)}` : null);
  const d = detail.data;

  const history = useMemo(() => {
    if (!d) return { rows: [] as Record<string, number>[], parties: [] as string[] };
    // parties that reached the top 3 at least once in this constituency
    const top = new Set<string>();
    for (const y of new Set(d.results.map((r) => r.year))) {
      d.results.filter((r) => r.year === y).slice(0, 3).forEach((r) => top.add(r.party));
    }
    const byYear = new Map<number, Record<string, number>>();
    d.results.filter((r) => top.has(r.party)).forEach((r) => {
      const row = byYear.get(r.year) ?? { year: r.year };
      row[r.party] = r.vote_share;
      byYear.set(r.year, row);
    });
    return { rows: [...byYear.values()].sort((a, b) => a.year - b.year), parties: [...top] };
  }, [d]);

  if (!circ) return <Card title="Détail"><div className="state">← Choisissez une circonscription</div></Card>;
  if (!d) return <Card title="Détail"><State loading={detail.loading} error={detail.error} /></Card>;
  const dYear = d.results.filter((r) => r.year === year);
  const row = d.by_year.find((r) => r.year === year);

  return (
    <Card title={d.name}>
      {row ? (
        <div className="kpis" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <div className="kpi"><span className="kpi-label">Participation {year}</span><span className="kpi-value">{fmtPct(row.turnout)}</span>
            <span className="kpi-sub">{fmtDelta(row.turnout_delta_pp, " pts") ?? "—"} vs scrutin précédent</span></div>
          <div className="kpi"><span className="kpi-label">Sièges</span><span className="kpi-value">{fmtInt(row.seats_total)}</span>
            <span className="kpi-sub">{row.n_lists} listes en compétition</span></div>
        </div>
      ) : <p className="muted">Pas de données pour {year}.</p>}
      <h3 style={{ margin: "4px 0 8px" }}>Part des voix — {year}</h3>
      <HBars labelWidth={70} colorOf={partyColor}
             rows={dYear.slice(0, 10).map((r) => ({ key: r.party, label: r.party, value: r.vote_share,
                                                    extra: `${fmtInt(r.votes)} voix, ${r.seats} siège(s) estimé(s)` }))} />
      <h3 style={{ margin: "16px 0 8px" }}>Trajectoire 2011 → 2026</h3>
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={history.rows} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis dataKey="year" tickLine={false} axisLine={{ stroke: "var(--border)" }} padding={{ left: 16, right: 16 }} />
          <YAxis tickFormatter={(v) => fmtPct(v, 0)} tickLine={false} axisLine={false} width={44} />
          <Tooltip content={({ active, payload, label }) => active && payload?.length ? (
            <TipBox title={String(label)} rows={[...payload].sort((a, b) => Number(b.value) - Number(a.value))
              .map((p) => ({ color: partyColor(String(p.dataKey)), label: String(p.dataKey), value: fmtPct(Number(p.value)) }))} />) : null} />
          {history.parties.map((p) => (
            <Line key={p} dataKey={p} stroke={partyColor(p)} strokeWidth={2} dot={{ r: 3, strokeWidth: 0, fill: partyColor(p) }}
                  connectNulls={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
      <div className="legend-row">
        {history.parties.map((p) => <span key={p}><span className="swatch" style={{ background: partyColor(p) }} />{p}</span>)}
      </div>
      <div className="table-wrap" style={{ marginTop: 10 }}>
        <table>
          <thead><tr><th>Année</th><th>En tête</th><th>Élus</th><th className="num">Particip.</th></tr></thead>
          <tbody>
            {d.by_year.map((r) => (
              <tr key={r.year} className={r.year === year ? "selected" : ""}>
                <td>{r.year}</td>
                <td><PartyChip code={r.winner} /></td>
                <td className="small">{r.seat_split}</td>
                <td className="num">{fmtPct(r.turnout)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function SortTh({ c, sort, setSort }: {
  c: { key: SortKey; label: string; num?: boolean };
  sort: { key: SortKey; dir: 1 | -1 };
  setSort: (s: { key: SortKey; dir: 1 | -1 }) => void;
}) {
  const on = sort.key === c.key;
  return (
    <th className={`sortable ${c.num ? "num" : ""}`} onClick={() => setSort({ key: c.key, dir: on ? (sort.dir === 1 ? -1 : 1) : 1 })}>
      {c.label} {on ? (sort.dir === 1 ? "↑" : "↓") : ""}
    </th>
  );
}
