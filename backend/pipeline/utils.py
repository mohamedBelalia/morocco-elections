"""Small, pure text/number helpers shared by every pipeline step."""
from __future__ import annotations

import re
import unicodedata

import numpy as np
import pandas as pd

# Arabic letter variants that should compare equal (alef forms, ta marbuta, ya…)
_AR_MAP = str.maketrans({
    "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا",
    "ة": "ه", "ى": "ي", "ؤ": "و", "ئ": "ي",
    "ـ": "",  # tatweel
})
_AR_DIACRITICS = re.compile(r"[ً-ْٰ]")


def strip_accents(text: str) -> str:
    """Remove Latin accents (é -> e) without touching Arabic letters."""
    out = []
    for ch in unicodedata.normalize("NFD", text):
        if unicodedata.category(ch) == "Mn" and not ("؀" <= ch <= "ۿ"):
            continue
        out.append(ch)
    return unicodedata.normalize("NFC", "".join(out))


def normalize_text(value) -> str:
    """Lower-case, accent-free, Arabic-unified, single-spaced text used as a matching key."""
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return ""
    text = str(value)
    text = _AR_DIACRITICS.sub("", text).translate(_AR_MAP)
    text = strip_accents(text).lower()
    text = re.sub(r"[’'`´\-_/().,;:]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def normalize_colname(name) -> str:
    """'Nombre de voix ' -> 'nombre_de_voix'."""
    return normalize_text(name).replace(" ", "_")


def slugify(*parts) -> str:
    joined = "-".join(normalize_text(p) for p in parts if normalize_text(p))
    return re.sub(r"[^\w]+", "-", joined, flags=re.UNICODE).strip("-")


def clean_label(value, title_case: bool = True) -> str | None:
    """Tidy a human-readable label: trim, collapse spaces; ALL-CAPS place names -> Title Case."""
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return None
    text = re.sub(r"\s+", " ", str(value)).strip()
    if not text or text.lower() in {"nan", "none", "-", "—"}:
        return None
    # Title-case labels written fully in upper case ("CASABLANCA-SETTAT")
    if title_case and text.isupper() and any(c.isalpha() for c in text):
        text = text.title()
    return text


_NUM_JUNK = re.compile(r"[\s  %]")


def to_number(series: pd.Series) -> pd.Series:
    """Parse numbers written as '12 345', '12,345', '12.345', '1 234,5' or '—'."""
    if pd.api.types.is_numeric_dtype(series):
        return pd.to_numeric(series, errors="coerce")

    def parse(v):
        if v is None or (isinstance(v, float) and np.isnan(v)):
            return np.nan
        if isinstance(v, (int, float, np.number)):
            return float(v)
        s = _NUM_JUNK.sub("", str(v))
        if not s or s in {"-", "—", "nd", "n/a"}:
            return np.nan
        if "," in s and "." in s:          # 1.234,5 or 1,234.5
            if s.rfind(",") > s.rfind("."):
                s = s.replace(".", "").replace(",", ".")
            else:
                s = s.replace(",", "")
        elif "," in s:                     # 12,345 (thousands) or 12,5 (decimal)
            head, _, tail = s.rpartition(",")
            s = s.replace(",", "") if len(tail) == 3 else head.replace(",", "") + "." + tail
        elif s.count(".") > 1 or (
            s.count(".") == 1 and len(s.split(".")[1]) == 3 and not s.lstrip("-").startswith("0.")
        ):
            s = s.replace(".", "")         # 12.345.678 or 12.345 (thousands)
        try:
            return float(s)
        except ValueError:
            return np.nan

    return series.map(parse).astype(float)
