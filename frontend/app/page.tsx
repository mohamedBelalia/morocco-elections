"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Hemicycle, VotesVsSeats } from "@/components/charts";
import { Histogram, PairedBars } from "@/components/statcharts";
import { useDashboard } from "@/components/Providers";
import { Card, Kpi, PartyChip, Seg, State } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtDelta, fmtInt, fmtNum, fmtPct } from "@/lib/format";
import type { Government, GovernmentParty, Overview, Stats } from "@/lib/types";

type Scope = "all" | "local";

export default function OverviewPage() {
  const { year, partyColor } = useDashboard();
  const { data, error, loading } = useApi<Overview>(year ? `/api/overview?year=${year}` : null);
  const stats = useApi<Stats>(year ? `/api/stats?year=${year}` : null);
  const govs = useApi<{ governments: Government[]; parties: GovernmentParty[] }>("/api/governments");
  const [scope, setScope] = useState<Scope>("all");
  const [coalition, setCoalition] = useState<Set<string>>(new Set());
  useEffect(() => setCoalition(new Set()), [year]);

  const seatsOf = useMemo(() => {
    const m = new Map<string, number>();
    data?.parties.forEach((p) => m.set(p.party, (scope === "all" ? p.seats_all : p.seats) ?? 0));
    return m;
  }, [data, scope]);

  if (!data) return <State loading={loading || !year} error={error} />;

  const s = data.summary;
  const p = data.previous_summary;
  const pp = (a?: number | null, b?: number | null) => (a != null && b != null ? fmtDelta((a - b) * 100, " pts") : null);
  const since = p ? ` vs ${p.year}` : "";
  const total = scope === "all" ? s.seats_all : s.seats_local;
  const majority = Math.floor(total / 2) + 1;
  const hemi = data.parties.map((r) => ({ party: r.party, seats: seatsOf.get(r.party) ?? 0 }));
  const coalSeats = [...coalition].reduce((a, c) => a + (seatsOf.get(c) ?? 0), 0);
  const realGov = govs.data?.governments.filter((g) => g.election_year === data.year).sort((a, b) => a.start.localeCompare(b.start))[0];
  const realCoal = realGov ? govs.data!.parties.filter((x) => x.gov_id === realGov.gov_id && x.party !== "SAP").map((x) => x.party) : [];
  const toggle = (party: string) => setCoalition((prev) => {
    const n = new Set(prev);
    if (n.has(party)) n.delete(party); else n.add(party);
    return n;
  });
  const upperLabel = s.upper_lists === "national" ? "liste nationale" : s.upper_lists === "regional" ? "listes régionales" : null;

  return (
    <>
      <div className="kpis">
        <Kpi label="Participation" value={fmtPct(s.turnout)} delta={pp(s.turnout, p?.turnout) && pp(s.turnout, p?.turnout) + since}
             hint="Votants / inscrits" sub={s.registered_estimated ? undefined : `${fmtInt(s.registered)} inscrits`} />
        <Kpi label="Suffrages exprimés" value={fmtInt(s.valid_votes)} hint="Somme des voix des listes locales"
             sub={s.null_rate != null ? `${fmtPct(s.null_rate)} de bulletins nuls` : undefined} />
        <Kpi label="Sièges" value={fmtInt(s.seats_all)} hint="Sièges estimés par la règle légale"
             sub={upperLabel ? `${fmtInt(s.seats_local)} locaux + ${fmtInt(s.seats_all - s.seats_local)} ${upperLabel}` : "listes locales uniquement"} />
        <Kpi label="Nb effectif de partis" value={fmtNum(s.enp_votes)}
             delta={p && s.enp_votes != null && p.enp_votes != null ? fmtDelta(s.enp_votes - p.enp_votes) + since : null}
             hint="Laakso–Taagepera, calculé sur les voix" sub={`${fmtNum(s.enp_seats)} en sièges locaux`} />
        <Kpi label="Indice de Gallagher" value={fmtNum(s.gallagher)} hint="Disproportionnalité voix → sièges (0 = parfaitement proportionnel)" />
        <Kpi label="Volatilité (Pedersen)" value={s.pedersen != null ? fmtNum(s.pedersen) : "—"}
             sub={s.flipped != null ? `${s.flipped} circ. ont changé de mains` : undefined} />
      </div>

      <div className="grid g-2">
          <Card title={`Composition — ${data.year}`}
                actions={<Seg value={scope} onChange={setScope} label="Périmètre" options={[
                  { value: "all", label: "Chambre", title: "Toutes les listes" },
                  { value: "local", label: "Listes locales", title: "Comparable entre 2011 et 2026" },
                ]} />}>
            <Hemicycle parties={hemi} label={scope === "all" ? "sièges (estimés)" : "sièges locaux (estimés)"}
                       selected={coalition} onToggle={toggle} majority={majority} />
            <div className="coalition">
              <div className="meter" aria-label="Sièges de la coalition">
                {[...coalition].map((c) => (
                  <span key={c} style={{ width: `${((seatsOf.get(c) ?? 0) / total) * 100}%`, background: partyColor(c) }} />
                ))}
                <span className="mark" style={{ left: `${(majority / total) * 100}%` }} title={`Majorité : ${majority}`} />
              </div>
              <div className="row-actions">
                <strong>{coalSeats} / {total} sièges</strong>
                {coalition.size > 0 && (
                  coalSeats >= majority
                    ? <span className="badge up">Majorité atteinte (+{coalSeats - majority + 1})</span>
                    : <span className="badge down">Il manque {majority - coalSeats} sièges</span>
                )}
                {realCoal.length > 0 && (
                  <button className="btn" onClick={() => setCoalition(new Set(realCoal))}>
                    Coalition réelle ({realGov!.name})
                  </button>
                )}
                {coalition.size > 0 && <button className="btn" onClick={() => setCoalition(new Set())}>Effacer</button>}
              </div>
            </div>
          </Card>
          <Card title="Voix vs sièges">
            <VotesVsSeats parties={data.parties.slice(0, 12)} />
          </Card>
      </div>

      <div className="grid g-2" style={{ marginTop: 16 }}>
        <Card title={p ? `Part des voix : ${p.year} → ${data.year}` : `Part des voix — ${data.year}`}>
          <PairedBars rows={data.parties.filter((r) => (r.vote_share ?? 0) > 0.01).slice(0, 10).map((r) => ({
                        key: r.party, b: r.vote_share,
                        a: r.delta_share_pp != null && r.vote_share != null ? r.vote_share - r.delta_share_pp / 100 : null }))}
                      labels={[p ? String(p.year) : "—", String(data.year)]} format={(v) => fmtPct(v)} colorOf={partyColor} />
        </Card>
        <Card title={`Participation dans les ${stats.data?.n ?? 92} circonscriptions`}
              actions={<Link className="btn" href="/stats">Statistiques →</Link>}>
          {stats.data ? (
            <Histogram bins={stats.data.histograms.turnout} format={(v) => fmtPct(v, 0)} marks={[
              { value: stats.data.descriptive.turnout.mean, label: "moyenne", color: "var(--critical)" },
              { value: stats.data.descriptive.turnout.median, label: "médiane", dash: true },
            ]} />
          ) : <State loading={stats.loading} error={stats.error} />}
        </Card>
      </div>

      <div style={{ marginTop: 16 }}>
        <Card title="Résultats nationaux">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Parti</th>
                  <th className="num">Voix (locales)</th>
                  <th className="num">% voix</th>
                  <th className="num">Δ pts</th>
                  <th className="num">Circ. en tête</th>
                  <th className="num">Sièges locaux</th>
                  <th className="num">Sièges totaux</th>
                  <th className="num">Δ sièges</th>
                </tr>
              </thead>
              <tbody>
                {data.parties.filter((r) => r.votes > 0 || (r.seats_all ?? 0) > 0).map((r) => (
                  <tr key={r.party}>
                    <td><Link href={`/parties?party=${encodeURIComponent(r.party)}`}><PartyChip code={r.party} /></Link></td>
                    <td className="num">{fmtInt(r.votes)}</td>
                    <td className="num">{fmtPct(r.vote_share)}</td>
                    <td className="num">{fmtDelta(r.delta_share_pp) ?? "—"}</td>
                    <td className="num">{r.wins ? fmtInt(r.wins) : "—"}</td>
                    <td className="num">{fmtInt(r.seats)}</td>
                    <td className="num"><b>{fmtInt(r.seats_all)}</b></td>
                    <td className="num">{deltaSeats(r)}</td>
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

function deltaSeats(r: Overview["parties"][number]) {
  if (r.delta_seats_all != null) return fmtDelta(r.delta_seats_all, "", 0);
  return r.delta_seats == null ? "—" : `${fmtDelta(r.delta_seats, "", 0)} loc.`;
}
