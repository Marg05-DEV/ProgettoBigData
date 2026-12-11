from __future__ import annotations

from flask import Flask

from src.api.tab1_and_modals_api import behaviors_bp
from src.api.app_and_dataset_api import meta_bp
from src.api.tab2_and_tab3_api import visual_bp


def register_routes(app: Flask) -> None:
    app.register_blueprint(meta_bp)
    app.register_blueprint(behaviors_bp)
    app.register_blueprint(visual_bp)
