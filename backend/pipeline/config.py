"""Central paths and config loaders for the pipeline (single source of truth)."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import yaml

BACKEND_DIR = Path(__file__).resolve().parent.parent
CONFIG_DIR = BACKEND_DIR / "config"
DATA_DIR = BACKEND_DIR / "data"

RAW_DIR = DATA_DIR / "raw"              # Tafra files — the ONLY input of the pipeline
INTERIM_DIR = DATA_DIR / "interim"      # one CSV per (file, sheet) after extraction
PROCESSED_DIR = DATA_DIR / "processed"  # clean tables + SQLite + reports, read by the API


def _load_yaml(name: str) -> dict:
    with open(CONFIG_DIR / name, encoding="utf-8") as fh:
        return yaml.safe_load(fh) or {}


@lru_cache
def sources() -> dict:
    return _load_yaml("sources.yaml")


@lru_cache
def column_mapping() -> dict:
    return _load_yaml("column_mapping.yaml")


@lru_cache
def parties() -> dict:
    return _load_yaml("parties.yaml")


@lru_cache
def electoral_rules() -> dict:
    return _load_yaml("electoral_rules.yaml")


def rule(year: int, list_type: str) -> dict | None:
    """Seat-allocation rule of one election and list type, or None if unknown."""
    return (electoral_rules().get("elections", {}).get(int(year)) or {}).get(list_type)


def code_aliases() -> dict[str, str]:
    """Raw party code -> canonical code (e.g. AFG -> FGD)."""
    out: dict[str, str] = {}
    for code, info in parties()["parties"].items():
        for raw in info.get("codes", [code]):
            out[raw] = code
    return out


def ensure_dirs() -> None:
    for d in (RAW_DIR, INTERIM_DIR, PROCESSED_DIR):
        d.mkdir(parents=True, exist_ok=True)
