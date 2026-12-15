"""Unit tests for the cleaning / allocation helpers and an end-to-end run on the Tafra files of data/raw/."""
import pandas as pd
import pytest

from pipeline import config
from pipeline.run import main
from pipeline.steps.s2_transform import party_name_from_definition
from pipeline.steps.s3_seats import allocate
from pipeline.steps.s5_metrics import enp, gallagher, pedersen
from pipeline.utils import normalize_colname, normalize_text, to_number


def test_normalize_text_handles_accents_and_arabic():
    assert normalize_text("  Région  Fès-Meknès ") == "region fes meknes"
    assert normalize_text("حزب الأصالة") == normalize_text("حزب الاصالة")
    assert normalize_colname("Nombre de voix") == "nombre_de_voix"


@pytest.mark.parametrize("raw,expected", [
    ("12 345", 12345), ("12,345", 12345), ("1.234.567", 1234567), ("0.345", 0.345), ("—", None), (42, 42),
])
def test_to_number(raw, expected):
    out = to_number(pd.Series([raw], dtype=object)).iloc[0]
    assert (pd.isna(out) and expected is None) or out == pytest.approx(expected)


def test_party_name_from_dictionary_definition():
    assert party_name_from_definition("Nombre de voix obtenu par Parti de l'Istiqlal") == "Parti de l'Istiqlal"
    assert party_name_from_definition(
        "Nombre de voix obtenu par la coalition Fédération de la Gauche Démocratique comprenant X, Y"
    ) == "Fédération de la Gauche Démocratique"


# ---------------------------------------------------------------------------- seat allocation
def test_largest_remainder_on_valid_votes():
    # quota = 1000 / 3 = 333.3 -> A: 1 + rem 166.7, B: 0 + rem 300, C: 0 + rem 200 -> A, B, C
    assert allocate({"A": 500, "B": 300, "C": 200}, 3) == {"A": 1, "B": 1, "C": 1}
    assert allocate({"A": 700, "B": 200, "C": 100}, 3) == {"A": 2, "B": 1, "C": 0}


def test_threshold_excludes_small_lists():
    # C has 4 % < 6 % -> excluded, its seat goes to the remainders of A / B
    out = allocate({"A": 560, "B": 400, "C": 40}, 3, threshold=0.06)
    assert out["C"] == 0 and sum(out.values()) == 3


def test_registered_quota_gives_one_seat_per_top_list():
    # quota = 30000 / 3 = 10000: nobody reaches it -> the three biggest lists get one seat each
    assert allocate({"A": 6000, "B": 3000, "C": 2000, "D": 1000}, 3, "registered", 0, 30000) == \
        {"A": 1, "B": 1, "C": 1, "D": 0}


def test_allocation_always_fills_every_seat():
    assert sum(allocate({"A": 10, "B": 1}, 5).values()) == 5
    assert allocate({}, 3) == {}


def test_indices():
    assert enp(pd.Series([0.5, 0.5])) == pytest.approx(2.0)
    assert gallagher(pd.Series([0.5, 0.5]), pd.Series([0.5, 0.5])) == 0
    assert pedersen(pd.Series({"A": 0.6, "B": 0.4}), pd.Series({"A": 0.4, "B": 0.6})) == pytest.approx(20)


# ---------------------------------------------------------------------------- end to end (real files)
@pytest.fixture(scope="module")
def processed():
    assert main([]) == 0
    return lambda name: pd.read_csv(config.PROCESSED_DIR / f"{name}.csv", dtype={"circ_id": str})


def test_years_and_constituencies(processed):
    nat = processed("national_summary")
    assert list(nat["year"]) == [2011, 2016, 2021, 2026]
    assert (nat["n_constituencies"] == 92).all()
    assert (nat["seats_local"] == 305).all()
    assert list(nat["seats_all"]) == [305, 395, 395, 395]


def test_votes_match_raw_files(processed):
    res = processed("results")
    raw = pd.read_excel(config.RAW_DIR / "parlement-elections-2021-1-0.xlsx", sheet_name=0)
    local = raw[raw["typeListe"] == "locale"]
    party_cols = [c for c in raw.columns if c in set(res["party"]) | {"AFG", "PML1"}]
    assert res.query("year == 2021 and list_type == 'local'")["votes"].sum() == local[party_cols].sum().sum()


def test_no_id_or_profile_column_is_a_party(processed):
    parties = set(processed("results")["party"])
    assert not any(p.startswith(("id", "tx", "rep", "n")) for p in parties)


def test_seats_add_up_per_constituency(processed):
    res = processed("results")
    cons = processed("constituencies")
    got = res[res["list_type"] != "national"].groupby(["year", "list_type", "circ_id"])["seats"].sum()
    exp = cons[cons["list_type"] != "national"].set_index(["year", "list_type", "circ_id"])["seats_total"]
    assert (got.reindex(exp.index) == exp).all()


def test_turnout_and_registered(processed):
    nat = processed("national_summary").set_index("year")
    assert nat["turnout"].between(0.2, 0.8).all()
    assert not nat.loc[2011, "registered_estimated"] and nat.loc[2021, "registered_estimated"]
    assert nat.loc[2011, "registered"] == 13420631


def test_regions_harmonised_to_12(processed):
    cs = processed("constituency_summary")
    assert cs.groupby("year")["region"].nunique().eq(12).all()


def test_governments_linked_to_elections(processed):
    g = processed("governments").set_index("name")
    assert g.loc["Benkirane 1", "election_year"] == 2011
    assert g.loc["Othmani 1", "election_year"] == 2016
    assert g.loc["Akhannouch 1", "election_year"] == 2021
