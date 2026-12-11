from __future__ import annotations

import os

from flask import Flask

from src.dataset.dataset_store import DEFAULT_DATA_DIR, get_store
from src.api import register_routes

app = Flask(__name__, static_folder="static", template_folder="templates")
app.config["MAX_CONTENT_LENGTH"] = 250 * 1024 * 1024  # 250 MB upload support
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0
app.config["TEMPLATES_AUTO_RELOAD"] = True


@app.after_request
def add_no_cache_headers(response):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response


register_routes(app)


if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8050"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    print(f"[Big Data OCPM Tool] Loading dataset from: {DEFAULT_DATA_DIR}")
    get_store()
    print(f"[Big Data OCPM Tool] Server starting on http://127.0.0.1:{port}")
    app.run(host=host, port=port, debug=debug)
