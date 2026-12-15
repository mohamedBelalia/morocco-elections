"""STEP 1 — EXTRACT: read the Tafra workbooks of data/raw/.

* Files are recognised by name (config/sources.yaml); anything else is reported as ignored.
* Election workbooks: the data sheet, the "dictionnaire" sheet (definition of every
  column) and the "notes" sheet (source, version) are read.
* The election year comes from the file name (parlement-elections-2021-… -> 2021).
* An untouched copy of every sheet is saved to data/interim/ for traceability.
"""
from __future__ import annotations

import fnmatch
import logging
import re
from dataclasses import dataclass, field
from pathlib import Path

import pandas as pd

from pipeline import config

log = logging.getLogger(__name__)
YEAR_RE = re.compile(r"(19[6-9]\d|20[0-9]\d)")


@dataclass
class ElectionFile:
    source_file: str
    year: int
    data: pd.DataFrame
    dictionary: dict[str, str]          # column -> French definition
    notes: list[str] = field(default_factory=list)
    data_sheet: str = ""


@dataclass
class Extracted:
    elections: list[ElectionFile]
    governments: pd.DataFrame | None
    government_file: str | None
    ignored: list[dict]


def _sheet(book: dict[str, pd.DataFrame], prefix: str) -> tuple[str, pd.DataFrame] | None:
    for name, df in book.items():
        if name.lower().startswith(prefix):
            return name, df
    return None


def _save_interim(path: Path, sheet: str, df: pd.DataFrame) -> None:
    safe = re.sub(r"[^\w.-]+", "_", f"{path.stem}__{sheet}")
    df.to_csv(config.INTERIM_DIR / f"{safe}.csv", index=False)


def _read_election(path: Path) -> ElectionFile:
    m = YEAR_RE.search(path.stem)
    if not m:
        raise ValueError(f"{path.name}: no election year in the file name")
    book = pd.read_excel(path, sheet_name=None)
    data = _sheet(book, "donn")
    if data is None:
        raise ValueError(f"{path.name}: no 'donnees' sheet (sheets: {list(book)})")
    sheet_name, df = data
    df = df.dropna(how="all")

    dictionary: dict[str, str] = {}
    d = _sheet(book, "dict")
    if d is not None:
        dd = d[1]
        for label, definition in zip(dd.iloc[:, 0], dd.iloc[:, 1]):
            if pd.notna(label):
                dictionary[str(label).strip()] = str(definition).strip() if pd.notna(definition) else ""
    notes: list[str] = []
    n = _sheet(book, "notes")
    if n is not None:
        cells = [n[1].columns[0], *n[1].iloc[:, 0].tolist()]
        notes = [str(c).strip() for c in cells if pd.notna(c) and str(c).strip()]

    for name, sheet in book.items():
        _save_interim(path, name, sheet)
    log.info("read  %-48s year=%d rows=%4d cols=%3d", path.name, int(m.group(1)), len(df), df.shape[1])
    return ElectionFile(path.name, int(m.group(1)), df, dictionary, notes, sheet_name)


def run(raw_dir: Path | None = None) -> Extracted:
    raw_dir = Path(raw_dir or config.RAW_DIR)
    config.ensure_dirs()
    src = config.sources()
    files = sorted(p for p in raw_dir.iterdir() if p.is_file() and not p.name.startswith((".", "~$")))

    elections: list[ElectionFile] = []
    governments, gov_file, ignored = None, None, []
    for path in files:
        if fnmatch.fnmatch(path.name, src["election_files"]):
            elections.append(_read_election(path))
        elif fnmatch.fnmatch(path.name, src["government_files"]):
            book = pd.read_excel(path, sheet_name=None)
            data = _sheet(book, "donn")
            if data is not None:
                governments, gov_file = data[1], path.name
                _save_interim(path, data[0], data[1])
                log.info("read  %-48s governments rows=%d", path.name, len(governments))
        else:
            ignored.append({"file": path.name, "reason": "ni résultats législatifs ni gouvernement"})
            log.info("skip  %s (not an election / government file)", path.name)

    if not elections:
        raise FileNotFoundError(f"No election file matching '{src['election_files']}' in {raw_dir}. "
                                "Drop the Tafra 'parlement-elections-*.xlsx' workbooks there.")
    years = [e.year for e in elections]
    if len(years) != len(set(years)):
        raise ValueError(f"Two election files for the same year: {sorted(years)}")
    return Extracted(sorted(elections, key=lambda e: e.year), governments, gov_file, ignored)
