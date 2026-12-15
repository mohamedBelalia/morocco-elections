"""STEP 4 — VALIDATE: business-rule checks on the clean tables.

Nothing is silently deleted: rows that break a rule are *flagged* and reported
(status pass / warn / fail) so the analyst decides what to do. Only physically
impossible values (negative votes) are set to NaN.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from pipeline import config


def _check(name: str, description: str, bad: pd.DataFrame, severity: str = "warn", cols=None) -> dict:
    n = len(bad)
    cols = [c for c in (cols or []) if c in bad.columns]
    return {
        "check": name,
        "description": description,
        "status": "pass" if n == 0 else severity,
        "violations": n,
        "examples": bad[cols].head(5).replace({np.nan: None}).to_dict("records") if (n and cols) else [],
    }


def run(results: pd.DataFrame, cons: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, list[dict]]:
    checks: list[dict] = []
    key = ["year", "list_type", "circonscription"]

    neg = results[results["votes"] < 0]
    checks.append(_check("non_negative_votes", "Les voix sont positives ou nulles", neg, "fail", key + ["party", "votes"]))
    results.loc[neg.index, "votes"] = np.nan

    frac = results[(results["votes"] % 1).abs() > 1e-9]
    checks.append(_check("integer_votes", "Les voix sont des nombres entiers", frac, "warn", key + ["party", "votes"]))

    t = cons[cons["turnout"].notna() & ((cons["turnout"] <= 0) | (cons["turnout"] > 1))]
    checks.append(_check("turnout_in_range", "Le taux de participation est compris entre 0 et 1", t, "fail", key + ["turnout"]))

    miss_t = cons[cons["turnout"].isna()]
    checks.append(_check("has_turnout", "Le taux de participation est publié", miss_t, "warn", key))

    need_seats = cons[cons["list_type"].isin(["local", "regional"]) & cons["seats_total"].isna()]
    checks.append(_check("has_seats_to_fill", "Le nombre de sièges à pourvoir est publié (listes locales / régionales)",
                         need_seats, "fail", key))

    nr = cons[cons["null_rate"].notna() & ((cons["null_rate"] < 0) | (cons["null_rate"] >= 1))]
    checks.append(_check("null_rate_in_range", "Le taux de bulletins nuls est compris entre 0 et 1", nr, "fail", key + ["null_rate"]))

    # seats allocated by the estimation == seats to fill
    if "seats" in results.columns:
        got = results[results["list_type"] != "national"].groupby(["year", "list_type", "circ_id"])["seats"].sum()
        m = cons.set_index(["year", "list_type", "circ_id"])[["circonscription", "seats_total"]].join(got.rename("seats_won"))
        bad = m[m["seats_total"].notna() & (m["seats_won"] != m["seats_total"])].reset_index()
        checks.append(_check("seats_consistent", "Les sièges estimés égalent les sièges à pourvoir", bad, "fail",
                             key + ["seats_total", "seats_won"]))
        nat_bad = []
        for (year, lt), g in results[results["list_type"] == "national"].groupby(["year", "list_type"]):
            r = config.rule(year, lt) or {}
            if r.get("seats") and g["seats"].sum() != r["seats"]:
                nat_bad.append({"year": year, "list_type": lt, "seats_total": r["seats"], "seats_won": g["seats"].sum()})
        checks.append(_check("national_seats_consistent", "Les sièges de la liste nationale égalent ceux prévus par la règle",
                             pd.DataFrame(nat_bad), "fail", ["year", "list_type", "seats_total", "seats_won"]))

    # the same local constituencies every year -> comparisons across elections are exact
    local = cons[cons["list_type"] == "local"]
    sets = local.groupby("year")["circ_id"].apply(frozenset)
    ref = sets.iloc[-1] if len(sets) else frozenset()
    unstable = local[~local["circ_id"].isin(ref)] if len(sets) else local.iloc[0:0]
    checks.append(_check("stable_constituencies", "Les mêmes circonscriptions locales existent à chaque scrutin",
                         unstable, "warn", key + ["circ_id"]))

    miss_region = cons[cons["region"].isna()]
    checks.append(_check("has_region", "Chaque circonscription a une région", miss_region, "warn", key))

    dup = results[results.duplicated(["year", "list_type", "circ_id", "party"], keep=False)]
    checks.append(_check("unique_party_rows", "Une seule ligne par année × liste × circonscription × parti", dup, "fail",
                         key + ["party"]))

    known = set(config.parties()["parties"])
    unknown = results[~results["party"].isin(known)].drop_duplicates("party")
    checks.append({**_check("parties_in_dictionary", "Partis décrits dans config/parties.yaml (sinon : nom lu dans le "
                            "dictionnaire Tafra, couleur grise)", unknown, "info", ["party", "year"]),
                   "status": "pass" if unknown.empty else "info"})

    est = cons[cons["registered_estimated"]].drop_duplicates("year")
    checks.append({**_check("registered_published", "Le nombre d'inscrits est publié (sinon estimé : exprimés / "
                            "participation)", est, "info", ["year"]),
                   "status": "pass" if est.empty else "info"})
    return results, cons, checks
