"""STEP 2 — TRANSFORM / CLEAN: turn the Tafra workbooks into tidy tables.

Output tables (one row = one observation):

  results         year | list_type | circ_id | circonscription | province | region | party | votes
  constituencies  year | list_type | circ_id | circonscription | province | region | region_original
                  | seats_total | turnout | registered | registered_estimated | voters | null_rate | valid_votes
  parties         code | name_fr | name_ar | color | color_dark | known | raw_codes | years
  governments, government_parties   (from the government workbook, if present)

Cleaning operations, in order (each one is counted in the quality report):
  1. classify columns with the workbook's own dictionary: party vote columns are the
     ones defined as "Nombre de voix obtenu par …"; the others are renamed
     (config/column_mapping.yaml) or ignored (ids, elected-member profile "rep*")
  2. map list types (locale / nationale / regionale -> local / national / regional)
  3. wide -> long: one row per (constituency, list type, party) — empty cells mean
     "the party did not run" and are dropped
  4. merge raw party codes of the same organisation (config/parties.yaml: AFG -> FGD …)
  5. stable constituency ids (Tafra idCirconscription; regional lists: R-<region>)
  6. harmonise regions: 2011 used the 16 pre-2015 regions; each constituency is
     attached to its post-2015 region (same idCirconscription in later files)
  7. valid votes = sum of the party votes; registered voters estimated when missing
"""
from __future__ import annotations

import logging
from collections import Counter
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from pipeline import config
from pipeline.steps.s1_extract import ElectionFile, Extracted
from pipeline.utils import clean_label, slugify, to_number

log = logging.getLogger(__name__)

PLACE = ["year", "list_type", "circ_id", "circonscription", "province", "region"]


@dataclass
class TransformReport:
    files: list[dict] = field(default_factory=list)
    dropped: Counter = field(default_factory=Counter)
    merged_codes: dict = field(default_factory=dict)
    regions_harmonised: int = 0
    estimated_registered: dict = field(default_factory=dict)
    ignored_files: list = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "files": self.files,
            "dropped": dict(self.dropped),
            "merged_codes": self.merged_codes,
            "regions_harmonised": self.regions_harmonised,
            "estimated_registered": self.estimated_registered,
            "ignored_files": self.ignored_files,
        }


# --------------------------------------------------------------------------- column classification
def classify_columns(ef: ElectionFile) -> tuple[dict[str, str], dict[str, str], list[str]]:
    """Return (rename map, party column -> definition, ignored columns)."""
    cm = config.column_mapping()
    prefix = cm["party_definition_prefix"].lower()
    rename, party_cols, ignored = {}, {}, []
    for col in ef.data.columns:
        definition = ef.dictionary.get(col, "")
        if col in cm["columns"]:
            rename[col] = cm["columns"][col]
        elif definition.lower().startswith(prefix):
            party_cols[col] = definition
        else:
            ignored.append(col)
    return rename, party_cols, ignored


def party_name_from_definition(definition: str) -> str:
    """'Nombre de voix obtenu par la coalition X comprenant …' -> 'X'."""
    name = definition[len(config.column_mapping()["party_definition_prefix"]):].strip()
    for article in ("la coalition ", "le ", "la ", "les ", "l'"):
        if name.lower().startswith(article):
            name = name[len(article):]
    name = name.split(" comprenant ")[0].split(", Liste")[0].strip()
    return name[:1].upper() + name[1:]


