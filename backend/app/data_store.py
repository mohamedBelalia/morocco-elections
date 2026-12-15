"""Read-only access to the tables produced by the pipeline (data/processed/*.csv).

Tables are cached in memory and reloaded automatically when the pipeline is
re-run (detected through manifest.json's modification time), so you never need
to restart Flask after `python -m pipeline.run`.
"""
from __future__ import annotations

import json
import threading
from pathlib import Path

import pandas as pd

TABLES = ["results", "constituencies", "parties", "national_results", "national_summary",
          "constituency_summary", "region_results", "region_summary", "volatility", "transitions",
          "governments", "government_parties"]


class DataNotReady(RuntimeError):
    pass


class DataStore:
    def __init__(self, processed_dir: Path):
        self.dir = Path(processed_dir)
        self._lock = threading.Lock()
        self._mtime: float | None = None
        self._tables: dict[str, pd.DataFrame] = {}
        self._manifest: dict = {}
        self._report: dict = {}

    def _manifest_path(self) -> Path:
        return self.dir / "manifest.json"

    def _ensure_loaded(self) -> None:
        mp = self._manifest_path()
        if not mp.exists():
            raise DataNotReady("No processed data. Run `python -m pipeline.run` in backend/ "
                               "(it reads the Tafra files of data/raw/).")
        mtime = mp.stat().st_mtime
        if self._mtime == mtime:
            return
        with self._lock:
            if self._mtime == mtime:
                return
            self._tables = {name: pd.read_csv(self.dir / f"{name}.csv", keep_default_na=True,
                                                 dtype={"circ_id": str}) for name in TABLES
                            if (self.dir / f"{name}.csv").exists()}
            self._manifest = json.loads(mp.read_text(encoding="utf-8"))
            qr = self.dir / "quality_report.json"
            self._report = json.loads(qr.read_text(encoding="utf-8")) if qr.exists() else {}
            self._mtime = mtime

    def table(self, name: str) -> pd.DataFrame:
        self._ensure_loaded()
        if name not in self._tables:
            raise DataNotReady(f"Table '{name}' is missing — re-run the pipeline.")
        return self._tables[name]

    @property
    def manifest(self) -> dict:
        self._ensure_loaded()
        return self._manifest

    @property
    def report(self) -> dict:
        self._ensure_loaded()
        return self._report

    def years(self) -> list[int]:
        return sorted(int(y) for y in self.table("national_summary")["year"].unique())
