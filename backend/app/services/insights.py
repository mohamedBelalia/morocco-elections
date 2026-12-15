"""Rule-based interpretation: turns the indicators into plain-language findings (French).

Each insight = {"id", "title", "text", "tone", "link"} with tone in {"neutral", "up", "down", "alert"}
and `link` an optional dashboard route where the finding can be explored.
Thresholds are documented constants so they are easy to discuss / change.
"""
from __future__ import annotations

import pandas as pd

from app.data_store import DataStore
from app.services.analytics import clean, previous_year, simulate
from pipeline import config as pconfig

GALLAGHER_HIGH = 5.0      # above ~5 pts the seat distribution clearly favours big parties
PEDERSEN_HIGH = 20.0      # above ~20 pts the party system is considered highly volatile
MARGIN_TIGHT = 2.0        # pp gap between 1st and 2nd -> "very competitive" constituency
NULL_HIGH = 0.10          # more than 10 % blank / spoilt ballots is unusually high


def _num(x, digits=1, sign=False):
    """French decimal comma: 12.5 -> '12,5'."""
    return f"{x:{'+' if sign else ''}.{digits}f}".replace(".", ",")


def _pct(x, digits=1):
    return "n/d" if x is None or pd.isna(x) else f"{_num(x * 100, digits)} %"


def _pp(x):
    return "n/d" if x is None or pd.isna(x) else f"{_num(x, sign=True)} pts"


def _plural(n, word):
    n = int(n)
    return f"{n} {word}{'s' if abs(n) > 1 else ''}"


def _seats(n):
    return _plural(n, "siège")


def _votes(n):
    return f"{int(n):,}".replace(",", "\u202f") + f" voix"


