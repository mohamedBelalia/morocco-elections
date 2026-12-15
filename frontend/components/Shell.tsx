"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Assistant from "./Assistant";
import { useDashboard } from "./Providers";
import { YearSelect } from "./ui";

const NAV = [
  { href: "/", label: "Vue d'ensemble", icon: "◉", year: true },
  { href: "/assistant", label: "Assistant", icon: "✦", year: false },
  { href: "/trends", label: "Évolution 2011 → 2026", icon: "↗", year: false },
  { href: "/regions", label: "Régions", icon: "▦", year: true },
  { href: "/constituencies", label: "Circonscriptions", icon: "⌖", year: true },
  { href: "/parties", label: "Partis", icon: "◆", year: true },
  { href: "/stats", label: "Statistiques", icon: "σ", year: true },
  { href: "/simulator", label: "Simulateur de sièges", icon: "⚖", year: true },
  { href: "/governments", label: "Gouvernements", icon: "⌂", year: false },
  { href: "/quality", label: "Pipeline & qualité", icon: "✓", year: false },
];

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { meta, metaError } = useDashboard();
  const page = NAV.find((n) => n.href === path);

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <span className="brand-mark">MA</span>
          <div>
            <strong>Élections législatives</strong>
            <span className="muted small">Maroc · 2011 – 2026</span>
          </div>
        </div>
        <nav>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={path === n.href ? "active" : ""}>
              <span className="nav-icon" aria-hidden>{n.icon}</span>
              {n.label}
            </Link>
          ))}
        </nav>
        <footer className="side-foot small muted">
          {meta?.attribution}
          {meta && <div>Généré le {new Date(meta.generated_at).toLocaleString("fr-FR")}</div>}
        </footer>
      </aside>

      <main className="main">
        {metaError && <div className="state error">⚠ {metaError}</div>}
        <div className="topbar">
          <h1>{page?.label ?? ""}</h1>
          {page?.year && <YearSelect />}
        </div>
        {children}
      </main>
      <Assistant />
    </div>
  );
}
