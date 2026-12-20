from __future__ import annotations

from typing import List

from flask import Blueprint, jsonify, request

from src.dataset.dataset_store import DataStore, get_store
from src.analytics.modal_behavior_detail import compute_behavior_detail
from src.analytics.modal_compare_venn import compare_behaviors
from src.analytics.tab1_behaviors_list import (
    compute_behavior_centric_distribution,
    compute_behaviors_analysis,
    compute_situation_table,
)
from src.analytics.kpi_helpers import compute_tripartite_zones

behaviors_bp = Blueprint("behaviors_routes", __name__)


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


@behaviors_bp.route("/api/phase1/distribution", methods=["GET"])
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


@behaviors_bp.route("/api/phase1/situation-table", methods=["GET"])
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


@behaviors_bp.route("/api/phase2/behaviors", methods=["GET"])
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


@behaviors_bp.route("/api/phase3/behavior/<int:cfg_idx>/<int:behavior_idx>", methods=["GET"])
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


@behaviors_bp.route("/api/phase3/compare", methods=["GET"])
def api_compare():
    store = get_store()
    cfg_idx = int(request.args.get("cfg_idx", 0))
    raw_cfg_b = request.args.get("cfg_b", None)
    other_cfg_idx = int(raw_cfg_b) if (raw_cfg_b is not None and raw_cfg_b.strip().isdigit()) else None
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
        other_cfg_idx=other_cfg_idx,
    )
    return jsonify({"status": "ok", **result})


@behaviors_bp.route("/api/behavior-distribution", methods=["GET"])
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
