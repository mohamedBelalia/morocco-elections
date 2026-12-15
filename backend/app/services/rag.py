"""Election assistant: a small RAG (retrieval-augmented generation) system over the processed data.

1. Knowledge base: the processed tables are turned into short text "cards" (one per election, party,
   region × election, constituency, government, plus the electoral rules, the statistics and the
   dashboard guide).
2. Retrieval: cards are embedded once with OpenAI embeddings (cached in data/processed/rag_index.npz,
   rebuilt automatically when the data changes); a question retrieves the most similar cards (cosine).
3. Generation: an OpenAI chat model answers in the language of the question, in simple words,
   using only the retrieved cards + a compact national overview that is always included.

The API key is read from the environment (OPENAI_API_KEY, normally set in backend/.env — git-ignored).
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import threading
from pathlib import Path

import numpy as np
import pandas as pd
import yaml

from app.data_store import DataStore

BACKEND = Path(__file__).resolve().parents[2]
GUIDE = BACKEND.parent / "DASHBOARD_GUIDE.md"
RULES = BACKEND / "config" / "electoral_rules.yaml"
TOP_K = 8
MAX_QUESTION = 600

SYSTEM = """You are the assistant of a dashboard about Morocco's legislative elections (2011, 2016, 2021, 2026).
You help people who know nothing about politics or elections.

LANGUAGE (most important rule): always answer in the SAME language and script as the user's last question —
French -> French, English -> English, Modern Standard Arabic -> Arabic, Moroccan Darija (Arabic or Latin letters)
-> simple Darija in the same script, Tamazight -> Tamazight. The DATA below is written in French: translate what you use.
When answering in Arabic or Darija, use the Arabic party names given in the data (e.g. PAM = حزب الأصالة والمعاصرة).

CONTENT:
- Use ONLY the DATA section. Never invent a number, a name or an event. If the answer is not in the DATA, say so
  simply and point to the dashboard page where the user can explore it.
- The data shows WHAT happened, not WHY. For "why" questions, describe what the data shows (where, how much,
  which places changed most) and say clearly that the data cannot prove the causes; do not list speculative reasons.
- Seats are ESTIMATES computed with the legal rule (exact for 2016, 1 seat off in 2021, 2021 rules assumed for 2026):
  say "about" / "estimated" when you give seats.
- Stay neutral: no political opinion, no voting advice, no judgement of parties or people.

STYLE:
- Very simple words, short sentences, friendly tone. Explain any technical word (seat, constituency, turnout,
  coalition, quotient, majority…) in a few words or with a tiny example.
