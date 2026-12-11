from __future__ import annotations

from flask import Flask

from src.routes.behaviors_routes import behaviors_bp
from src.routes.meta_routes import meta_bp
from src.routes.visual_routes import visual_bp


def register_routes(app: Flask) -> None:
    app.register_blueprint(meta_bp)
    app.register_blueprint(behaviors_bp)
    app.register_blueprint(visual_bp)
