"""Descriptive statistics on the 92 local constituencies of one election.

Unit of observation = one constituency (n = 92).
Summary measures (mean, standard deviation, quartiles, coefficient of variation, skewness, kurtosis),
histograms, box plots and a region × winning-party contingency table.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from app.data_store import DataStore
from app.services.analytics import clean

VARIABLES = {
    "turnout": ("Taux de participation", 100),
    "winner_share": ("Score du 1er (% voix)", 100),
    "margin_pp": ("Écart 1er – 2e (pts)", 1),
    "enp": ("Nombre effectif de partis", 1),
    "n_lists": ("Listes en compétition", 1),
}


def describe(x: pd.Series) -> dict:
    x = x.dropna().astype(float)
    q1, med, q3 = np.percentile(x, [25, 50, 75])
    sd = x.std(ddof=1)
    return {
        "n": int(len(x)), "mean": x.mean(), "sd": sd, "min": x.min(), "q1": q1, "median": med,
        "q3": q3, "max": x.max(), "iqr": q3 - q1, "cv": sd / x.mean() if x.mean() else None,
        # shape is undefined when (almost) every value is the same (e.g. 19 lists everywhere in 2011)
        "skew": float(x.skew()) if x.nunique() > 2 else None,
        "kurtosis": float(x.kurt()) if x.nunique() > 3 else None,
    }


def box(x: pd.Series) -> dict:
    """Five-number summary + Tukey whiskers (1.5 IQR) + outliers."""
    x = x.dropna().astype(float)
    q1, med, q3 = np.percentile(x, [25, 50, 75])
    lo, hi = q1 - 1.5 * (q3 - q1), q3 + 1.5 * (q3 - q1)
    inside = x[(x >= lo) & (x <= hi)]
    return {"n": int(len(x)), "min": inside.min(), "q1": q1, "median": med, "q3": q3, "max": inside.max(),
            "mean": x.mean(), "outliers": sorted(x[(x < lo) | (x > hi)].tolist())}


def histogram(x: pd.Series, bins: int = 12) -> list[dict]:
    x = x.dropna().astype(float)
    counts, edges = np.histogram(x, bins=bins)
    return [{"from": edges[i], "to": edges[i + 1], "count": int(c)} for i, c in enumerate(counts)]


def contingency(rows: pd.Series, cols: pd.Series, top: int = 4) -> dict:
    """Cross-table of counts; the less frequent column categories are grouped into « Autres »."""
    keep = cols.value_counts().index[:top]
    cols = cols.where(cols.isin(keep), "Autres")
    table = pd.crosstab(rows, cols)
    order = [c for c in keep if c in table.columns] + (["Autres"] if "Autres" in table.columns else [])
    table = table[order]
    return {"rows": table.index.tolist(), "cols": table.columns.tolist(), "observed": table.values.tolist()}


def build(store: DataStore, year: int) -> dict:
    cs = store.table("constituency_summary")
    res = store.table("results")
    c = cs[cs["year"] == year].set_index("circ_id")
    r = res[(res["year"] == year) & (res["list_type"] == "local")].copy()
    r["share"] = r["votes"] / r.groupby("circ_id")["votes"].transform("sum")
    shares = r.pivot_table(index="circ_id", columns="party", values="share", aggfunc="sum")
    top = r.groupby("party")["votes"].sum().sort_values(ascending=False).index[:8].tolist()

    region_box = [{"region": reg, **box(g["turnout"])} for reg, g in c.groupby("region")]
    region_box.sort(key=lambda b: -b["median"])
    return clean({
        "year": year,
        "n": int(len(c)),
        "descriptive": {k: {"label": lab, "scale": sc, **describe(c[k])} for k, (lab, sc) in VARIABLES.items()},
        "histograms": {"turnout": histogram(c["turnout"]), "margin_pp": histogram(c["margin_pp"]),
                       "winner_share": histogram(c["winner_share"])},
        "party_box": [{"party": p, **box(shares[p])} for p in top],
        "region_box": region_box,
        "contingency": contingency(c["region"], c["winner"]),
    })


def summary_text(store: DataStore, year: int) -> str:
    """Plain-French summary used by the assistant's knowledge base."""
    st = build(store, year)
    t = st["descriptive"]["turnout"]
    m = st["descriptive"]["margin_pp"]
    high, low = st["region_box"][0], st["region_box"][-1]
    return (f"Participation par circonscription en {year} (n = {st['n']}) : moyenne {t['mean'] * 100:.1f} %, "
            f"médiane {t['median'] * 100:.1f} %, écart-type {t['sd'] * 100:.1f} points, de {t['min'] * 100:.1f} % "
            f"à {t['max'] * 100:.1f} %. Région où la participation médiane est la plus forte : {high['region']} "
            f"({high['median'] * 100:.1f} %) ; la plus faible : {low['region']} ({low['median'] * 100:.1f} %). "
            f"Écart moyen entre le 1er et le 2e d'une circonscription : {m['mean']:.1f} points (médiane {m['median']:.1f}).")
