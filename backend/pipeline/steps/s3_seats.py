"""STEP 3 — SEATS: estimate the seats won by each list.

The Tafra files publish votes and seats TO FILL, not seats won. Seats are
re-computed with the legal rule of each election (config/electoral_rules.yaml):
proportional representation with the largest-remainder method.

    quota = base / seats        base = valid votes of eligible lists   ("valid")
                                     = registered voters                ("registered", 2021 reform)
    lists under the threshold (share of valid votes) get nothing,
    each list gets floor(votes / quota), remaining seats go to the largest remainders.
"""
from __future__ import annotations

import logging
import math

import numpy as np
import pandas as pd

from pipeline import config

log = logging.getLogger(__name__)


def allocate(votes: dict[str, float], seats: int, quota: str = "valid", threshold: float = 0.0,
             registered: float | None = None) -> dict[str, int]:
    """Largest-remainder allocation of `seats` between lists. Pure function (unit-tested)."""
    out = {p: 0 for p in votes}
    seats = int(seats or 0)
    valid = sum(v for v in votes.values() if v and v > 0)
    if seats <= 0 or valid <= 0:
        return out
    eligible = {p: v for p, v in votes.items() if v and v > 0 and v >= threshold * valid}
    if not eligible:                                    # nobody above the threshold: ignore it
        eligible = {p: v for p, v in votes.items() if v and v > 0}
    if quota == "registered" and registered and registered > 0:
        q = max(float(registered), sum(eligible.values())) / seats
    else:
        q = sum(eligible.values()) / seats
    for p, v in eligible.items():
        out[p] = int(math.floor(v / q + 1e-9))
    left = seats - sum(out.values())
    # largest remainder, ties broken by votes then by name (deterministic)
    order = sorted(eligible, key=lambda p: (-(eligible[p] - out[p] * q), -eligible[p], p))
    i = 0
    while left > 0 and order:
        out[order[i % len(order)]] += 1
        left -= 1
        i += 1
    return out


def _allocate_group(res: pd.DataFrame, seats: float, rule: dict, registered: float | None) -> pd.Series:
    alloc = allocate(dict(zip(res["party"], res["votes"])), int(seats), rule.get("quota", "valid"),
                     float(rule.get("threshold", 0) or 0), registered)
    return res["party"].map(alloc)


def run(results: pd.DataFrame, cons: pd.DataFrame,
        override: dict | None = None) -> tuple[pd.DataFrame, list[dict]]:
    """Add `seats` (estimated) to results. `override` = {"quota", "threshold"} for the simulator
    (applied to local lists only)."""
    results = results.copy()
    results["seats"] = np.nan
    notes: list[dict] = []
    for (year, lt), grp in results.groupby(["year", "list_type"]):
        rule = config.rule(year, lt)
        if override and lt == "local":
            rule = {**(rule or {}), **override}
        if rule is None:
            notes.append({"year": int(year), "list_type": lt, "status": "no_rule"})
            continue
        c = cons[(cons["year"] == year) & (cons["list_type"] == lt)].set_index("circ_id")
        if lt == "national":                    # a single national constituency
            nat = grp.groupby("party", as_index=False)["votes"].sum()
            alloc = allocate(dict(zip(nat["party"], nat["votes"])), int(rule["seats"]),
                             rule.get("quota", "valid"), float(rule.get("threshold", 0) or 0))
            # national seats are stored on the party's best row (sums stay correct)
            results.loc[grp.index, "seats"] = 0
            nat_rows = grp.sort_values("votes", ascending=False).drop_duplicates("party")
            results.loc[nat_rows.index, "seats"] = nat_rows["party"].map(alloc).values
            notes.append({"year": int(year), "list_type": lt, "status": "ok", "seats": int(sum(alloc.values())),
                          "rule": rule})
            continue
        total = 0
        for circ, g in grp.groupby("circ_id"):
            seats = c.at[circ, "seats_total"] if circ in c.index else np.nan
            if pd.isna(seats):
                continue
            reg = c.at[circ, "registered"] if circ in c.index else None
            results.loc[g.index, "seats"] = _allocate_group(g, seats, rule, reg).values
            total += int(seats)
        notes.append({"year": int(year), "list_type": lt, "status": "ok", "seats": total, "rule": rule})
    return results, notes
