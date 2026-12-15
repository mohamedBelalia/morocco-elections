"use client";

import { useEffect, useState } from "react";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/$/, "");

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `HTTP ${res.status} on ${path}`);
  return body as T;
}

/** Tiny data-fetching hook: { data, error, loading }. Pass null to skip. */
export function useApi<T>(path: string | null) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: !!path,
  });

  useEffect(() => {
    if (!path) return;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    apiGet<T>(path)
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((e: Error) =>
        alive &&
        setState({
          data: null,
          loading: false,
          error: e.message === "Failed to fetch" ? `API injoignable (${API_URL}). Lancez \`python run.py\` dans backend/.` : e.message,
        }),
      );
    return () => {
      alive = false;
    };
  }, [path]);

  return state;
}
