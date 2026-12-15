"use client";

import { HBars } from "@/components/charts";
import { Card, State } from "@/components/ui";
import { API_URL, useApi } from "@/lib/api";
import { fmtInt } from "@/lib/format";
import type { Quality } from "@/lib/types";

const DROP_LABELS: Record<string, string> = {
  party_not_running: "Cellules vides : parti absent de la circonscription",
  unknown_list_type: "Type de liste inconnu",
  no_constituency_id: "Identifiant de circonscription manquant",
};
const STATUS = { pass: "✓ OK", warn: "Attention", fail: "✕ Erreur", info: "ℹ Info" } as const;
const LIST_LABEL: Record<string, string> = { local: "locales", national: "nationale", regional: "régionales" };

export default function QualityPage() {
  const { data, error, loading } = useApi<Quality>("/api/quality");
  if (!data) return <State loading={loading} error={error} />;
  const { report, manifest } = data;
  const t = report.transform;
  const dropped = Object.entries(t.dropped).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const rowsIn = t.files.reduce((a, f) => a + f.rows, 0);

  return (
    <>
      <Card title="Pipeline de données">
        <div className="steps">
          <Step n="1 · EXTRACT" v={fmtInt(rowsIn)} label={`lignes (circonscription × type de liste) dans ${t.files.length} classeurs`} />
          <Step n="2 · CLEAN" v={fmtInt(report.rows.results)} label="lignes parti × circonscription (format long)" />
          <Step n="3 · SEATS" v={fmtInt(report.seats.reduce((a, s) => a + (s.seats ?? 0), 0))} label="sièges estimés par la règle légale" />
          <Step n="4 · VALIDATE" v={`${report.checks.filter((c) => c.status === "pass").length}/${report.checks.length}`} label="contrôles réussis" />
          <Step n="5 · METRICS" v={fmtInt(Object.keys(manifest.tables).length)} label={`tables produites · ${report.years.join(", ")}`} />
        </div>
      </Card>

      <div className="grid g-2" style={{ marginTop: 16 }}>
        <Card title="Contrôles de cohérence">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Statut</th><th>Règle</th><th className="num">Cas</th></tr></thead>
              <tbody>
                {report.checks.map((c) => (
                  <tr key={c.check} title={c.examples.length ? JSON.stringify(c.examples, null, 1) : ""}>
                    <td><span className={`status ${c.status === "info" ? "warn" : c.status}`}>{STATUS[c.status]}</span></td>
                    <td>{c.description}<div className="muted small">{c.check}</div></td>
                    <td className="num">{c.violations}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Transformations">
          <HBars format={(v) => fmtInt(v)} labelWidth={260}
                 rows={dropped.map(([k, n]) => ({ key: k, label: DROP_LABELS[k] ?? k, value: n }))} />
          <ul className="small" style={{ marginTop: 12 }}>
            <li><b>{t.regions_harmonised}</b> circonscriptions de 2011 rattachées aux 12 régions du découpage de 2015.</li>
            <li>Codes fusionnés : {Object.entries(t.merged_codes).map(([a, b]) => `${a} → ${b}`).join(", ") || "aucun"} (<code>config/parties.yaml</code>).</li>
            <li>Inscrits estimés (exprimés / participation) pour : {Object.entries(t.estimated_registered).filter(([, v]) => v).map(([y]) => y).join(", ") || "aucune année"}.</li>
            {t.ignored_files.length > 0 && (
              <li>Fichiers ignorés dans <code>data/raw/</code> : {t.ignored_files.map((f) => f.file).join(", ")}.</li>
            )}
          </ul>
          <h3 style={{ margin: "12px 0 6px" }}>Règles d&apos;attribution des sièges (<code>config/electoral_rules.yaml</code>)</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Scrutin</th><th>Listes</th><th>Quotient</th><th className="num">Seuil</th><th className="num">Sièges</th></tr></thead>
              <tbody>
                {report.seats.map((s) => (
                  <tr key={`${s.year}${s.list_type}`}>
                    <td>{s.year}</td>
                    <td>{LIST_LABEL[s.list_type] ?? s.list_type}</td>
                    <td>{s.rule?.quota === "registered" ? "inscrits" : "exprimés"}</td>
                    <td className="num">{s.rule ? `${(s.rule.threshold ?? 0) * 100} %` : "—"}</td>
                    <td className="num">{fmtInt(s.seats)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid g-2" style={{ marginTop: 16 }}>
        <Card title="Fichiers lus">
          {t.files.map((f) => (
            <details key={f.file} style={{ marginBottom: 8 }}>
              <summary>
                <b>{f.file}</b> <span className="muted small">({f.year} · {fmtInt(f.rows)} lignes · listes {Object.entries(f.list_types).map(([k, v]) => `${k} ${v}`).join(", ")})</span>
              </summary>
              <table style={{ marginTop: 6 }}>
                <tbody>
                  {Object.entries(f.mapped_columns).map(([raw, canon]) => (
                    <tr key={raw}><td>{raw}</td><td className="muted">→ {canon}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="small"><b>{f.party_columns.length} partis :</b> {f.party_columns.join(", ")}</p>
              <p className="small muted"><b>Ignorées :</b> {f.ignored_columns.join(", ")}</p>
              {f.notes.length > 0 && <p className="small muted">{f.notes.filter((n) => n.length > 30).slice(0, 2).join(" — ")}</p>}
            </details>
          ))}
        </Card>
        <Card title="Télécharger les tables nettoyées">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Table</th><th className="num">Lignes</th><th /></tr></thead>
              <tbody>
                {Object.entries(manifest.tables).map(([name, n]) => (
                  <tr key={name}>
                    <td><code>{name}</code></td>
                    <td className="num">{fmtInt(n)}</td>
                    <td className="num"><a href={`${API_URL}/api/download/${name}.csv`} style={{ color: "var(--accent)" }}>CSV ↓</a></td>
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

function Step({ n, v, label }: { n: string; v: string; label: string }) {
  return (
    <div className="step">
      <span className="n">{n}</span>
      <b>{v}</b>
      <span className="muted small">{label}</span>
    </div>
  );
}
