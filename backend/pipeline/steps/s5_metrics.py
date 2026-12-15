"""STEP 5 — FEATURE ENGINEERING: political-science indicators computed once, served by the API.

Scope: unless stated otherwise, indicators use the LOCAL lists (92 constituencies,
305 seats) — the only lists present in all four elections, so years are comparable.
`seats_all` adds the national (2016) / regional (2021, 2026) lists: the whole Chamber.

Indicators
----------
turnout            voters / registered (registered estimated when not published)
vote_share         party votes / valid votes
seat_share         party seats / seats
ENP                effective number of parties, Laakso–Taagepera: 1 / Σ pᵢ²
Gallagher index    disproportionality: sqrt(½ Σ (vote_shareᵢ − seat_shareᵢ)²)  (in % points)
Pedersen index     electoral volatility between two elections: ½ Σ |Δ vote_shareᵢ|  (in % points)
margin             gap (pp) between the 1st and 2nd list of a constituency
flip               the list in first place changed since the previous election
"""
from __future__ import annotations

import numpy as np
import pandas as pd

COMPETITIVE_PP = 5.0     # margin under which a constituency is "competitive"


def enp(shares: pd.Series) -> float:
    s = shares.dropna()
    s = s[s > 0]
    return float(1 / (s ** 2).sum()) if len(s) else np.nan


def gallagher(vote_share: pd.Series, seat_share: pd.Series) -> float:
    diff = (vote_share.fillna(0) - seat_share.fillna(0)) * 100
    return float(np.sqrt(0.5 * (diff ** 2).sum()))


def pedersen(a: pd.Series, b: pd.Series) -> float:
    both = pd.concat([a, b], axis=1).fillna(0)
    return float(0.5 * (both.iloc[:, 1] - both.iloc[:, 0]).abs().sum() * 100)


def _div(a, b):
    a, b = np.asarray(a, dtype=float), np.asarray(b, dtype=float)
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where((b > 0) & ~np.isnan(b), a / b, np.nan)


def _prev_year_map(years) -> dict[int, int]:
    ys = sorted(int(y) for y in years)
    return {b: a for a, b in zip(ys, ys[1:])}


# --------------------------------------------------------------------------- national
def national_results(results: pd.DataFrame) -> pd.DataFrame:
    local = results[results["list_type"] == "local"]
    upper = results[results["list_type"] != "local"]
    nat = local.groupby(["year", "party"], as_index=False).agg(votes=("votes", "sum"), seats=("seats", "sum"),
                                                               lists=("circ_id", "nunique"))
    allseats = results.groupby(["year", "party"])["seats"].sum().rename("seats_all")
    up = upper.groupby(["year", "party"])["votes"].sum().rename("votes_upper")
    nat = nat.merge(allseats.reset_index(), on=["year", "party"], how="outer")
    nat = nat.merge(up.reset_index(), on=["year", "party"], how="left")
    nat[["votes", "seats", "lists"]] = nat[["votes", "seats", "lists"]].fillna(0)

    # constituencies where the party came first
    first = local.sort_values("votes", ascending=False).drop_duplicates(["year", "circ_id"])
    wins = first.groupby(["year", "party"]).size().rename("wins")
    nat = nat.merge(wins.reset_index(), on=["year", "party"], how="left").fillna({"wins": 0})

    g = nat.groupby("year")
    nat["vote_share"] = _div(nat["votes"], g["votes"].transform("sum"))
    nat["seat_share"] = _div(nat["seats"], g["seats"].transform("sum"))
    nat["seat_share_all"] = _div(nat["seats_all"], g["seats_all"].transform("sum"))
    nat["upper_share"] = _div(nat["votes_upper"], g["votes_upper"].transform("sum"))
    nat["rank"] = g["votes"].rank(ascending=False, method="min").astype(int)

    prev = _prev_year_map(nat["year"].unique())
    p = nat[["year", "party", "vote_share", "seats", "seats_all"]].copy()
    p["year"] = p["year"].map({v: k for k, v in prev.items()})
    p = p.dropna(subset=["year"]).astype({"year": int})
    nat = nat.merge(p.rename(columns={"vote_share": "prev_vote_share", "seats": "prev_seats", "seats_all": "prev_seats_all"}),
                    on=["year", "party"], how="left")
    has_prev = nat["year"].isin(prev.keys())
    for col in ("prev_vote_share", "prev_seats", "prev_seats_all"):
        nat.loc[has_prev, col] = nat.loc[has_prev, col].fillna(0)
    nat["delta_share_pp"] = (nat["vote_share"] - nat["prev_vote_share"]) * 100
    nat["delta_seats"] = nat["seats"] - nat["prev_seats"]
    nat["delta_seats_all"] = nat["seats_all"] - nat["prev_seats_all"]
    # Chamber sizes differ (2011 file: local lists only) -> the comparison is meaningless
    size = nat.groupby("year")["seats_all"].sum()
    comparable = nat["year"].map(lambda y: y in prev and size[y] == size[prev[y]])
    nat.loc[~comparable, "delta_seats_all"] = np.nan
    return nat.sort_values(["year", "rank"]).reset_index(drop=True)


