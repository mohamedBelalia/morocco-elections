"use client";

import Link from "next/link";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MAX_QUESTION, useAssistant, type ChatMsg, type ChatSource } from "@/lib/assistant";

/* ------------------------------------------------------------------ suggestions */
const STARTERS = [
  { icon: "🗳️", tag: "Les bases", q: "C'est quoi un siège et une circonscription ?" },
  { icon: "🏆", tag: "Résultats", q: "Qui a gagné les élections de 2021 ?" },
  { icon: "📍", tag: "Darija", q: "شكون ربح فالدار البيضاء ف 2026؟" },
  { icon: "🤝", tag: "Gouvernement", q: "Quels partis ont formé le gouvernement après 2021 ?" },
  { icon: "📉", tag: "English", q: "How did turnout change between 2021 and 2026?" },
  { icon: "📊", tag: "Statistiques", q: "Que veut dire la médiane, avec un exemple simple ?" },
];

const TOPICS = [
  { title: "Comprendre les bases", items: ["Comment marche le vote au Maroc ?", "C'est quoi la majorité ?", "Explique le quotient avec un exemple"] },
  { title: "Résultats", items: ["Quel parti a le plus progressé en 2026 ?", "Combien de personnes ont voté en 2016 ?", "Résume l'évolution du PJD depuis 2011"] },
  { title: "Territoires", items: ["Quel parti domine dans le Souss-Massa ?", "Où la participation est-elle la plus forte ?", "Quelles circonscriptions ont été les plus serrées ?"] },
  { title: "Gouvernements", items: ["Qui dirige le gouvernement actuel ?", "Combien de femmes ministres en 2021 ?"] },
];

const KIND_ICON: Record<string, string> = {
  election: "🗳️", party: "◆", region: "▦", constituency: "⌖", government: "⌂", statistics: "σ", trend: "↗", rules: "⚖", guide: "📘",
};

