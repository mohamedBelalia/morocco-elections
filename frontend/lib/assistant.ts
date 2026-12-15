"use client";

import { useCallback, useEffect, useState } from "react";
import { API_URL } from "./api";

export type ChatSource = { kind: string; title: string; label: string; link: string | null };
export type ChatMsg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: ChatSource[];
  /** set on failed answers: the question to send again */
  retry?: string;
};

const KEY = "assistant-chat-v1";
export const MAX_QUESTION = 600;
const uid = () => Math.random().toString(36).slice(2, 10);

/** Conversation state, kept in sessionStorage so it survives navigation between pages. */
export function useAssistant() {
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (raw) setMsgs(JSON.parse(raw));
    } catch { /* ignore corrupted storage */ }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded) sessionStorage.setItem(KEY, JSON.stringify(msgs.slice(-40)));
  }, [msgs, loaded]);

  const send = useCallback(async (question: string, base?: ChatMsg[]) => {
    const q = question.trim().slice(0, MAX_QUESTION);
    if (!q || busy) return;
    const prior = base ?? msgs;
    const history = prior.filter((m) => !m.retry).map(({ role, content }) => ({ role, content }));
    setMsgs([...prior, { id: uid(), role: "user", content: q }]);
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/api/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, history }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || `Erreur ${res.status}`);
      setMsgs((m) => [...m, { id: uid(), role: "assistant", content: body.answer, sources: body.sources }]);
    } catch (e) {
      const msg = (e as Error).message === "Failed to fetch"
        ? `Impossible de joindre l'API (${API_URL}). Vérifiez que le backend est lancé.`
        : (e as Error).message;
      setMsgs((m) => [...m, { id: uid(), role: "assistant", content: msg, retry: q }]);
    } finally {
      setBusy(false);
    }
  }, [busy, msgs]);

  /** Re-send the question of a failed answer, replacing the failed exchange. */
  const retry = useCallback((id: string) => {
    const i = msgs.findIndex((m) => m.id === id);
    if (i < 0 || !msgs[i].retry) return;
    send(msgs[i].retry!, msgs.slice(0, Math.max(0, i - 1)));
  }, [msgs, send]);

  const clear = useCallback(() => setMsgs([]), []);

  return { msgs, busy, send, retry, clear };
}