def constituency_summary(results: pd.DataFrame, cons: pd.DataFrame) -> pd.DataFrame:
    r = results[results["list_type"] == "local"].copy()
    r["share"] = r["votes"] / r.groupby(["year", "circ_id"])["votes"].transform("sum")
    r = r.sort_values(["year", "circ_id", "votes"], ascending=[True, True, False])
    grp = r.groupby(["year", "circ_id"])
    first = grp.nth(0)[["year", "circ_id", "party", "share", "votes"]].set_axis(
        ["year", "circ_id", "winner", "winner_share", "winner_votes"], axis=1)
    second = grp.nth(1)[["year", "circ_id", "party", "share", "votes"]].set_axis(
        ["year", "circ_id", "runner_up", "runner_up_share", "runner_up_votes"], axis=1)
    stats = grp.agg(enp=("share", enp), n_lists=("party", "nunique")).reset_index()
    split = (r[r["seats"] > 0].groupby(["year", "circ_id"])
             .apply(lambda g: " · ".join(f"{p}{'×' + str(int(s)) if s > 1 else ''}" for p, s in zip(g["party"], g["seats"])),
                    include_groups=False)
             .rename("seat_split").reset_index())

    c = cons[cons["list_type"] == "local"].drop(columns=["list_type"]).copy()
    for extra in (first, second, stats, split):
        c = c.merge(extra, on=["year", "circ_id"], how="left")
    c["margin_pp"] = (c["winner_share"] - c["runner_up_share"].fillna(0)) * 100
    c["margin_votes"] = c["winner_votes"] - c["runner_up_votes"].fillna(0)

    # change since the previous election (same constituency ids every year)
    prev = _prev_year_map(c["year"].unique())
    c["prev_year"] = c["year"].map(prev)
    p = c[["year", "circ_id", "winner", "turnout"]].rename(columns={"year": "prev_year", "winner": "prev_winner",
                                                                    "turnout": "prev_turnout"})
    c = c.merge(p, on=["prev_year", "circ_id"], how="left")
    c["flipped"] = c["prev_winner"].notna() & (c["winner"] != c["prev_winner"])
    c["turnout_delta_pp"] = (c["turnout"] - c["prev_turnout"]) * 100
    shares = r.set_index(["year", "circ_id", "party"])["share"]
    ped = []
    for y, circ, py in zip(c["year"], c["circ_id"], c["prev_year"]):
        if pd.isna(py):
            ped.append(np.nan)
            continue
        try:
            ped.append(pedersen(shares.loc[(int(py), circ)], shares.loc[(y, circ)]))
        except KeyError:
            ped.append(np.nan)
    c["pedersen"] = ped
    return c.drop(columns=["prev_turnout"]).sort_values(["year", "region", "circonscription"]).reset_index(drop=True)


