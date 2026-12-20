from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Set, Tuple

from src.dataset.behavior_narrative import generate_behavior_narrative_html
from src.dataset.behavior_uml_graph import behavior_to_petri_net_and_dag
from src.dataset.dataset_store import DataStore
from src.analytics.kpi_helpers import _compute_behavior_stats_for_cohort


def compute_behavior_detail(
    store: DataStore,
    cfg_idx: int,
    behavior_idx: int,
    kpi_key: str,
    partition: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Phase 3 & Mockup 2.1: Full inspection of a single Behavior:
    - Object-Centric Petri Net (OCPN) & DAG representations for Cytoscape
    - Parametric domain-agnostic description card (4 sections)
    - KPI cards: Support, Mean TC, TC w/out B, TC_comp - TC (both global and per zone)
    - Scatter data (PE index vs KPI with behavior vs without) and Pie chart data (PE % across Low / Mid / High zones)
    """
    runs = getattr(store.bundle, "cfg_runs", [])
    if not (0 <= cfg_idx < len(runs)):
        raise IndexError("Invalid configuration index")
    run = runs[cfg_idx]
    patterns = getattr(run, "patterns", [])
    if not (0 <= behavior_idx < len(patterns)):
        raise IndexError("Invalid behavior index")

    pat = patterns[behavior_idx]
    beh_id = f"B{behavior_idx + 1}"
    cfg_tuple = tuple(run.cfg)
    cfg_label = store.get_configurations()[cfg_idx]["label"]
    graphs_and_desc = behavior_to_petri_net_and_dag(
        pat.pattern, beh_id, cfg_label, store=store, cfg_tuple=cfg_tuple, pat=pat
    )

    all_kpis = store.get_kpis_for_cfg(cfg_idx)
    kpi_info = all_kpis.get(kpi_key, all_kpis[store.primary_kpi])
    kpi_vals = kpi_info["values"]
    cost_vals = store.kpis.get("C", {}).get("values", [0.0] * store.n_executions)

    beh_set = set(getattr(pat, "in_exec_idx", []))
    all_pe_set = set(range(store.n_executions))
    global_stats = _compute_behavior_stats_for_cohort(beh_set, all_pe_set, kpi_vals, cost_vals)

    zone_stats = {}
    for z_k in ("low", "mid", "high"):
        z_set = set(partition["zones"][z_k]["indices"])
        st = _compute_behavior_stats_for_cohort(beh_set, z_set, kpi_vals, cost_vals)
        zone_stats[z_k] = st

    # Sample scatter points for the chart (PEs with Behavior vs PEs without Behavior)
    pe_zones = partition["pe_zone"]
    scatter_in = []
    scatter_out = []
    step_in = max(1, len(beh_set) // 150)
    out_list = sorted(all_pe_set.difference(beh_set))
    step_out = max(1, len(out_list) // 150)

    for idx_pos, pe_i in enumerate(sorted(beh_set)):
        if idx_pos % step_in == 0:
            scatter_in.append({
                "x": pe_i + 1,
                "y": round(kpi_vals[pe_i], 2),
                "pe_id": store.pe_ids[pe_i],
                "zone": pe_zones[pe_i],
                "cost": round(cost_vals[pe_i], 2),
            })
    for idx_pos, pe_i in enumerate(out_list):
        if idx_pos % step_out == 0:
            scatter_out.append({
                "x": pe_i + 1,
                "y": round(kpi_vals[pe_i], 2),
                "pe_id": store.pe_ids[pe_i],
                "zone": pe_zones[pe_i],
                "cost": round(cost_vals[pe_i], 2),
            })

    # Classification badge (Core / Frequente / Variante Comune / Caso Raro)
    freq_pct = global_stats["support_pct"]
    if freq_pct >= 40.0:
        classification = "Comportamento Core (Dominante)"
    elif freq_pct >= 15.0:
        classification = "Comportamento Frequente"
    elif freq_pct >= 5.0:
        classification = "Variante Comune"
    else:
        classification = "Caso Raro / Eccezione"

    # Compute exact 100% subset / superset inclusion relations
    included_in: List[Dict[str, Any]] = []
    contains: List[Dict[str, Any]] = []
    curr_len = len(beh_set)
    if curr_len > 0:
        for other_idx, other_pat in enumerate(patterns):
            if other_idx == behavior_idx:
                continue
            other_set = set(getattr(other_pat, "in_exec_idx", []))
            other_len = len(other_set)
            if other_len == 0:
                continue
            inter = len(beh_set.intersection(other_set))
            if inter == 0:
                continue
            if inter == curr_len and other_len >= curr_len:
                included_in.append({
                    "behavior_idx": other_idx,
                    "id": f"B{other_idx + 1}",
                    "S": other_len,
                    "inter": inter,
                    "coverage_pct": 100.0,
                    "share_of_other_pct": round(100.0 * inter / other_len, 1),
                    "is_exact": True,
                    "is_equivalent": inter == other_len,
                })
            elif inter == other_len and other_len < curr_len:
                contains.append({
                    "behavior_idx": other_idx,
                    "id": f"B{other_idx + 1}",
                    "S": other_len,
                    "inter": inter,
                    "coverage_pct": 100.0,
                    "share_of_curr_pct": round(100.0 * inter / curr_len, 1),
                    "is_exact": True,
                })
    included_in.sort(key=lambda x: (x["S"], x["behavior_idx"]))
    contains.sort(key=lambda x: (-x["S"], x["behavior_idx"]))

    # Natural-language narrative (Part 1, 5.2)
    all_acts = list(getattr(store, "activity_object_types", {}).keys())
    desc_out = dict(graphs_and_desc["description"])
    desc_out["narrative_html"] = generate_behavior_narrative_html(
        graphs_and_desc["dag"],
        all_activities=all_acts,
        object_types=store.types,
    )

    return {
        "cfg_idx": cfg_idx,
        "behavior_idx": behavior_idx,
        "id": beh_id,
        "name": f"Behavior{behavior_idx + 1}",
        "classification": classification,
        "kpi": {
            "key": kpi_info["key"],
            "label": kpi_info["label"],
            "unit": kpi_info["unit"],
        },
        "global_stats": global_stats,
        "zone_stats": zone_stats,
        "scatter": {
            "with_behavior": scatter_in,
            "without_behavior": scatter_out,
        },
        "ocpn": graphs_and_desc["ocpn"],
        "dag": graphs_and_desc["dag"],
        "description": desc_out,
        "inclusions": {
            "included_in": included_in,
            "contains": contains,
            "total_pe": store.n_executions,
        },
    }


