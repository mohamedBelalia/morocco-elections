"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useApi } from "@/lib/api";
import type { Meta } from "@/lib/types";

type Ctx = {
  meta: Meta | null;
  metaError: string | null;
  year: number | null;
  setYear: (y: number) => void;
  isDark: boolean;
  /** Colour follows the party (entity), never its rank. */
  partyColor: (code: string) => string;
  partyName: (code: string) => string;
};

const DashboardContext = createContext<Ctx | null>(null);

export function useDashboard() {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error("useDashboard must be used inside <Providers>");
  return ctx;
}

export default function Providers({ children }: { children: React.ReactNode }) {
  const { data: meta, error: metaError } = useApi<Meta>("/api/meta");
  const [year, setYearState] = useState<number | null>(null);
  const isDark = false; // light theme only

  useEffect(() => {
    if (!meta || year !== null) return;
    let saved: number | null = null;
    try {
      saved = Number(localStorage.getItem("elections.year")) || null;
    } catch {
      /* storage unavailable */
    }
    setYearState(saved && meta.years.includes(saved) ? saved : meta.latest_year);
  }, [meta, year]);

  const setYear = useCallback((y: number) => {
    setYearState(y);
    try {
      localStorage.setItem("elections.year", String(y));
    } catch {
      /* ignore */
    }
  }, []);

  const value = useMemo<Ctx>(() => {
    const byCode = new Map((meta?.parties ?? []).map((p) => [p.code, p]));
    const other = meta?.other_color ?? "#9c9c9c";
    return {
      meta,
      metaError,
      year,
      setYear,
      isDark,
      partyColor: (code) => {
        const p = byCode.get(code);
        if (!p || !p.known) return other;
        return isDark ? p.color_dark : p.color;
      },
      partyName: (code) => byCode.get(code)?.name_fr ?? code,
    };
  }, [meta, metaError, year, setYear]);

  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}
