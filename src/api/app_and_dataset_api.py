from __future__ import annotations

import importlib
import shutil
import tempfile
from pathlib import Path

from flask import Blueprint, jsonify, render_template, request

import config.strings as app_strings_module
from src.dataset.dataset_store import DEFAULT_DATA_DIR, DataStore, get_store, set_store

meta_bp = Blueprint("meta_routes", __name__)


@meta_bp.route("/")
def index():
    # Reload config/strings.py on page load so manual edits to UI strings apply immediately on refresh
    importlib.reload(app_strings_module)
    return render_template("index.html", s=app_strings_module.STRINGS)


@meta_bp.route("/api/meta", methods=["GET"])
def api_meta():
    store = get_store()
    configs = store.get_configurations()
    all_kpis = store.get_kpis_for_cfg(0)
    kpis = [
        {
            "key": k["key"],
            "label": k["label"],
            "short_label": k["short_label"],
            "unit": k["unit"],
            "description": k["description"],
            "is_binary": k.get("is_binary", False),
        }
        for k in all_kpis.values()
    ]
    return jsonify({
        "status": "ok",
        "data_dir": str(store.data_dir),
        "pkl_file": store.pkl_path.name if store.pkl_path else None,
        "sqlite_file": store.sqlite_path.name if store.sqlite_path else None,
        "leading_type": store.leading_type,
        "types": store.types,
        "level_names": store.level_names,
        "level_dag": store.level_dag,
        "object_colors": store.object_colors,
        "n_executions": store.n_executions,
        "n_events": int(getattr(store.bundle, "n_events", 0)),
        "n_objects": int(getattr(store.bundle, "n_objects", 0)),
        "primary_kpi": store.primary_kpi,
        "kpis": kpis,
        "configurations": configs,
        "ocel_stats": store.ocel_stats,
        "csv_summary": store.csv_summary,
    })


@meta_bp.route("/api/reload-folder", methods=["POST"])
def api_reload_folder():
    payload = request.get_json(silent=True) or {}
    folder = payload.get("folder", str(DEFAULT_DATA_DIR))
    try:
        new_store = set_store(DataStore(folder))
        return jsonify({"status": "ok", "data_dir": str(new_store.data_dir)})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 400


@meta_bp.route("/api/upload-bundle", methods=["POST"])
def api_upload_bundle():
    files = request.files.getlist("files")
    if not files:
        return jsonify({"status": "error", "message": "Nessun file selezionato"}), 400

    upload_dir = Path(tempfile.mkdtemp(prefix="ocel_bigdata_"))
    for f in files:
        if f.filename:
            safe_name = Path(f.filename).name
            f.save(str(upload_dir / safe_name))

    try:
        new_store = set_store(DataStore(str(upload_dir)))
        return jsonify({"status": "ok", "data_dir": str(new_store.data_dir)})
    except Exception as e:
        shutil.rmtree(upload_dir, ignore_errors=True)
        return jsonify({"status": "error", "message": str(e)}), 400