def build(store: DataStore, year: int) -> list[dict]:
    out: list[dict] = []
    nat = store.table("national_results")
    summ = store.table("national_summary").set_index("year")
    cs = store.table("constituency_summary")
    prev = previous_year(store, year)
    n = nat[nat["year"] == year].sort_values(["seats_all", "votes"], ascending=False)
    s = summ.loc[year]
    est = " (estimés)"
    # the 2011 file has no national list: seat changes from 2011 compare local seats only
    same_chamber = bool(prev) and summ.loc[prev, "seats_all"] == s["seats_all"]
    dseats, dlabel = ("delta_seats_all", "sièges") if same_chamber else ("delta_seats", "sièges locaux")

    # 1. winner and the majority
    w = n.iloc[0]
    second = n.iloc[1]
    txt = (f"{w['party']} arrive en tête avec {_seats(w['seats_all'])}{est} sur {int(s['seats_all'])} "
           f"et {_pct(w['vote_share'])} des voix des listes locales")
    if prev and pd.notna(w.get(dseats)):
        txt += f" ({int(w[dseats]):+d} {dlabel} par rapport à {prev})"
    missing = int(s["majority"] - w["seats_all"])
    txt += (f". La majorité absolue étant de {int(s['majority'])} sièges, il lui en manque {missing} : "
            f"une coalition est nécessaire." if missing > 0 else ".")
    txt += f" {second['party']} suit avec {_seats(second['seats_all'])}."
    out.append({"id": "winner", "title": "Parti arrivé en tête", "text": txt, "tone": "neutral", "link": "/"})

    # 2. biggest gain / loss
    if prev and n["delta_share_pp"].notna().any():
        g = n.loc[n["delta_share_pp"].idxmax()]
        lo = n.loc[n["delta_share_pp"].idxmin()]
        out.append({"id": "gainer", "title": "Plus forte progression",
                    "text": (f"{g['party']} gagne {_num(abs(g['delta_share_pp']))} pts de part des voix depuis {prev} "
                             f"({int(g[dseats]):+d} {dlabel})."),
                    "tone": "up", "link": f"/parties?party={g['party']}"})
        out.append({"id": "loser", "title": "Plus fort recul",
                    "text": (f"{lo['party']} perd {_num(abs(lo['delta_share_pp']))} pts de part des voix depuis {prev} "
                             f"({int(lo[dseats]):+d} {dlabel})."),
                    "tone": "down", "link": f"/parties?party={lo['party']}"})

    # 3. turnout (+ blank/spoilt ballots when published)
    if pd.notna(s["turnout"]):
        txt = f"Participation de {_pct(s['turnout'])}"
        if prev and pd.notna(summ.loc[prev, "turnout"]):
            txt += f" ({_pp((s['turnout'] - summ.loc[prev, 'turnout']) * 100)} par rapport à {prev})"
        rs = store.table("region_summary")
        rs = rs[(rs["year"] == year) & rs["turnout"].notna()]
        if len(rs) > 1:
            hi, lo = rs.loc[rs["turnout"].idxmax()], rs.loc[rs["turnout"].idxmin()]
            txt += (f". Région la plus mobilisée : {hi['region']} ({_pct(hi['turnout'])}), "
                    f"la moins mobilisée : {lo['region']} ({_pct(lo['turnout'])})")
        txt += "."
        if s["registered_estimated"]:
            txt += " Inscrits non publiés : taux pondéré à partir des taux par circonscription."
        tone = "neutral"
        if pd.notna(s.get("null_rate")) and s["null_rate"] > NULL_HIGH:
            txt += f" Fait marquant : {_pct(s['null_rate'])} des votants ont déposé un bulletin blanc ou nul."
            tone = "alert"
        out.append({"id": "turnout", "title": "Mobilisation", "text": txt, "tone": tone, "link": "/regions"})

    # 4. disproportionality: seat bonus of the first party
    bonus = (w["seat_share"] - w["vote_share"]) * 100
    txt = (f"Sur les listes locales, {w['party']} obtient {_pct(w['seat_share'])} des sièges pour "
           f"{_pct(w['vote_share'])} des voix (prime de {_num(bonus, sign=True)} pts). "
           f"Indice de Gallagher : {_num(s['gallagher'])}")
    txt += (" — le mode de scrutin amplifie le poids des grands partis." if s["gallagher"] > GALLAGHER_HIGH
            else " — la répartition des sièges reste proche de celle des voix.")
    txt += f" Nombre effectif de partis : {_num(s['enp_votes'])} en voix, {_num(s['enp_seats'])} en sièges."
    out.append({"id": "fragmentation", "title": "Fragmentation et représentativité", "text": txt,
                "tone": "alert" if s["gallagher"] > GALLAGHER_HIGH else "neutral", "link": "/simulator"})

    # 5. what the electoral rule changes (simulator)
    legal = pconfig.rule(year, "local") or {}
    alt = {"quota": "valid", "threshold": 0.03} if legal.get("quota") == "registered" \
        else {"quota": "registered", "threshold": 0.0}
    sim = simulate(store, year, alt["quota"], alt["threshold"])
    moved = [p for p in sim["parties"] if p["delta"]]
    if moved:
        top = max(moved, key=lambda p: abs(p["delta"]))
        alt_label = ("quotient sur les exprimés et seuil de 3 % (règle d'avant 2021)" if alt["quota"] == "valid"
                     else "quotient sur les inscrits sans seuil (règle de 2021)")
        out.append({"id": "rule", "title": "Effet du mode de scrutin",
                    "text": (f"Avec un {alt_label}, {top['party']} aurait obtenu {_seats(top['seats_sim'])} locaux "
                             f"au lieu de {int(top['seats'])}. "
                             + (f"{sim['indices']['parties_with_seats_sim']} partis seraient représentés au lieu de "
                                f"{sim['indices']['parties_with_seats']}. "
                                if sim['indices']['parties_with_seats_sim'] != sim['indices']['parties_with_seats'] else "")
                             + f"La répartition changerait dans {sim['constituencies_changed']} circonscriptions sur "
                             f"{sim['n_constituencies']}."),
                    "tone": "neutral", "link": f"/simulator?quota={alt['quota']}&threshold={alt['threshold']}"})

    # 6. volatility and flips
    vol = store.table("volatility")
    v = vol[vol["year_to"] == year]
    if len(v):
        p = float(v.iloc[0]["pedersen"])
        txt = (f"Indice de Pedersen {_num(p)} entre {int(v.iloc[0]['year_from'])} et {year} : "
               + ("forte recomposition du paysage partisan." if p > PEDERSEN_HIGH
                  else "le paysage partisan reste relativement stable."))
        tr = store.table("transitions")
        tr = tr[(tr["year"] == year) & (tr["from_party"] != tr["to_party"])]
        if pd.notna(s.get("flipped")):
            txt += f" {int(s['flipped'])} circonscriptions sur {int(s['n_constituencies'])} changent de parti en tête"
            if len(tr):
                t0 = tr.iloc[0]
                txt += f", dont {int(t0['n'])} passées de {t0['from_party']} à {t0['to_party']}"
            txt += "."
        out.append({"id": "volatility", "title": "Volatilité électorale", "text": txt,
                    "tone": "alert" if p > PEDERSEN_HIGH else "neutral", "link": "/constituencies?flipped=1"})

    # 7. competitiveness
    c = cs[(cs["year"] == year) & cs["margin_pp"].notna()]
    if len(c):
        tight = c[c["margin_pp"] < MARGIN_TIGHT]
        closest = c.loc[c["margin_pp"].idxmin()]
        safest = c.loc[c["margin_pp"].idxmax()]
        out.append({"id": "competition", "title": "Compétitivité locale",
                    "text": (f"{len(tight)} circonscription(s) se jouent à moins de {MARGIN_TIGHT:.0f} points entre les "
                             f"deux premières listes. La plus serrée : {closest['circonscription']} "
                             f"({closest['winner']} devant {closest['runner_up']}, {_votes(closest['margin_votes'])} d'écart). "
                             f"La plus nette : {safest['circonscription']} ({safest['winner']}, "
                             f"+{_num(safest['margin_pp'])} pts)."),
                    "tone": "neutral", "link": "/constituencies"})

    # 8. government formed after this election
    govs = store.table("governments")
    gp = store.table("government_parties")
    gs = govs[govs["election_year"] == year].sort_values("start")
    if len(gs):
        g0 = gs.iloc[0]
        parties = gp[(gp["gov_id"] == g0["gov_id"]) & (gp["party"] != "SAP")]
        txt = (f"Le gouvernement {g0['name']} ({g0['start'][:4]}) est dirigé par {g0['head_party']}"
               + (", 1er parti en sièges" if g0["head_party_rank"] == 1 else "")
               + f". Coalition : {', '.join(parties['party'])}, soit {_seats(g0['coalition_seats'])}{est} "
               f"({_pct(g0['coalition_seat_share'])} de la Chambre). {int(g0['n_ministers'])} ministres dont "
               f"{_plural(g0['n_women'], 'femme')} et {int(g0['technocrats'])} sans appartenance politique.")
        if len(gs) > 1:
            txt += f" La législature a connu {len(gs)} gouvernements successifs."
        out.append({"id": "government", "title": "Gouvernement issu du scrutin", "text": txt,
                    "tone": "neutral", "link": "/governments"})
    return clean(out)