/* ------------------------------------------------------------------ light markdown, rendered safely */
function Rich({ text }: { text: string }) {
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith("**") && part.endsWith("**")
        ? <strong key={i}>{part.slice(2, -2)}</strong>
        : <Fragment key={i}>{part.replace(/\*/g, "")}</Fragment>);
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  let ordered = false;
  const flush = () => {
    if (list.length) {
      const items = list.map((l, i) => <li key={i}>{inline(l)}</li>);
      blocks.push(ordered ? <ol key={`l${blocks.length}`}>{items}</ol> : <ul key={`l${blocks.length}`}>{items}</ul>);
    }
    list = [];
  };
  text.split("\n").forEach((raw) => {
    const line = raw.trim();
    const bullet = line.match(/^[-•*]\s+(.*)/);
    const num = line.match(/^\d+[.)]\s+(.*)/);
    if (bullet || num) {
      if (list.length && ordered !== !!num) flush();
      ordered = !!num;
      list.push((bullet ?? num)![1]);
      return;
    }
    flush();
    if (line.startsWith(">")) blocks.push(<blockquote key={`q${blocks.length}`}>{inline(line.replace(/^>\s*/, ""))}</blockquote>);
    else if (line) blocks.push(<p key={`p${blocks.length}`}>{inline(line.replace(/^#+\s*/, ""))}</p>);
  });
  flush();
  return <>{blocks}</>;
}

/* ------------------------------------------------------------------ one message */
function Message({ m, onRetry }: { m: ChatMsg; onRetry: (id: string) => void }) {
  const [copied, setCopied] = useState(false);
  if (m.role === "user") {
    return <div className="msg-row user"><div className="msg-user" dir="auto">{m.content}</div></div>;
  }
  const links = dedupe((m.sources ?? []).filter((s, i) => s.link && isMentioned(s, m.content, i)));
  const copy = async () => {
    await navigator.clipboard?.writeText(m.content.replace(/\*\*/g, ""));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="msg-row bot">
      <span className="msg-avatar" aria-hidden>✦</span>
      <div className="msg-bot-wrap">
        {m.retry ? (
          <div className="msg-bot error">
            <p>{m.content}</p>
            <button className="btn" onClick={() => onRetry(m.id)}>↻ Réessayer</button>
          </div>
        ) : (
          <>
            <div className="msg-bot" dir="auto"><Rich text={m.content} /></div>
            {links.length > 0 && (
              <div className="msg-links">
                <span className="small muted">Explorer :</span>
                {links.slice(0, 4).map((s) => (
                  <Link key={s.link} href={s.link!} className="chip-link">
                    <span aria-hidden>{KIND_ICON[s.kind] ?? "→"}</span>{s.label}
                  </Link>
                ))}
              </div>
            )}
            <div className="msg-actions">
              <button onClick={copy}>{copied ? "✓ Copié" : "Copier"}</button>
              {m.sources && m.sources.length > 0 && (
                <details>
                  <summary>Sources ({m.sources.length})</summary>
                  <ul>{m.sources.map((s) => <li key={s.title}><span aria-hidden>{KIND_ICON[s.kind] ?? "•"}</span> {s.title}</li>)}</ul>
                </details>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Keep an "Explorer" link only if the answer talks about it (retrieved cards are not all used). */
function isMentioned(s: ChatSource, answer: string, rank: number) {
  const text = answer.toLowerCase();
  const key = s.kind === "party" ? s.label.replace(/^Parti\s+/, "")
    : s.kind === "government" ? s.label.replace(/^Gouvernement\s+/, "")
    : s.kind === "region" || s.kind === "constituency" ? s.label.split(" - ")[0]
    : null;
  if (key === null) return rank === 0;   // generic pages (overview, statistics…) only when they are the best match
  if (s.kind === "party") return new RegExp(`(^|[^\\p{L}])${key.toLowerCase()}([^\\p{L}]|$)`, "u").test(text);
  return text.includes(key.toLowerCase());
}

function dedupe(sources: ChatSource[]) {
  const seen = new Set<string>();
  return sources.filter((s) => (seen.has(s.link!) ? false : (seen.add(s.link!), true)));
}

/* ------------------------------------------------------------------ "thinking" indicator */
function Thinking() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="msg-row bot">
      <span className="msg-avatar" aria-hidden>✦</span>
      <div className="msg-thinking" role="status">
        <span className="dots"><i /><i /><i /></span>
        {slow ? "Je prépare les données, la première question peut prendre une quinzaine de secondes…" : "Je cherche dans les données…"}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ page */
export default function AssistantPage() {
  const { msgs, busy, send, retry, clear } = useAssistant();
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [msgs, busy]);

  // auto-grow the composer
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const submit = (q: string) => {
    if (!q.trim() || busy) return;
    send(q);
    setInput("");
    inputRef.current?.focus();
  };

  const empty = msgs.length === 0 && !busy;

  return (
    <div className="chat-layout">
      <section className="chat" aria-label="Conversation avec l'assistant">
        <div className="chat-scroll" ref={scrollRef}>
          <div className="chat-inner">
            {empty ? (
              <div className="chat-hero">
                <div className="hero-mark" aria-hidden>✦</div>
                <h2>Posez vos questions sur les élections</h2>
                <p className="muted">
                  Pas besoin de connaître la politique : je réponds simplement, à partir des résultats des élections
                  législatives 2011 – 2026 présentés dans ce tableau de bord.
                </p>
                <div className="lang-pills" aria-label="Langues acceptées">
                  <span>Français</span><span>العربية</span><span>الدارجة</span><span>English</span><span>ⵜⴰⵎⴰⵣⵉⵖⵜ</span>
                </div>
                <div className="starter-grid">
                  {STARTERS.map((s) => (
                    <button key={s.q} className="starter" onClick={() => submit(s.q)}>
                      <span className="starter-icon" aria-hidden>{s.icon}</span>
                      <span className="starter-tag">{s.tag}</span>
                      <span className="starter-q" dir="auto">{s.q}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {msgs.map((m) => <Message key={m.id} m={m} onRetry={retry} />)}
                {busy && <Thinking />}
              </>
            )}
          </div>
        </div>

        <form className="composer" onSubmit={(e) => { e.preventDefault(); submit(input); }}>
          <div className="composer-box">
            <textarea ref={inputRef} dir="auto" rows={1} value={input} maxLength={MAX_QUESTION}
                      placeholder="Écrivez votre question, dans la langue de votre choix…"
                      aria-label="Votre question"
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(input); } }} />
            <button type="submit" className="send" disabled={busy || !input.trim()} aria-label="Envoyer">↑</button>
          </div>
          <div className="composer-foot small muted">
            <span><kbd>Entrée</kbd> pour envoyer · <kbd>Maj</kbd> + <kbd>Entrée</kbd> pour aller à la ligne</span>
            <span>
              {input.length > MAX_QUESTION - 100 && <span className="counter">{input.length} / {MAX_QUESTION}</span>}
              {msgs.length > 0 && <button type="button" className="link-btn" onClick={clear} disabled={busy}>Nouvelle conversation</button>}
            </span>
          </div>
        </form>
      </section>

      <aside className="chat-aside">
        <div className="card">
          <h3>Comment ça marche ?</h3>
          <ol className="steps">
            <li><b>Vous posez</b> une question, dans votre langue.</li>
            <li><b>Je cherche</b> les informations utiles dans les données : résultats, régions, circonscriptions, gouvernements.</li>
            <li><b>Je réponds</b> en mots simples, avec des liens vers les graphiques pour aller plus loin.</li>
          </ol>
        </div>
        <div className="card">
          <h3>Idées de questions</h3>
          {TOPICS.map((t) => (
            <div key={t.title} className="topic">
              <div className="topic-title">{t.title}</div>
              {t.items.map((q) => (
                <button key={q} className="topic-q" onClick={() => submit(q)} disabled={busy}>{q}</button>
              ))}
            </div>
          ))}
        </div>
        <div className="card note-card">
          <h3>Bon à savoir</h3>
          <ul>
            <li>Je reste <b>neutre</b> : pas d&apos;opinion politique ni de conseil de vote.</li>
            <li>Les sièges sont des <b>estimations</b> calculées avec la règle légale.</li>
            <li>Je dis <b>ce qui s&apos;est passé</b>, pas pourquoi : les données ne prouvent pas les causes.</li>
            <li>Je peux me tromper : vérifiez les chiffres importants sur les graphiques.</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
