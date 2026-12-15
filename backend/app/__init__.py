"""Flask application factory."""
from __future__ import annotations

import os
from pathlib import Path

from flask import Flask, jsonify, request

from app.data_store import DataStore
from pipeline import config as pconfig


def create_app(processed_dir: str | Path | None = None) -> Flask:
    app = Flask(__name__)
    app.json.ensure_ascii = False  # keep Arabic / accented names readable
    app.json.sort_keys = False

    processed = Path(processed_dir or os.getenv("PROCESSED_DIR") or pconfig.PROCESSED_DIR)
    app.extensions["data_store"] = DataStore(processed)

    allowed = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]

    @app.after_request
    def cors(resp):
        origin = request.headers.get("Origin")
        if origin and ("*" in allowed or origin in allowed):
            resp.headers["Access-Control-Allow-Origin"] = origin
            resp.headers["Vary"] = "Origin"
            resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
            resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
        return resp

    from app.routes.api import bp
    app.register_blueprint(bp)

    @app.get("/")
    def index():
        return jsonify(name="Morocco elections API", docs="/api/health, /api/meta, /api/overview …")

    return app
