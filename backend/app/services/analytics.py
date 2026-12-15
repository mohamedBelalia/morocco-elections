"""Query layer: turns processed tables into JSON-ready dictionaries for the API."""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from app.data_store import DataStore
from pipeline import config as pconfig
from pipeline.steps.s3_seats import allocate
from pipeline.steps.s5_metrics import enp, gallagher
from pipeline.utils import normalize_text


class NotFound(Exception):
    """Requested constituency / party / table does not exist."""


# --------------------------------------------------------------------------- helpers
def clean(value):
    """Convert numpy / NaN values into plain JSON types."""
    if isinstance(value, dict):
        return {k: clean(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [clean(v) for v in value]
    if isinstance(value, (np.bool_,)):
        return bool(value)
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating, float)):
        return None if math.isnan(value) else float(value)
    if value is pd.NA or value is pd.NaT:
        return None
    return value


def records(df: pd.DataFrame) -> list[dict]:
    return clean(df.to_dict("records"))


def resolve_year(store: DataStore, year) -> int:
    years = store.years()
    try:
        y = int(year)
    except (TypeError, ValueError):
        return years[-1]
    if y not in years:
        raise ValueError(f"Year {y} not available. Available: {years}")
    return y


def previous_year(store: DataStore, year: int) -> int | None:
    years = [y for y in store.years() if y < year]
    return years[-1] if years else None


def rule_label(year: int, list_type: str = "local") -> str | None:
    r = pconfig.rule(year, list_type)
    if not r:
        return None
    base = "inscrits" if r.get("quota") == "registered" else "suffrages exprimés"
    thr = r.get("threshold") or 0
    return f"Plus fort reste, quotient calculé sur les {base}" + (f", seuil {thr * 100:.0f} %" if thr else ", sans seuil")


# --------------------------------------------------------------------------- meta
def meta(store: DataStore) -> dict:
    cs = store.table("constituency_summary")
    m = store.manifest
    rules = pconfig.electoral_rules()
    years = store.years()
    return clean({
        "generated_at": m.get("generated_at"),
        "attribution": m.get("attribution"),
        "files": m.get("files", []),
        "years": years,
        "latest_year": years[-1],
        "regions": sorted(cs["region"].dropna().unique().tolist()),
        "parties": records(store.table("parties").drop(columns=["raw_codes"])),
        "other_color": pconfig.parties().get("other_color", "#9c9c9c"),
        "rules": {str(y): {"local": rule_label(y), "assumption": (rules["elections"].get(y) or {}).get("assumption")}
                  for y in years},
        "simulator": rules.get("simulator", {}),
    })


# --------------------------------------------------------------------------- national
def national(store: DataStore, year: int) -> dict:
    nat = store.table("national_results")
    summ = store.table("national_summary").set_index("year")
    prev = previous_year(store, year)
    return clean({
        "year": year,
        "previous_year": prev,
        "summary": {"year": year, **summ.loc[year].to_dict()},
        "previous_summary": ({"year": prev, **summ.loc[prev].to_dict()} if prev else None),
        "parties": records(nat[nat["year"] == year].sort_values(["seats_all", "votes"], ascending=False)),
        "rule": rule_label(year),
    })


def trends(store: DataStore) -> dict:
    nat = store.table("national_results")
    return clean({
        "summary": records(store.table("national_summary")),
        "parties": records(nat[["year", "party", "votes", "vote_share", "seats", "seat_share", "seats_all",
                                "seat_share_all", "wins"]]),
        "volatility": records(store.table("volatility")),
        "transitions": records(store.table("transitions")),
    })


# --------------------------------------------------------------------------- regions
def regions(store: DataStore, year: int) -> dict:
    rr = store.table("region_results")
    rs = store.table("region_summary")
    return clean({"year": year,
                  "summary": records(rs[rs["year"] == year].sort_values("region")),
                  "results": records(rr[rr["year"] == year].sort_values(["region", "votes"], ascending=[True, False]))})


# --------------------------------------------------------------------------- constituencies
def constituencies(store: DataStore, year: int, region: str | None = None, q: str | None = None,
                   party: str | None = None, flipped: bool = False) -> dict:
    cs = store.table("constituency_summary")
    cs = cs[cs["year"] == year]
    if region:
        cs = cs[cs["region"] == region]
    if q:
        key = normalize_text(q)
        cs = cs[cs["circonscription"].map(normalize_text).str.contains(key, regex=False)
                | cs["province"].map(normalize_text).str.contains(key, regex=False)]
    if party:
        r = store.table("results")
        won = r[(r["year"] == year) & (r["list_type"] == "local") & (r["party"] == party) & (r["seats"] > 0)]["circ_id"]
        cs = cs[cs["circ_id"].isin(set(won)) | (cs["winner"] == party)]
    if flipped:
        cs = cs[cs["flipped"] == True]  # noqa: E712
    return clean({"year": year, "count": len(cs), "items": records(cs)})


def constituency_detail(store: DataStore, circ_id: str) -> dict:
    cs = store.table("constituency_summary")
    res = store.table("results")
    rows = cs[cs["circ_id"] == circ_id]
    if rows.empty:
        raise NotFound(f"constituency '{circ_id}'")
    r = res[(res["circ_id"] == circ_id) & (res["list_type"] == "local")].copy()
    r["vote_share"] = r["votes"] / r.groupby("year")["votes"].transform("sum")
    last = rows.sort_values("year").iloc[-1]
    return clean({"circ_id": circ_id,
                  "name": last["circonscription"],
                  "region": last["region"],
                  "province": last["province"],
                  "by_year": records(rows.sort_values("year")),
                  "results": records(r.sort_values(["year", "votes"], ascending=[True, False])
                                     [["year", "party", "votes", "vote_share", "seats"]])})


