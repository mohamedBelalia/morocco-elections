"""REST API — every endpoint is read-only and returns JSON.

GET /api/health
GET /api/meta
GET /api/overview?year=2021                         KPIs + party results + insights
GET /api/trends                                     all years (summary, party shares, volatility, flips)
GET /api/regions?year=2021
GET /api/constituencies?year=2021&region=…&q=…&party=…&flipped=1
GET /api/constituencies/<circ_id>
GET /api/parties/<code>?year=2021
GET /api/governments                                governments and their party composition
GET /api/simulate?year=2021&quota=valid&threshold=0.03   seat simulator (local lists)
GET /api/stats?year=2021                            descriptive statistics (92 constituencies)
POST /api/ask  {"question": "...", "history": [...]}    election assistant (RAG, OpenAI)
GET /api/quality                                    pipeline report
GET /api/download/<table>.csv                       processed table
"""
from __future__ import annotations

from flask import Blueprint, current_app, jsonify, request, send_from_directory

from app.data_store import TABLES, DataNotReady
from app.services import analytics, insights, rag, statistics

bp = Blueprint("api", __name__, url_prefix="/api")


def store():
    return current_app.extensions["data_store"]


@bp.errorhandler(DataNotReady)
def _not_ready(err):
    return jsonify(error=str(err)), 503


@bp.errorhandler(ValueError)
def _bad_request(err):
    return jsonify(error=str(err)), 400


@bp.errorhandler(analytics.NotFound)
def _not_found(err):
    return jsonify(error=f"Not found: {err}"), 404


@bp.get("/health")
def health():
    try:
        return jsonify(status="ok", data=True, years=store().years())
    except DataNotReady as e:
        return jsonify(status="ok", data=False, hint=str(e))


@bp.get("/meta")
def meta():
    return jsonify(analytics.meta(store()))


@bp.get("/overview")
def overview():
    s = store()
    year = analytics.resolve_year(s, request.args.get("year"))
    payload = analytics.national(s, year)
    payload["insights"] = insights.build(s, year)
    return jsonify(payload)


@bp.get("/trends")
def trends():
    return jsonify(analytics.trends(store()))


@bp.get("/regions")
def regions():
    s = store()
    return jsonify(analytics.regions(s, analytics.resolve_year(s, request.args.get("year"))))


@bp.get("/constituencies")
def constituencies():
    s = store()
    a = request.args
    year = analytics.resolve_year(s, a.get("year"))
    return jsonify(analytics.constituencies(s, year, a.get("region") or None, a.get("q") or None,
                                            a.get("party") or None, a.get("flipped") in ("1", "true")))


@bp.get("/constituencies/<circ_id>")
def constituency(circ_id: str):
    return jsonify(analytics.constituency_detail(store(), circ_id))


@bp.get("/parties/<code>")
def party(code: str):
    s = store()
    return jsonify(analytics.party_profile(s, code, analytics.resolve_year(s, request.args.get("year"))))


@bp.get("/governments")
def governments():
    return jsonify(analytics.governments(store()))


@bp.get("/simulate")
def simulate():
    s = store()
    a = request.args
    year = analytics.resolve_year(s, a.get("year"))
    try:
        threshold = float(a.get("threshold", 0))
    except ValueError as exc:
        raise ValueError("threshold must be a number") from exc
    return jsonify(analytics.simulate(s, year, a.get("quota", "valid"), threshold))


@bp.get("/stats")
def stats():
    s = store()
    return jsonify(statistics.build(s, analytics.resolve_year(s, request.args.get("year"))))


@bp.errorhandler(rag.AssistantUnavailable)
def _assistant_unavailable(err):
    return jsonify(error=str(err)), 503


@bp.post("/ask")
def ask():
    body = request.get_json(silent=True) or {}
    try:
        return jsonify(rag.assistant_for(store()).ask(body.get("question", ""), body.get("history")))
    except (rag.AssistantUnavailable, ValueError, DataNotReady):
        raise
    except Exception as exc:  # OpenAI / network errors
        current_app.logger.exception("assistant failed")
        return jsonify(error=f"L'assistant n'a pas pu répondre ({type(exc).__name__}). Réessayez."), 502


@bp.get("/quality")
def quality():
    return jsonify(analytics.quality(store()))


@bp.get("/download/<name>.csv")
def download(name: str):
    if name not in TABLES:
        raise analytics.NotFound(f"table '{name}'")
    return send_from_directory(store().dir, f"{name}.csv", as_attachment=True, mimetype="text/csv")