def national_summary(nat: pd.DataFrame, circ: pd.DataFrame, cons: pd.DataFrame, vol: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for year, g in circ.groupby("year"):
        n = nat[nat["year"] == year]
        has_reg = g["registered"].notna() & g["voters"].notna()
        reg, vot = g.loc[has_reg, "registered"].sum(), g.loc[has_reg, "voters"].sum()
        seats_all = float(n["seats_all"].sum())
        top_seats = n.sort_values(["seats_all", "votes"], ascending=False).head(1)
        v = vol[vol["year_to"] == year]
        rows.append({
            "year": int(year),
            "n_constituencies": int(len(g)),
            "n_parties": int((n["votes"] > 0).sum()),
            "valid_votes": float(g["valid_votes"].sum()),
            "registered": float(reg),
            "voters": float(vot),
            "registered_estimated": bool(g["registered_estimated"].any()),
            "turnout": float(vot / reg) if reg else np.nan,
            "null_rate": float(1 - g["valid_votes"].sum() / vot) if g["null_rate"].notna().all() and vot else np.nan,
            "seats_local": float(n["seats"].sum()),
            "seats_all": seats_all,
            "upper_lists": ",".join(sorted(cons.loc[(cons["year"] == year) & (cons["list_type"] != "local"),
                                                    "list_type"].unique())),
            "majority": float(seats_all // 2 + 1),
            "enp_votes": enp(n["vote_share"]),
            "enp_seats": enp(n["seat_share"]),
            "enp_seats_all": enp(n["seat_share_all"]),
            "gallagher": gallagher(n["vote_share"], n["seat_share"]),
            "top_party_votes": n.sort_values("votes", ascending=False)["party"].iloc[0],
            "top_party_seats": top_seats["party"].iloc[0],
            "top_party_seats_n": float(top_seats["seats_all"].iloc[0]),
            "avg_lists": float(g["n_lists"].mean()),
            "competitive": int((g["margin_pp"] < COMPETITIVE_PP).sum()),
            "flipped": int(g["flipped"].sum()) if g["prev_winner"].notna().any() else None,
            "pedersen": float(v["pedersen"].iloc[0]) if len(v) else np.nan,
        })
    return pd.DataFrame(rows)


def region_tables(results: pd.DataFrame, cons: pd.DataFrame, circ: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    local = results[results["list_type"] == "local"]
    reg = local.groupby(["year", "region", "party"], as_index=False).agg(votes=("votes", "sum"), seats=("seats", "sum"))
    reg["vote_share"] = reg["votes"] / reg.groupby(["year", "region"])["votes"].transform("sum")
    c = cons[cons["list_type"] == "local"]
    summ = c.groupby(["year", "region"], as_index=False).agg(
        n_constituencies=("circ_id", "nunique"), seats_total=("seats_total", "sum"),
        registered=("registered", "sum"), voters=("voters", "sum"), valid_votes=("valid_votes", "sum"))
    summ["turnout"] = _div(summ["voters"], summ["registered"])
    lead = (reg.sort_values("votes", ascending=False).drop_duplicates(["year", "region"])
            [["year", "region", "party", "vote_share"]].rename(columns={"party": "leader", "vote_share": "leader_share"}))
    enps = reg.groupby(["year", "region"])["vote_share"].apply(enp).rename("enp").reset_index()
    flips = circ.groupby(["year", "region"])["flipped"].sum().rename("flipped").reset_index()
    summ = summ.merge(lead, on=["year", "region"], how="left").merge(enps, on=["year", "region"], how="left") \
               .merge(flips, on=["year", "region"], how="left")
    # turnout change vs previous election
    prev = _prev_year_map(summ["year"].unique())
    p = summ[["year", "region", "turnout", "leader"]].rename(columns={"turnout": "prev_turnout", "leader": "prev_leader"})
    p["year"] = p["year"].map({v: k for k, v in prev.items()})
    summ = summ.merge(p.dropna(subset=["year"]).astype({"year": int}), on=["year", "region"], how="left")
    summ["turnout_delta_pp"] = (summ["turnout"] - summ["prev_turnout"]) * 100
    return reg, summ.drop(columns=["prev_turnout"])


def volatility(nat: pd.DataFrame) -> pd.DataFrame:
    years = sorted(nat["year"].unique())
    rows = []
    for a, b in zip(years, years[1:]):
        pa = nat[nat["year"] == a].set_index("party")["vote_share"]
        pb = nat[nat["year"] == b].set_index("party")["vote_share"]
        rows.append({"year_from": int(a), "year_to": int(b), "pedersen": pedersen(pa, pb)})
    return pd.DataFrame(rows, columns=["year_from", "year_to", "pedersen"])


def transitions(circ: pd.DataFrame) -> pd.DataFrame:
    """Who took the first place from whom: (year, from, to, n constituencies)."""
    c = circ[circ["prev_winner"].notna()]
    t = c.groupby(["year", "prev_winner", "winner"]).size().rename("n").reset_index()
    return t.rename(columns={"prev_winner": "from_party", "winner": "to_party"}).sort_values(["year", "n"], ascending=[True, False])


def government_tables(govs: pd.DataFrame, gov_parties: pd.DataFrame, nat: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    if govs.empty:
        return govs, gov_parties
    seats = nat.set_index(["year", "party"])
    gp = gov_parties.merge(govs[["gov_id", "election_year"]], on="gov_id", how="left")
    gp["seats_all"] = [seats["seats_all"].get((y, p), np.nan) if pd.notna(y) else np.nan
                       for y, p in zip(gp["election_year"], gp["party"])]
    gp["seat_share_all"] = [seats["seat_share_all"].get((y, p), np.nan) if pd.notna(y) else np.nan
                            for y, p in zip(gp["election_year"], gp["party"])]
    gp["minister_share"] = gp["ministers"] / gp.groupby("gov_id")["ministers"].transform("sum")
    coal = gp[gp["party"] != "SAP"].groupby("gov_id").agg(coalition_seats=("seats_all", "sum"),
                                                          coalition_seat_share=("seat_share_all", "sum"))
    govs = govs.merge(coal.reset_index(), on="gov_id", how="left")
    govs["women_share"] = govs["n_women"] / govs["n_ministers"]
    govs["technocrats"] = govs["gov_id"].map(gp[gp["party"] == "SAP"].set_index("gov_id")["ministers"]).fillna(0)
    rank = nat.set_index(["year", "party"])["seats_all"].groupby(level=0).rank(ascending=False, method="min")
    govs["head_party_rank"] = [rank.get((y, p), np.nan) if pd.notna(y) else np.nan
                               for y, p in zip(govs["election_year"], govs["head_party"])]
    return govs, gp.drop(columns=["election_year"])


def run(results: pd.DataFrame, cons: pd.DataFrame, govs: pd.DataFrame, gov_parties: pd.DataFrame,
        parties: pd.DataFrame) -> dict[str, pd.DataFrame]:
    nat = national_results(results)
    circ = constituency_summary(results, cons)
    vol = volatility(nat)
    reg, reg_sum = region_tables(results, cons, circ)
    g, gp = government_tables(govs, gov_parties, nat)
    return {
        "results": results,
        "constituencies": cons,
        "parties": parties,
        "national_results": nat,
        "national_summary": national_summary(nat, circ, cons, vol),
        "constituency_summary": circ,
        "region_results": reg,
        "region_summary": reg_sum,
        "volatility": vol,
        "transitions": transitions(circ),
        "governments": g,
        "government_parties": gp,
    }
