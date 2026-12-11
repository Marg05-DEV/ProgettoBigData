from __future__ import annotations

import importlib
import os
import shutil
import tempfile
from pathlib import Path
from typing import List, Optional

from flask import Flask, jsonify, render_template, request

import config.strings as app_strings_module

from backend.analytics import (
    compare_behaviors,
    compute_behavior_centric_distribution,
    compute_behavior_detail,
    compute_behavior_network_and_quadrant,
    compute_behavior_navigation_step,
    compute_behaviors_analysis,
    compute_regression_tree_analysis,
    compute_situation_table,
    compute_tripartite_zones,
)
from backend.data_loader import DataStore

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DATA_DIR = Path(os.environ.get("DATA_DIR", str(BASE_DIR / "data")))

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


_STORE: Optional[DataStore] = None


def get_store() -> DataStore:
    global _STORE
    if _STORE is None:
        _STORE = DataStore(str(DEFAULT_DATA_DIR))
    return _STORE


def _parse_partition_params(store: DataStore):
    cfg_idx = int(request.args.get("cfg_idx", 0))
    all_kpis = store.get_kpis_for_cfg(cfg_idx)
    kpi_key = request.args.get("kpi", store.primary_kpi)
    if kpi_key not in all_kpis:
        kpi_key = store.primary_kpi
    method = request.args.get("method", "quantile")
    try:
        threshold_pct = float(request.args.get("threshold_pct", 5.0))
    except ValueError:
        threshold_pct = 5.0
    try:
        k_sigma = float(request.args.get("k_sigma", 1.96))
    except ValueError:
        k_sigma = 1.96
    custom_low = request.args.get("custom_low", None)
    custom_high = request.args.get("custom_high", None)
    c_low = float(custom_low) if custom_low not in (None, "") else None
    c_high = float(custom_high) if custom_high not in (None, "") else None

    values = all_kpis[kpi_key]["values"]
    partition = compute_tripartite_zones(
        values=values,
        method=method,
        threshold_pct=threshold_pct,
        k_sigma=k_sigma,
        custom_low=c_low,
        custom_high=c_high,
    )
    return kpi_key, partition, all_kpis


@app.route("/")
def index():
    # Reload config/strings.py on page load so manual edits to scientific strings apply immediately on refresh
    importlib.reload(app_strings_module)
    return render_template("index.html", s=app_strings_module.STRINGS)


@app.route("/api/meta", methods=["GET"])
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


@app.route("/api/phase1/distribution", methods=["GET"])
def api_distribution():
    store = get_store()
    kpi_key, partition, all_kpis = _parse_partition_params(store)
    kpi_meta = all_kpis[kpi_key]
    return jsonify({
        "status": "ok",
        "kpi": {
            "key": kpi_meta["key"],
            "label": kpi_meta["label"],
            "short_label": kpi_meta["short_label"],
            "unit": kpi_meta["unit"],
            "is_binary": kpi_meta.get("is_binary", False),
        },
        "partition": {
            "is_binary": partition.get("is_binary", False),
            "method": partition["method"],
            "threshold_pct": partition["threshold_pct"],
            "left_tail_pct": partition["left_tail_pct"],
            "right_tail_pct": partition["right_tail_pct"],
            "k_sigma": partition["k_sigma"],
            "low_cut": round(partition["low_cut"], 2),
            "high_cut": round(partition["high_cut"], 2),
            "mean": round(partition["mean"], 2),
            "std": round(partition["std"], 2),
            "median": round(partition["median"], 2),
            "min": round(partition["min"], 2),
            "max": round(partition["max"], 2),
            "zones": {
                zk: {
                    "key": zv["key"],
                    "label": zv["label"],
                    "short_label": zv["short_label"],
                    "count": zv["count"],
                    "pct": zv["pct"],
                }
                for zk, zv in partition["zones"].items()
            },
            "distribution_bins": partition["distribution_bins"],
        },
    })


@app.route("/api/phase1/situation-table", methods=["GET"])
def api_situation_table():
    store = get_store()
    cfg_idx = int(request.args.get("cfg_idx", 0))
    kpi_key, partition, _ = _parse_partition_params(store)

    zones_param = request.args.get("zones", "low,mid,high")
    zone_filter = [z.strip() for z in zones_param.split(",") if z.strip()]
    pe_search = request.args.get("search", "")
    sort_by = request.args.get("sort_by", "pe_idx")
    sort_dir = request.args.get("sort_dir", "asc")
    offset = int(request.args.get("offset", 0))
    limit = int(request.args.get("limit", 100))
    max_cols = int(request.args.get("max_cols", 60))

    table_data = compute_situation_table(
        store=store,
        cfg_idx=cfg_idx,
        kpi_key=kpi_key,
        partition=partition,
        zone_filter=zone_filter,
        pe_search=pe_search,
        sort_by=sort_by,
        sort_dir=sort_dir,
        offset=offset,
        limit=limit,
        max_behavior_cols=max_cols,
    )
    return jsonify({"status": "ok", **table_data})


@app.route("/api/phase2/behaviors", methods=["GET"])
def api_behaviors():
    store = get_store()
    cfg_idx = int(request.args.get("cfg_idx", 0))
    kpi_key, partition, _ = _parse_partition_params(store)

    zones_param = request.args.get("zones", "low,mid,high")
    active_zones = [z.strip() for z in zones_param.split(",") if z.strip()]
    sort_by = request.args.get("sort_by", "S")
    sort_dir = request.args.get("sort_dir", "desc")
    sort_zone = request.args.get("sort_zone", None)

    result = compute_behaviors_analysis(
        store=store,
        cfg_idx=cfg_idx,
        kpi_key=kpi_key,
        partition=partition,
        active_zones=active_zones,
        sort_by=sort_by,
        sort_dir=sort_dir,
        sort_zone=sort_zone,
    )
    return jsonify({"status": "ok", **result})


