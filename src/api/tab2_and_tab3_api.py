from __future__ import annotations

from flask import Blueprint, jsonify, request

from src.dataset.dataset_store import get_store
from src.analytics.tab2_exploration import (
    compute_behavior_navigation_step,
    compute_behavior_network_and_quadrant,
)
from src.analytics.tab4_inclusion_hierarchy import compute_inclusion_hierarchy
from src.analytics.tab5_cross_config import compute_cross_config_analysis
from src.analytics.regression_tree import (
    compute_regression_tree,
    compute_split_attribute_profile,
)

visual_bp = Blueprint("visual_routes", __name__)


@visual_bp.route("/api/behavior-visual-analysis", methods=["GET"])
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


@visual_bp.route("/api/behavior-navigation-step", methods=["GET"])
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


@visual_bp.route("/api/inclusion-hierarchy", methods=["GET"])
def api_inclusion_hierarchy():
    store = get_store()
    cfg_idx = int(request.args.get("cfg_idx", 0))
    try:
        min_support = int(request.args.get("min_support", 0))
    except ValueError:
        min_support = 0
    rel_filter = request.args.get("relation_filter", "all").strip().lower()
    if rel_filter not in ("all", "structural", "empirical"):
        rel_filter = "all"
    result = compute_inclusion_hierarchy(
        store=store,
        cfg_idx=cfg_idx,
        min_support=min_support,
        relation_filter=rel_filter,
    )
    return jsonify(result)


@visual_bp.route("/api/cross-config-analysis", methods=["GET"])
def api_cross_config_analysis():
    store = get_store()
    cfg_idx = int(request.args.get("cfg_idx", 0))
    behavior_idx = int(request.args.get("behavior_idx", 0))
    try:
        limit = int(request.args.get("limit", 30))
    except ValueError:
        limit = 30
    try:
        offset = int(request.args.get("offset", 0))
    except ValueError:
        offset = 0
    result = compute_cross_config_analysis(
        store=store,
        cfg_idx=cfg_idx,
        behavior_idx=behavior_idx,
        limit=limit,
        offset=offset,
    )
    return jsonify(result)


@visual_bp.route("/api/regression-tree", methods=["POST"])
def api_regression_tree():
    store = get_store()
    payload = request.get_json(silent=True) or {}
    cfg_idx = int(payload.get("cfg_idx", 0))
    max_depth = int(payload.get("max_depth", 3))
    min_leaf = int(payload.get("min_leaf", 30))
    raw_forced = payload.get("forced_root_idx", None)
    forced_root_idx = None
    if raw_forced is not None and str(raw_forced).strip() not in ("", "auto", "None"):
        try:
            forced_root_idx = int(raw_forced)
        except ValueError:
            forced_root_idx = None
    subset_pe_idxs = payload.get("pe_idxs", None)
    if isinstance(subset_pe_idxs, list):
        subset_pe_idxs = [int(x) for x in subset_pe_idxs]
    else:
        subset_pe_idxs = None
    try:
        min_var_red_pct = float(payload.get("min_var_red_pct", 5.0))
    except (TypeError, ValueError):
        min_var_red_pct = 5.0
    expanded_paths = payload.get("expanded_paths", None)
    if isinstance(expanded_paths, list):
        expanded_paths = [str(x) for x in expanded_paths]
    else:
        expanded_paths = None

    result = compute_regression_tree(
        store=store,
        cfg_idx=cfg_idx,
        max_depth=max_depth,
        min_leaf=min_leaf,
        forced_root_idx=forced_root_idx,
        subset_pe_idxs=subset_pe_idxs,
        min_var_red_pct=min_var_red_pct,
        expanded_paths=expanded_paths,
    )
    return jsonify(result)


@visual_bp.route("/api/split-profile", methods=["POST"])
def api_split_profile():
    store = get_store()
    payload = request.get_json(silent=True) or {}
    pe_idxs = payload.get("pe_idxs", [])
    if not isinstance(pe_idxs, list):
        pe_idxs = []
    sort_by = str(payload.get("sort_by", "lift")).strip().lower()
    if sort_by not in ("lift", "count", "tc"):
        sort_by = "lift"
    result = compute_split_attribute_profile(
        store=store,
        pe_idxs=[int(x) for x in pe_idxs],
        sort_by=sort_by,
    )
    return jsonify(result)