def _tidy_file(ef: ElectionFile, report: TransformReport) -> tuple[pd.DataFrame, pd.DataFrame, dict[str, str]]:
    rename, party_cols, ignored = classify_columns(ef)
    lt_map = config.column_mapping()["list_types"]
    aliases = config.code_aliases()

    df = ef.data.rename(columns=rename).copy()
    # a column renamed twice (pctNuls / invalide) keeps the first non-empty one
    df = df.T.groupby(level=0).first().T if df.columns.duplicated().any() else df
    df["year"] = ef.year
    raw_types = df["list_type"].map(lambda v: str(v).strip().lower() if pd.notna(v) else None)
    df["list_type"] = raw_types.map(lt_map)
    bad = df["list_type"].isna()
    report.dropped["unknown_list_type"] += int(bad.sum())
    df = df[~bad]

    for col in ("region", "province", "circonscription"):
        df[col] = df[col].map(clean_label) if col in df.columns else None
    for col in ("seats_total", "registered", "turnout", "null_rate"):
        df[col] = to_number(df[col]) if col in df.columns else np.nan

    # 5. constituency ids
    def circ_key(row) -> str:
        if row["list_type"] == "regional":
            return f"R-{slugify(row['region'])}"
        if row["list_type"] == "national":
            return f"N-{int(row['circ_id'])}"
        return str(int(row["circ_id"]))
    no_id = df["circ_id"].isna()
    report.dropped["no_constituency_id"] += int(no_id.sum())
    df = df[~no_id]
    df["circ_id"] = df.apply(circ_key, axis=1)
    if df["circonscription"].isna().any():
        df["circonscription"] = df["circonscription"].fillna(df["province"])

    # 3. wide -> long
    long = df.melt(id_vars=PLACE, value_vars=list(party_cols), var_name="party_raw", value_name="votes")
    long["votes"] = to_number(long["votes"])
    empty = long["votes"].isna()
    report.dropped["party_not_running"] += int(empty.sum())
    long = long[~empty]
    # 4. merge codes of the same organisation
    long["party"] = long["party_raw"].map(lambda c: aliases.get(c, c))
    for raw, canon in sorted({(r, c) for r, c in zip(long["party_raw"], long["party"]) if r != c}):
        report.merged_codes[raw] = canon
    long = long.groupby(PLACE + ["party"], as_index=False, dropna=False)["votes"].sum()

    constituencies = df[PLACE + ["seats_total", "registered", "turnout", "null_rate"]].copy()
    names = {aliases.get(c, c): party_name_from_definition(d) for c, d in party_cols.items()}

    report.files.append({
        "file": ef.source_file, "year": ef.year, "sheet": ef.data_sheet, "rows": int(len(ef.data)),
        "list_types": raw_types.value_counts().to_dict(),
        "mapped_columns": rename, "party_columns": sorted(party_cols), "ignored_columns": ignored,
        "notes": ef.notes,
    })
    return long, constituencies, names


# --------------------------------------------------------------------------- tables
def _harmonise_regions(results: pd.DataFrame, cons: pd.DataFrame, report: TransformReport):
    """Attach every local constituency to its most recent region (post-2015 regions)."""
    local = cons[cons["list_type"] == "local"].sort_values("year")
    latest = local.groupby("circ_id")["region"].last()
    cons["region_original"] = cons["region"]
    mask = cons["list_type"].isin(["local", "national"])
    key = cons.loc[mask, "circ_id"].str.removeprefix("N-")
    new = key.map(latest)
    changed = new.notna() & (new != cons.loc[mask, "region"])
    report.regions_harmonised = int(changed.sum())
    cons.loc[mask, "region"] = new.fillna(cons.loc[mask, "region"])
    region_of = cons.set_index(["year", "circ_id"])["region"]
    results["region"] = [region_of.get((y, c), r) for y, c, r in zip(results["year"], results["circ_id"], results["region"])]
    return results, cons


def _participation(results: pd.DataFrame, cons: pd.DataFrame, report: TransformReport) -> pd.DataFrame:
    valid = results.groupby(["year", "circ_id"])["votes"].sum().rename("valid_votes")
    cons = cons.merge(valid, on=["year", "circ_id"], how="left")
    cons["registered_estimated"] = cons["registered"].isna()
    known_null = cons["null_rate"].where(cons["null_rate"] > 0)
    # voters = valid / (1 - null share)  ;  registered = voters / turnout
    voters = cons["valid_votes"] / (1 - known_null.fillna(0))
    est = voters / cons["turnout"].where(cons["turnout"] > 0)
    cons["registered"] = cons["registered"].fillna(est)
    cons["voters"] = np.where(cons["registered_estimated"], voters, cons["registered"] * cons["turnout"])
    cons["null_rate"] = known_null
    for year, g in cons.groupby("year"):
        report.estimated_registered[int(year)] = bool(g["registered_estimated"].all())
    return cons


