"""STEP 6 — LOAD: write the analytical tables where the API (and you) can read them.

data/processed/
  *.csv                 one file per table (open them in Excel / pandas)
  elections.db          same tables in SQLite (query with SQL)
  quality_report.json   everything the pipeline did, row counts, checks
  manifest.json         run metadata (date, sources, tables)
"""
from __future__ import annotations

import json
import logging
import sqlite3
from datetime import datetime, timezone

import pandas as pd

from pipeline import config

log = logging.getLogger(__name__)


def run(tables: dict[str, pd.DataFrame], report: dict, manifest: dict) -> None:
    config.ensure_dirs()
    out = config.PROCESSED_DIR
    for old in out.glob("*.csv"):
        old.unlink()

    db_path = out / "elections.db"
    if db_path.exists():
        db_path.unlink()
    with sqlite3.connect(db_path) as conn:
        for name, df in tables.items():
            df.to_csv(out / f"{name}.csv", index=False)
            df.to_sql(name, conn, index=False)
            log.info("write %-22s %6d rows", name, len(df))

    manifest = {
        **manifest,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "tables": {k: len(v) for k, v in tables.items()},
        "attribution": config.sources().get("attribution"),
    }
    (out / "quality_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str),
                                             encoding="utf-8")
    # written last: the API reloads its cache when this file changes
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