# --------------------------------------------------------------------------- parties
def party_profile(store: DataStore, code: str, year: int) -> dict:
    nat = store.table("national_results")
    if code not in set(nat["party"]):
        raise NotFound(f"party '{code}'")
    res = store.table("results")
    r = res[(res["year"] == year) & (res["list_type"] == "local")].copy()
    r["vote_share"] = r["votes"] / r.groupby("circ_id")["votes"].transform("sum")
    names = store.table("constituency_summary")
    names = names[names["year"] == year].set_index("circ_id")
    mine = r[r["party"] == code].sort_values("vote_share", ascending=False)
    mine = mine.assign(circonscription=mine["circ_id"].map(names["circonscription"]))
    cols = ["circ_id", "circonscription", "region", "votes", "vote_share", "seats"]
    rr = store.table("region_results")
    cs = names.reset_index()
    gp = store.table("government_parties")
    govs = store.table("governments")
    in_gov = gp[gp["party"] == code].merge(govs[["gov_id", "name", "start", "end", "head_party"]], on="gov_id")
    return clean({
        "code": code,
        "year": year,
        "history": records(nat[nat["party"] == code].sort_values("year")),
        "strongholds": records(mine.head(10)[cols]),
        "weakest": records(mine.tail(5)[cols].iloc[::-1]),
        "regions": records(rr[(rr["year"] == year) & (rr["party"] == code)].sort_values("vote_share", ascending=False)),
        "constituencies_contested": int(len(mine)),
        "constituencies_won": int((cs["winner"] == code).sum()),
        "gained": records(cs[(cs["winner"] == code) & cs["flipped"]][["circ_id", "circonscription", "region", "prev_winner"]]),
        "lost": records(cs[(cs["prev_winner"] == code) & cs["flipped"]][["circ_id", "circonscription", "region", "winner"]]),
        "governments": records(in_gov[["gov_id", "name", "start", "end", "head_party", "ministers", "women"]]),
    })


# --------------------------------------------------------------------------- governments
def governments(store: DataStore) -> dict:
    g = store.table("governments")
    gp = store.table("government_parties")
    return clean({"governments": records(g), "parties": records(gp)})


# --------------------------------------------------------------------------- seat simulator
def simulate(store: DataStore, year: int, quota: str, threshold: float) -> dict:
    """Re-allocate the LOCAL seats of `year` with another rule and compare with the legal rule."""
    if quota not in ("valid", "registered"):
        raise ValueError("quota must be 'valid' or 'registered'")
    if not 0 <= threshold < 0.5:
        raise ValueError("threshold must be between 0 and 0.5")
    res = store.table("results")
    cons = store.table("constituencies")
    r = res[(res["year"] == year) & (res["list_type"] == "local")]
    c = cons[(cons["year"] == year) & (cons["list_type"] == "local")].set_index("circ_id")
    sim_rows = []
    changed = 0
    for circ, g in r.groupby("circ_id"):
        alloc = allocate(dict(zip(g["party"], g["votes"])), int(c.at[circ, "seats_total"]), quota, threshold,
                         c.at[circ, "registered"])
        sims = g["party"].map(alloc)
        changed += int((sims.values != g["seats"].values).any())
        sim_rows.append(pd.DataFrame({"party": g["party"].values, "seats_sim": sims.values}))
    sim = pd.concat(sim_rows).groupby("party")["seats_sim"].sum()
    base = r.groupby("party").agg(votes=("votes", "sum"), seats=("seats", "sum"))
    out = base.join(sim).fillna(0)
    out["vote_share"] = out["votes"] / out["votes"].sum()
    out["seat_share"] = out["seats"] / out["seats"].sum()
    out["seat_share_sim"] = out["seats_sim"] / out["seats_sim"].sum()
    out["delta"] = out["seats_sim"] - out["seats"]
    # indices use every list (also those without a seat), like national_summary
    indices = {
        "enp_seats": enp(out["seat_share"]), "enp_seats_sim": enp(out["seat_share_sim"]),
        "gallagher": gallagher(out["vote_share"], out["seat_share"]),
        "gallagher_sim": gallagher(out["vote_share"], out["seat_share_sim"]),
        "parties_with_seats": int((out["seats"] > 0).sum()),
        "parties_with_seats_sim": int((out["seats_sim"] > 0).sum()),
    }
    out = out[(out["seats"] > 0) | (out["seats_sim"] > 0)].sort_values(["seats_sim", "votes"], ascending=False)
    legal = pconfig.rule(year, "local") or {}
    return clean({
        "year": year,
        "rule": {"quota": quota, "threshold": threshold},
        "legal_rule": {"quota": legal.get("quota"), "threshold": legal.get("threshold", 0), "label": rule_label(year)},
        "parties": records(out.reset_index()),
        "constituencies_changed": changed,
        "n_constituencies": int(r["circ_id"].nunique()),
        "indices": indices,
    })


# --------------------------------------------------------------------------- quality
def quality(store: DataStore) -> dict:
    return clean({"manifest": store.manifest, "report": store.report})