@app.route("/api/phase3/behavior/<int:cfg_idx>/<int:behavior_idx>", methods=["GET"])
def api_behavior_detail(cfg_idx: int, behavior_idx: int):
    store = get_store()
    kpi_key, partition, _ = _parse_partition_params(store)
    detail = compute_behavior_detail(
        store=store,
        cfg_idx=cfg_idx,
        behavior_idx=behavior_idx,
        kpi_key=kpi_key,
        partition=partition,
    )
    return jsonify({"status": "ok", **detail})


@app.route("/api/phase3/compare", methods=["GET"])
def api_compare():
    store = get_store()
    cfg_idx = int(request.args.get("cfg_idx", 0))
    kpi_key, partition, _ = _parse_partition_params(store)
    ids_param = request.args.get("ids", "0,1")
    indices: List[int] = []
    for part in ids_param.split(","):
        part = part.strip()
        if part.isdigit():
            indices.append(int(part))
    result = compare_behaviors(
        store=store,
        cfg_idx=cfg_idx,
        behavior_indices=indices,
        kpi_key=kpi_key,
        partition=partition,
    )
    return jsonify({"status": "ok", **result})


@app.route("/api/behavior-distribution", methods=["GET"])
def api_behavior_distribution():
    store = get_store()
    cfg_idx = int(request.args.get("cfg_idx", 0))
    try:
        k_sigma = float(request.args.get("k_sigma", 1.0))
    except ValueError:
        k_sigma = 1.0
    result = compute_behavior_centric_distribution(
        store=store,
        cfg_idx=cfg_idx,
        k_sigma=k_sigma,
    )
    return jsonify({"status": "ok", **result})


@app.route("/api/regression-tree", methods=["GET"])
def api_regression_tree():
    store = get_store()
    cfg_idx = int(request.args.get("cfg_idx", 0))
    max_depth = int(request.args.get("max_depth", 3))
    min_leaf = int(request.args.get("min_samples_leaf", 25))
    result = compute_regression_tree_analysis(
        store=store,
        cfg_idx=cfg_idx,
        max_depth=max_depth,
        min_samples_leaf=min_leaf,
    )
    return jsonify(result)


@app.route("/api/behavior-visual-analysis", methods=["GET"])
def api_behavior_visual_analysis():
    store = get_store()
    cfg_idx = int(request.args.get("cfg_idx", 0))
    try:
        min_jaccard = float(request.args.get("min_jaccard", 0.25))
    except ValueError:
        min_jaccard = 0.25
    try:
        k_sigma = float(request.args.get("k_sigma", 1.0))
    except ValueError:
        k_sigma = 1.0
    result = compute_behavior_network_and_quadrant(
        store=store,
        cfg_idx=cfg_idx,
        min_jaccard=min_jaccard,
        k_sigma=k_sigma,
    )
    return jsonify(result)


@app.route("/api/behavior-navigation-step", methods=["GET"])
def api_behavior_navigation_step():
    store = get_store()
    cfg_idx = int(request.args.get("cfg_idx", 0))
    raw_path = request.args.get("path", "").strip()
    path: list[int] = []
    if raw_path:
        for part in raw_path.split(","):
            part = part.strip()
            if part:
                try:
                    path.append(int(part))
                except ValueError:
                    pass
    try:
        k_sigma = float(request.args.get("k_sigma", 1.0))
    except ValueError:
        k_sigma = 1.0
    raw_excl = request.args.get("exclude_redundant", "1").strip().lower()
    exclude_redundant = raw_excl not in ("0", "false", "no")
    result = compute_behavior_navigation_step(
        store=store,
        cfg_idx=cfg_idx,
        path=path,
        k_sigma=k_sigma,
        exclude_redundant=exclude_redundant,
    )
    return jsonify(result)


@app.route("/api/reload-folder", methods=["POST"])
def api_reload_folder():
    global _STORE
    payload = request.get_json(silent=True) or {}
    folder = payload.get("folder", str(DEFAULT_DATA_DIR))
    try:
        _STORE = DataStore(folder)
        return jsonify({"status": "ok", "data_dir": str(_STORE.data_dir)})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 400


@app.route("/api/upload-bundle", methods=["POST"])
def api_upload_bundle():
    global _STORE
    files = request.files.getlist("files")
    if not files:
        return jsonify({"status": "error", "message": "Nessun file selezionato"}), 400

    upload_dir = Path(tempfile.mkdtemp(prefix="ocel_bigdata_"))
    for f in files:
        if f.filename:
            safe_name = Path(f.filename).name
            f.save(str(upload_dir / safe_name))

    try:
        _STORE = DataStore(str(upload_dir))
        return jsonify({"status": "ok", "data_dir": str(_STORE.data_dir)})
    except Exception as e:
        shutil.rmtree(upload_dir, ignore_errors=True)
        return jsonify({"status": "error", "message": str(e)}), 400


if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8050"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    print(f"[Big Data OCPM Tool] Loading dataset from: {DEFAULT_DATA_DIR}")
    get_store()
    print(f"[Big Data OCPM Tool] Server starting on http://127.0.0.1:{port}")
    app.run(host=host, port=port, debug=debug)


