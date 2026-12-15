"""API smoke tests on the real Tafra data (the pipeline is run first)."""
import pytest

from app import create_app
from pipeline.run import main


@pytest.fixture(scope="module")
def client():
    assert main([]) == 0
    return create_app().test_client()


def test_health(client):
    body = client.get("/api/health").get_json()
    assert body["data"] is True and body["years"] == [2011, 2016, 2021, 2026]


def test_meta(client):
    body = client.get("/api/meta").get_json()
    assert body["latest_year"] == 2026
    assert len(body["regions"]) == 12
    assert any(p["code"] == "RNI" for p in body["parties"])
    assert body["rules"]["2021"]["local"]


def test_overview(client):
    body = client.get("/api/overview?year=2021").get_json()
    assert body["year"] == 2021 and body["previous_year"] == 2016
    assert body["parties"][0]["party"] == "RNI"
    ids = {i["id"] for i in body["insights"]}
    assert {"winner", "turnout", "volatility", "rule", "government"} <= ids
    assert 0 < body["summary"]["turnout"] < 1


def test_bad_year(client):
    assert client.get("/api/overview?year=1900").status_code == 400


def test_constituencies_and_detail(client):
    items = client.get("/api/constituencies?year=2021").get_json()["items"]
    assert len(items) == 92
    flipped = client.get("/api/constituencies?year=2021&flipped=1").get_json()["items"]
    assert 0 < len(flipped) < 92 and all(i["flipped"] for i in flipped)
    detail = client.get(f"/api/constituencies/{items[0]['circ_id']}").get_json()
    assert {r["year"] for r in detail["results"]} == {2011, 2016, 2021, 2026}
    assert client.get("/api/constituencies/nope").status_code == 404


def test_simulator(client):
    body = client.get("/api/simulate?year=2021&quota=valid&threshold=0.06").get_json()
    assert sum(p["seats_sim"] for p in body["parties"]) == 305
    assert body["indices"]["parties_with_seats_sim"] <= body["indices"]["parties_with_seats"]
    assert client.get("/api/simulate?year=2021&quota=nope").status_code == 400


def test_regions_trends_party_governments_quality(client):
    assert len(client.get("/api/regions?year=2026").get_json()["summary"]) == 12
    trends = client.get("/api/trends").get_json()
    assert len(trends["volatility"]) == 3 and trends["transitions"]
    pjd = client.get("/api/parties/PJD?year=2021").get_json()
    assert pjd["history"] and pjd["governments"]
    assert len(client.get("/api/governments").get_json()["governments"]) == 11
    assert client.get("/api/quality").get_json()["report"]["checks"]
    assert client.get("/api/download/results.csv").status_code == 200
    assert client.get("/api/download/secret.csv").status_code == 404


def test_statistics(client):
    body = client.get("/api/stats?year=2021").get_json()
    assert body["n"] == 92 and "inferential" not in body
    t = body["descriptive"]["turnout"]
    assert t["n"] == 92 and t["min"] <= t["q1"] <= t["median"] <= t["q3"] <= t["max"]
    assert sum(b["count"] for b in body["histograms"]["turnout"]) == 92
    assert sum(map(sum, body["contingency"]["observed"])) == 92
    assert len(body["party_box"]) == 8 and body["region_box"]


def test_assistant_knowledge_base(client):
    from app.services import rag
    store = client.application.extensions["data_store"]
    docs = rag.build_documents(store)
    kinds = {d["kind"] for d in docs}
    assert {"election", "party", "region", "constituency", "government", "guide"} <= kinds
    assert sum(d["kind"] == "constituency" for d in docs) == 92
    assert "2021" in rag.national_overview(store)


def test_assistant_validates_input_without_calling_openai(client):
    assert client.post("/api/ask", json={"question": "  "}).status_code == 400
    assert client.post("/api/ask", json={"question": "x" * 2000}).status_code == 400


def test_cors(client):
    r = client.get("/api/meta", headers={"Origin": "http://localhost:3000"})
    assert r.headers["Access-Control-Allow-Origin"] == "http://localhost:3000"