- Round numbers (38.3 %, 1.04 million votes). About 120 words maximum unless more detail is requested. Bullet lists are fine.
- When useful, end with the dashboard page to look at, translated into the answer's language. Pages: Vue d'ensemble
  (overview), Évolution 2011 → 2026 (trends), Régions, Circonscriptions (constituencies), Partis (parties),
  Statistiques, Simulateur de sièges (seat simulator), Gouvernements (governments)."""


class AssistantUnavailable(RuntimeError):
    pass


# ---------------------------------------------------------------------------- formatting helpers
def _pct(v) -> str:
    return "n.d." if v is None or pd.isna(v) else f"{v * 100:.1f} %".replace(".", ",")


def _int(v) -> str:
    return "n.d." if v is None or pd.isna(v) else f"{int(round(v)):,}".replace(",", " ")


def _num(v, d=1) -> str:
    return "n.d." if v is None or pd.isna(v) else f"{v:.{d}f}".replace(".", ",")


def _party_names(store: DataStore) -> dict[str, str]:
    try:
        p = store.table("parties")
        key = "code" if "code" in p.columns else "party"
        out = {}
        for _, r in p.iterrows():
            if isinstance(r.get("name_fr"), str):
                ar = r.get("name_ar")
                out[r[key]] = r["name_fr"] + (f" / {ar}" if isinstance(ar, str) and ar.strip() else "")
        return out
    except Exception:  # noqa: BLE001
        return {}


# ---------------------------------------------------------------------------- knowledge base
def national_overview(store: DataStore) -> str:
    """Compact text of every election, always sent to the model."""
    ns = store.table("national_summary").sort_values("year")
    nr = store.table("national_results")
    names = _party_names(store)
    main = nr.groupby("party")["votes"].sum().sort_values(ascending=False).index[:10]
    lines = ["Sigles des principaux partis : " + "; ".join(f"{p} = {names.get(p, p)}" for p in main) + ".",
             "Résumé national de toutes les élections :"]
    for _, s in ns.iterrows():
        y = int(s["year"])
        top = nr[nr["year"] == y].sort_values("votes", ascending=False).head(8)
        parties = "; ".join(f"{r['party']} {_pct(r['vote_share'])} des voix, {_int(r['seats_all'])} sièges"
                            for _, r in top.iterrows())
        lines.append(f"- {y} : participation {_pct(s['turnout'])}, {_int(s['seats_all'])} sièges, "
                     f"majorité = {_int(s['majority'])}, 1er parti en voix : {s['top_party_votes']}, "
                     f"1er en sièges : {s['top_party_seats']} ({_int(s['top_party_seats_n'])}). {parties}.")
    return "\n".join(lines)


def build_documents(store: DataStore) -> list[dict]:
    names = _party_names(store)
    docs: list[dict] = []

    def add(kind: str, title: str, text: str, link: str | None = None):
        docs.append({"id": f"{kind}:{title}", "kind": kind, "title": title, "text": f"{title}\n{text}",
                     "link": link or PAGE_OF_KIND.get(kind), "label": _label(kind, title)})

    ns = store.table("national_summary").set_index("year")
    nr = store.table("national_results")
    for y, s in ns.iterrows():
        r = nr[nr["year"] == y].sort_values("votes", ascending=False)
        rows = "\n".join(
            f"- {p['party']} ({names.get(p['party'], p['party'])}) : {_int(p['votes'])} voix ({_pct(p['vote_share'])}), "
            f"{_int(p['seats_all'])} sièges au total dont {_int(p['seats'])} locaux, en tête dans {_int(p['wins'])} circonscriptions"
            + (f", évolution {_num(p['delta_share_pp'])} points de voix" if pd.notna(p["delta_share_pp"]) else "")
            for _, p in r.iterrows() if p["votes"] > 0)
        add("election", f"Élection législative {y} : résultats nationaux",
            f"Inscrits {_int(s['registered'])}{' (estimés)' if s['registered_estimated'] else ''}, votants {_int(s['voters'])}, "
            f"participation {_pct(s['turnout'])}, bulletins nuls {_pct(s['null_rate'])}, voix valables {_int(s['valid_votes'])}. "
            f"Sièges : {_int(s['seats_all'])} (dont {_int(s['seats_local'])} locaux), majorité {_int(s['majority'])}. "
            f"Nombre effectif de partis {_num(s['enp_votes'])}, indice de Gallagher {_num(s['gallagher'])}, "
            f"volatilité Pedersen {_num(s['pedersen'])}, circonscriptions ayant changé de parti en tête : {_int(s['flipped'])}.\n{rows}")

    govs = store.table("governments")
    gp = store.table("government_parties")
    for party, g in nr.groupby("party"):
        if g["votes"].sum() <= 0:
            continue
        hist = "; ".join(f"{int(r['year'])} : {_pct(r['vote_share'])} des voix, {_int(r['seats_all'])} sièges, "
                         f"rang {_int(r['rank'])}" for _, r in g.sort_values("year").iterrows())
        gov = gp[gp["party"] == party].merge(govs[["gov_id", "name", "start", "end"]], on="gov_id")
        govtxt = "; ".join(f"{r['name']} ({r['start'][:4]}–{str(r['end'])[:4] if pd.notna(r['end']) else 'en cours'}) : "
                           f"{_int(r['ministers'])} ministres" for _, r in gov.iterrows()) or "aucune participation au gouvernement dans les données"
        add("party", f"Parti {party} — {names.get(party, party)}", f"Résultats : {hist}.\nGouvernements : {govtxt}.",
            link=f"/parties?party={party}")

    rs = store.table("region_summary")
    rr = store.table("region_results")
    for (y, reg), s in rs.set_index(["year", "region"]).iterrows():
        top = rr[(rr["year"] == y) & (rr["region"] == reg)].sort_values("votes", ascending=False).head(6)
        parties = ", ".join(f"{r['party']} {_pct(r['vote_share'])} ({_int(r['seats'])} sièges locaux)" for _, r in top.iterrows())
        add("region", f"Région {reg} — élection {y}",
            f"{_int(s['n_constituencies'])} circonscriptions, {_int(s['seats_total'])} sièges locaux, participation {_pct(s['turnout'])}"
            + (f" (évolution {_num(s['turnout_delta_pp'])} points)" if pd.notna(s["turnout_delta_pp"]) else "")
            + f". Parti en tête : {s['leader']} ({_pct(s['leader_share'])}). Partis : {parties}.")

    cs = store.table("constituency_summary")
    for cid, g in cs.groupby("circ_id"):
        g = g.sort_values("year")
        first = g.iloc[-1]
        years = "\n".join(
            f"- {int(r['year'])} : {_int(r['seats_total'])} sièges, participation {_pct(r['turnout'])}, "
            f"1er {r['winner']} ({_pct(r['winner_share'])}), 2e {r['runner_up']} ({_pct(r['runner_up_share'])}), "
            f"écart {_num(r['margin_pp'])} points ({_int(r['margin_votes'])} voix), élus estimés : {r['seat_split']}"
            + (", a changé de parti en tête" if r["flipped"] is True or r["flipped"] == "True" else "")
            for _, r in g.iterrows())
        add("constituency", f"Circonscription {first['circonscription']} (province {first['province']}, région {first['region']})", years,
            link=f"/constituencies?circ={cid}")

    for _, g in govs.iterrows():
        members = gp[gp["gov_id"] == g["gov_id"]]
        mem = ", ".join(f"{'SAP (ministres sans étiquette politique)' if r['party'] == 'SAP' else r['party']} ({_int(r['ministers'])} ministres)" for _, r in members.iterrows())
        add("government", f"Gouvernement {g['name']}",
            f"Du {g['start']} au {g['end'] if pd.notna(g['end']) else 'aujourd’hui'}, issu des élections de {int(g['election_year'])}. "
            f"Parti du Chef du gouvernement : {g['head_party']}. {_int(g['n_ministers'])} ministres dont {_int(g['n_women'])} femmes, "
            f"{_int(g['technocrats'])} sans étiquette. Coalition : {mem}. Sièges de la coalition : {_int(g['coalition_seats'])} "
            f"({_pct(g['coalition_seat_share'])}).", link=f"/governments?gov={int(g['gov_id'])}")

    vol = store.table("volatility")
    add("trend", "Volatilité électorale (Pedersen) entre élections",
        "; ".join(f"{int(r['year_from'])}→{int(r['year_to'])} : {_num(r['pedersen'])}" for _, r in vol.iterrows())
        + ". 0 = aucun changement de vote, 100 = changement total.")

    if RULES.exists():
        add("rules", "Règles électorales : quotient, seuil, nombre de sièges par élection",
            RULES.read_text(encoding="utf-8")[:3000])

    from app.services import statistics
    for y in ns.index:
        add("statistics", f"Statistiques descriptives sur les 92 circonscriptions — {int(y)}", statistics.summary_text(store, int(y)))

    if GUIDE.exists():
        for title, body in _split_markdown(GUIDE.read_text(encoding="utf-8")):
            add("guide", f"Guide du tableau de bord — {title}", body)
    return docs


PAGE_OF_KIND = {"election": "/", "region": "/regions", "trend": "/trends", "statistics": "/stats",
                "rules": "/simulator", "party": "/parties", "constituency": "/constituencies", "government": "/governments"}


def _label(kind: str, title: str) -> str:
    if kind == "party":
        return title.split(" — ")[0]
    if kind == "constituency":
        return title.split(" (")[0].replace("Circonscription ", "")
    if kind == "region":
        return title.split(" — ")[0].replace("Région ", "")
    if kind == "guide":
        return title.split(" — ", 1)[-1]
    return {"election": "Vue d'ensemble", "trend": "Évolution", "statistics": "Statistiques",
            "rules": "Simulateur de sièges"}.get(kind, title)


def _split_markdown(md: str, max_chars: int = 2200) -> list[tuple[str, str]]:
    out, title, buf = [], "Introduction", []
    for line in md.splitlines():
        m = re.match(r"^#{2,4}\s+(.*)", line)
        if m:
            if "".join(buf).strip():
                out.append((title, "\n".join(buf)))
            title, buf = m.group(1).strip(), []
        else:
            buf.append(line)
    if "".join(buf).strip():
        out.append((title, "\n".join(buf)))
    chunks = []
    for t, b in out:
        if t.lower().startswith(("sommaire", "contents")):
            continue
        for i in range(0, len(b), max_chars):
            chunks.append((t, b[i:i + max_chars]))
    return chunks


# ---------------------------------------------------------------------------- the assistant
class Assistant:
    def __init__(self, store: DataStore):
        self.store = store
        self._lock = threading.Lock()
        self._index: tuple[str, list[dict], np.ndarray] | None = None
        self._client = None
        self._docs: tuple[tuple, list[dict]] | None = None

    # -- OpenAI client (key from env / backend/.env)
    def client(self):
        if self._client is None:
            try:
                from dotenv import load_dotenv
                load_dotenv(BACKEND / ".env")
            except ImportError:
                pass
            key = os.getenv("OPENAI_API_KEY")
            if not key:
                raise AssistantUnavailable("Assistant indisponible : OPENAI_API_KEY n'est pas défini dans backend/.env.")
            from openai import OpenAI
            self._client = OpenAI(api_key=key, timeout=60)
        return self._client

    @staticmethod
    def chat_model() -> str:
        return os.getenv("OPENAI_CHAT_MODEL", "gpt-5.4-mini")

    @staticmethod
    def embed_model() -> str:
        return os.getenv("OPENAI_EMBED_MODEL", "text-embedding-3-small")

    def _embed(self, texts: list[str]) -> np.ndarray:
        vecs = []
        for i in range(0, len(texts), 96):
            resp = self.client().embeddings.create(model=self.embed_model(), input=texts[i:i + 96])
            vecs.extend(d.embedding for d in resp.data)
        m = np.asarray(vecs, dtype=np.float32)
        return m / np.linalg.norm(m, axis=1, keepdims=True)

    def _documents(self) -> list[dict]:
        """Cards are rebuilt only when the pipeline output (manifest) or the guide changes."""
        stamp = (self.store.dir / "manifest.json").stat().st_mtime, GUIDE.stat().st_mtime if GUIDE.exists() else 0
        if self._docs is None or self._docs[0] != stamp:
            self._docs = (stamp, build_documents(self.store))
        return self._docs[1]

    def index(self) -> tuple[list[dict], np.ndarray]:
        docs = self._documents()
        digest = hashlib.sha256((self.embed_model() + "".join(d["text"] for d in docs)).encode()).hexdigest()
        if self._index and self._index[0] == digest:
            return self._index[1], self._index[2]
        with self._lock:
            if self._index and self._index[0] == digest:
                return self._index[1], self._index[2]
            cache = self.store.dir / "rag_index.npz"
            vecs = None
            if cache.exists():
                z = np.load(cache, allow_pickle=False)
                if str(z["digest"]) == digest:
                    vecs = z["vectors"]
            if vecs is None:
                vecs = self._embed([d["text"] for d in docs])
                np.savez_compressed(cache, digest=np.array(digest), vectors=vecs)
            self._index = (digest, docs, vecs)
            return docs, vecs

    def _complete(self, messages: list[dict]):
        model = self.chat_model()
        kwargs: dict = {"model": model, "messages": messages, "max_completion_tokens": 900}
        if model.startswith(("gpt-5", "o")):
            kwargs["reasoning_effort"] = "low"
        else:
            kwargs["temperature"] = 0.2
        try:
            return self.client().chat.completions.create(**kwargs)
        except Exception as exc:  # retry without optional parameters a model may not support
            if type(exc).__name__ != "BadRequestError":
                raise
            kwargs.pop("reasoning_effort", None)
            kwargs.pop("temperature", None)
            return self.client().chat.completions.create(**kwargs)

    def retrieve(self, query: str, k: int = TOP_K) -> list[dict]:
        docs, vecs = self.index()
        q = self._embed([query])[0]
        scores = vecs @ q
        best = np.argsort(-scores)[:k]
        return [{**docs[i], "score": float(scores[i])} for i in best]

    def ask(self, question: str, history: list[dict] | None = None) -> dict:
        question = (question or "").strip()
        if not question:
            raise ValueError("question is empty")
        if len(question) > MAX_QUESTION:
            raise ValueError(f"question is too long (max {MAX_QUESTION} characters)")
        history = [h for h in (history or []) if h.get("role") in ("user", "assistant") and isinstance(h.get("content"), str)][-6:]

        prev_user = " ".join(h["content"] for h in history if h["role"] == "user")[-400:]
        hits = self.retrieve(f"{prev_user} {question}".strip())
        context = national_overview(self.store) + "\n\n" + "\n\n".join(f"[{h['title']}]\n{h['text']}" for h in hits)

        messages = [{"role": "system", "content": SYSTEM},
                    {"role": "system", "content": f"DONNÉES (seule source autorisée) :\n{context}"}]
        messages += [{"role": h["role"], "content": h["content"][:2000]} for h in history]
        messages.append({"role": "user", "content": question})

        messages[-1]["content"] += "\n\n(Answer in the same language and script as this question.)"
        resp = self._complete(messages)
        answer = (resp.choices[0].message.content or "").strip()
        return {"answer": answer,
                "sources": [{"kind": h["kind"], "title": h["title"], "label": h.get("label") or h["title"], "link": h.get("link"),
                     "score": round(h["score"], 3)} for h in hits[:5]],
                "model": self.chat_model()}


_assistants: dict[int, Assistant] = {}


def assistant_for(store: DataStore) -> Assistant:
    a = _assistants.get(id(store))
    if a is None:
        a = _assistants[id(store)] = Assistant(store)
    return a