def _parties(results: pd.DataFrame, names: dict[str, str]) -> pd.DataFrame:
    cfg = config.parties()
    known = cfg["parties"]
    totals = results[results["list_type"] == "local"].groupby("party")["votes"].sum().sort_values(ascending=False)
    years = results.groupby("party")["year"].apply(lambda s: sorted(set(int(y) for y in s)))
    rows = []
    for code in list(totals.index) + [c for c in years.index if c not in totals.index]:
        info = known.get(code, {})
        color = info.get("color")
        rows.append({
            "code": code,
            "name_fr": info.get("name_fr") or names.get(code) or code,
            "name_ar": info.get("name_ar"),
            "color": color or cfg.get("other_color", "#9c9c9c"),
            "color_dark": info.get("color_dark", color) or cfg.get("other_color", "#9c9c9c"),
            "known": bool(color),
            "raw_codes": ",".join(info.get("codes", [code])),
            "years": ",".join(str(y) for y in years.get(code, [])),
            "local_votes_total": float(totals.get(code, 0)),
        })
    return pd.DataFrame(rows)


def _governments(gov: pd.DataFrame | None, election_years: list[int]) -> tuple[pd.DataFrame, pd.DataFrame]:
    if gov is None or gov.empty:
        return (pd.DataFrame(columns=["gov_id", "name", "start", "end", "election_year", "head_party",
                                      "n_ministers", "n_women", "n_parties"]),
                pd.DataFrame(columns=["gov_id", "party", "ministers", "women"]))
    g = gov.copy()
    aliases = config.code_aliases()
    g["parti"] = g["parti"].fillna("SAP").map(lambda c: aliases.get(str(c).strip(), str(c).strip()))
    g["dateDebut"] = pd.to_datetime(g["dateDebut"]).dt.strftime("%Y-%m-%d")
    g["dateFin"] = pd.to_datetime(g["dateFin"]).dt.strftime("%Y-%m-%d")
    # legislature = idElection (a government without one forms its own legislature);
    # it follows the last election held on or before the start of its FIRST government
    leg = g["idElection"].astype("string").fillna("gov-" + g["idGouvernement"].astype(str))
    first_start = g.groupby(leg)["dateDebut"].transform("min").str[:4].astype(int)
    g["election_year"] = first_start.map(lambda y: max((e for e in election_years if e <= y), default=None))
    people = g.drop_duplicates(["idGouvernement", "idPerson"])
    head = (g[g["nomMinistere"].str.contains("Chef du gouvernement", case=False, na=False)]
            .drop_duplicates("idGouvernement").set_index("idGouvernement")["parti"])
    govs = (people.groupby("idGouvernement")
            .agg(name=("nomGouvernement", "first"), start=("dateDebut", "first"), end=("dateFin", "first"),
                 election_year=("election_year", "first"), n_ministers=("idPerson", "nunique"),
                 n_women=("femme", "sum"))
            .reset_index().rename(columns={"idGouvernement": "gov_id"}))
    govs["head_party"] = govs["gov_id"].map(head)
    gp = (people.groupby(["idGouvernement", "parti"])
          .agg(ministers=("idPerson", "nunique"), women=("femme", "sum")).reset_index()
          .rename(columns={"idGouvernement": "gov_id", "parti": "party"})
          .sort_values(["gov_id", "ministers"], ascending=[True, False]))
    govs["n_parties"] = govs["gov_id"].map(gp[gp["party"] != "SAP"].groupby("gov_id")["party"].nunique())
    return govs.sort_values("start").reset_index(drop=True), gp.reset_index(drop=True)


def run(extracted: Extracted) -> tuple[dict[str, pd.DataFrame], TransformReport]:
    report = TransformReport(ignored_files=extracted.ignored)
    res_parts, cons_parts, names = [], [], {}
    for ef in extracted.elections:
        r, c, n = _tidy_file(ef, report)
        res_parts.append(r)
        cons_parts.append(c)
        names.update({k: v for k, v in n.items() if k not in names})

    results = pd.concat(res_parts, ignore_index=True)
    cons = pd.concat(cons_parts, ignore_index=True)
    results, cons = _harmonise_regions(results, cons, report)
    cons = _participation(results, cons, report)
    govs, gov_parties = _governments(extracted.governments, sorted(results["year"].unique().tolist()))

    results = results.sort_values(["year", "list_type", "circ_id", "votes"],
                                  ascending=[True, True, True, False]).reset_index(drop=True)
    cons = cons[["year", "list_type", "circ_id", "circonscription", "province", "region", "region_original",
                 "seats_total", "turnout", "registered", "registered_estimated", "voters", "null_rate",
                 "valid_votes"]].sort_values(["year", "list_type", "circ_id"]).reset_index(drop=True)
    return {
        "results": results,
        "constituencies": cons,
        "parties": _parties(results, names),
        "governments": govs,
        "government_parties": gov_parties,
    }, report
