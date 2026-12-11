from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Set, Tuple

from src.dataset.behavior_uml_graph import behavior_to_petri_net_and_dag
from src.dataset.dataset_store import DataStore
from src.analytics.kpi_helpers import (
    _compute_behavior_stats_for_cohort,
    _mean_std,
    compute_tripartite_zones,
)


def compute_situation_table(
    store: DataStore,
    cfg_idx: int,
    kpi_key: str,
    partition: Dict[str, Any],
    zone_filter: Optional[List[str]] = None,
    pe_search: str = "",
    sort_by: str = "pe_idx",
    sort_dir: str = "asc",
    offset: int = 0,
    limit: int = 100,
    max_behavior_cols: int = 50,
) -> Dict[str, Any]:
    """
    Builds the Phase 1 Situation Table (PE x B^gamma + KPI columns: TC, C, S).
    Supports pagination and horizontal scrolling over behavior columns.
    """
    runs = getattr(store.bundle, "cfg_runs", [])
    if not (0 <= cfg_idx < len(runs)):
        cfg_idx = 0
    run = runs[cfg_idx]
    patterns = getattr(run, "patterns", [])
    n_behaviors = len(patterns)

    # Precompute behavior membership sets and behavior support per PE
    beh_sets: List[Set[int]] = [set(getattr(p, "in_exec_idx", [])) for p in patterns]
    pe_behavior_count = [0] * store.n_executions
    for b_set in beh_sets:
        for pe_i in b_set:
            if 0 <= pe_i < store.n_executions:
                pe_behavior_count[pe_i] += 1

    tc_vals = store.kpis.get("TC", {}).get("values", [0.0] * store.n_executions)
    c_vals = store.kpis.get("C", {}).get("values", [0.0] * store.n_executions)
    all_kpis = store.get_kpis_for_cfg(cfg_idx)
    selected_kpi_vals = all_kpis.get(kpi_key, all_kpis[store.primary_kpi])["values"]
    pe_zones = partition["pe_zone"]

    allowed_zones = set(zone_filter) if zone_filter else {"low", "mid", "high"}
    search_q = pe_search.strip().lower()

    # Filter PE indices
    filtered_pe: List[int] = []
    for i in range(store.n_executions):
        z = pe_zones[i] if i < len(pe_zones) else "mid"
        if z not in allowed_zones:
            continue
        if search_q:
            pe_id_str = store.pe_ids[i].lower()
            lead_str = store.pe_meta[i]["leading_object"].lower()
            if search_q not in pe_id_str and search_q not in lead_str:
                continue
        filtered_pe.append(i)

    # Sort PE indices
    reverse = sort_dir.lower() == "desc"
    if sort_by == "TC":
        filtered_pe.sort(key=lambda i: tc_vals[i], reverse=reverse)
    elif sort_by == "C":
        filtered_pe.sort(key=lambda i: c_vals[i], reverse=reverse)
    elif sort_by == "S":
        filtered_pe.sort(key=lambda i: pe_behavior_count[i], reverse=reverse)
    elif sort_by.startswith("B") and sort_by[1:].isdigit():
        b_idx = int(sort_by[1:]) - 1
        if 0 <= b_idx < n_behaviors:
            b_set = beh_sets[b_idx]
            filtered_pe.sort(key=lambda i: (1 if i in b_set else 0, tc_vals[i]), reverse=reverse)
    else:
        filtered_pe.sort(reverse=reverse)

    total_filtered = len(filtered_pe)
    sliced_pe = filtered_pe[offset: offset + limit]

    n_cols = min(n_behaviors, max_behavior_cols)
    behavior_headers = []
    for b_i in range(n_cols):
        p = patterns[b_i]
        behavior_headers.append({
            "behavior_idx": b_i,
            "id": f"B{b_i + 1}",
            "support_global": int(getattr(p, "support", len(beh_sets[b_i]))),
        })

    rows = []
    for pe_i in sliced_pe:
        features = ["Y" if pe_i in beh_sets[b_i] else "N" for b_i in range(n_cols)]
        rows.append({
            "pe_idx": pe_i,
            "pe_id": store.pe_ids[pe_i],
            "leading_object": store.pe_meta[pe_i]["leading_object"],
            "zone": pe_zones[pe_i],
            "features": features,
            "TC": round(tc_vals[pe_i], 2),
            "C": round(c_vals[pe_i], 2),
            "S": pe_behavior_count[pe_i],
            "kpi_selected": round(selected_kpi_vals[pe_i], 2),
        })

    return {
        "cfg_idx": cfg_idx,
        "total_executions": store.n_executions,
        "total_filtered": total_filtered,
        "offset": offset,
        "limit": limit,
        "n_behaviors_total": n_behaviors,
        "n_behavior_cols_shown": n_cols,
        "behavior_headers": behavior_headers,
        "rows": rows,
    }




def compute_behaviors_analysis(
    store: DataStore,
    cfg_idx: int,
    kpi_key: str,
    partition: Dict[str, Any],
    active_zones: List[str],
    sort_by: str = "S",
    sort_dir: str = "desc",
    sort_zone: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Computes Phase 2 & Mockup 2.1 / 2.2:
    - Behavior list with global and per-zone metrics: S, TC, TC_comp, TC_comp - TC
    - Multi-band (1, 2, or 3 zones selected) aggregated KPIs and comparative columns
    - Synthetic dashboard cards:
      * Behaviors with S > 0 (e.g. '34 su N')
      * Supporto medio
      * TC medio
      * TC_comp medio
      * TC_comp - TC medio
      * Behavioral density (avg behaviors per PE in zone)
    """
    runs = getattr(store.bundle, "cfg_runs", [])
    if not (0 <= cfg_idx < len(runs)):
        cfg_idx = 0
    run = runs[cfg_idx]
    patterns = getattr(run, "patterns", [])
    n_behaviors = len(patterns)

    all_kpis = store.get_kpis_for_cfg(cfg_idx)
    kpi_info = all_kpis.get(kpi_key, all_kpis[store.primary_kpi])
    kpi_vals = kpi_info["values"]
    cost_vals = store.kpis.get("C", {}).get("values", [0.0] * store.n_executions)

    all_pe_set = set(range(store.n_executions))
    zone_sets: Dict[str, Set[int]] = {
        z_key: set( partition["zones"][z_key]["indices"] )
        for z_key in ("low", "mid", "high")
    }

    if not active_zones:
        active_zones = ["low", "mid", "high"]
    valid_zones = [z for z in active_zones if z in ("low", "mid", "high")]
    if not valid_zones:
        valid_zones = ["low", "mid", "high"]

    # Combined cohort of all selected zones
    combined_pe_set: Set[int] = set()
    for z in valid_zones:
        combined_pe_set.update(zone_sets[z])

    cfg_tuple = tuple(run.cfg)
    cfg_label = store.get_configurations()[cfg_idx]["label"]

    behaviors_out: List[Dict[str, Any]] = []
    for b_idx, pat in enumerate(patterns):
        beh_id = f"B{b_idx + 1}"
        beh_set = set(getattr(pat, "in_exec_idx", []))
        meta = behavior_to_petri_net_and_dag(
            pat.pattern, beh_id, cfg_label, store=store, cfg_tuple=cfg_tuple, pat=pat
        )["description"]

        global_stats = _compute_behavior_stats_for_cohort(beh_set, all_pe_set, kpi_vals, cost_vals)
        selected_stats = _compute_behavior_stats_for_cohort(beh_set, combined_pe_set, kpi_vals, cost_vals)
        per_zone_stats = {
            z_key: _compute_behavior_stats_for_cohort(beh_set, zone_sets[z_key], kpi_vals, cost_vals)
            for z_key in ("low", "mid", "high")
        }

        # Zone distribution of this behavior's occurrences
        s_global = global_stats["S"]
        z_low_s = per_zone_stats["low"]["S"]
        z_mid_s = per_zone_stats["mid"]["S"]
        z_high_s = per_zone_stats["high"]["S"]

        behaviors_out.append({
            "behavior_idx": b_idx,
            "id": beh_id,
            "name": f"Behavior{b_idx + 1}",
            "short_flow": meta["short_name"],
            "activity_sequence": meta["activity_sequence"],
            "objects_involved": [o["type"] for o in meta["objects_involved"]],
            "object_chips": meta["object_chips"],
            "n_nodes": int(getattr(pat, "size_nodes", meta["n_activities"])),
            "n_edges": int(getattr(pat, "size_edges", meta["n_flows"])),
            "has_cycle": meta["has_cycle"],
            "repeated_activities": meta["repeated_activities"],
            "global": global_stats,
            "selected": selected_stats,
            "zones": per_zone_stats,
            "zone_breakdown_pct": {
                "low": round(100.0 * z_low_s / s_global, 1) if s_global > 0 else 0.0,
                "mid": round(100.0 * z_mid_s / s_global, 1) if s_global > 0 else 0.0,
                "high": round(100.0 * z_high_s / s_global, 1) if s_global > 0 else 0.0,
            },
        })

    # Compute synthetic summary cards per zone and for the selected/global cohorts
    def _build_cohort_summary(cohort_key: str, cohort_pe_set: Set[int], stats_getter) -> Dict[str, Any]:
        s_list = [stats_getter(b)["S"] for b in behaviors_out]
        active_behs = [stats_getter(b) for b in behaviors_out if stats_getter(b)["S"] > 0]
        n_active = len(active_behs)

        avg_s = (sum(s_list) / n_behaviors) if n_behaviors > 0 else 0.0
        avg_tc = (sum(x["TC"] for x in active_behs) / n_active) if n_active > 0 else 0.0
        avg_tc_comp = (sum(x["TC_comp"] for x in active_behs) / n_active) if n_active > 0 else 0.0
        avg_imp = (sum(x["improvement"] for x in active_behs) / n_active) if n_active > 0 else 0.0

        pe_kpi_mean = (sum(kpi_vals[i] for i in cohort_pe_set) / len(cohort_pe_set)) if cohort_pe_set else 0.0
        pe_cost_mean = (sum(cost_vals[i] for i in cohort_pe_set) / len(cohort_pe_set)) if cohort_pe_set else 0.0
        # Behavioral density: average number of behaviors activated per PE inside the zone
        total_activations = sum(s_list)
        behavioral_density = (total_activations / len(cohort_pe_set)) if cohort_pe_set else 0.0

        return {
            "cohort": cohort_key,
            "n_pe": len(cohort_pe_set),
            "n_behaviors_total": n_behaviors,
            "n_behaviors_active": n_active,
            "active_label": f"{n_active} su {n_behaviors}",
            "support_mean": round(avg_s, 2),
            "tc_mean_behaviors": round(avg_tc, 2),
            "tc_comp_mean_behaviors": round(avg_tc_comp, 2),
            "improvement_mean_behaviors": round(avg_imp, 2),
            "pe_kpi_mean": round(pe_kpi_mean, 2),
            "pe_cost_mean": round(pe_cost_mean, 2),
            "behavioral_density": round(behavioral_density, 2),
        }

    summaries = {
        "global": _build_cohort_summary("global", all_pe_set, lambda b: b["global"]),
        "selected": _build_cohort_summary("selected", combined_pe_set, lambda b: b["selected"]),
        "zones": {
            z_k: _build_cohort_summary(z_k, zone_sets[z_k], lambda b, zk=z_k: b["zones"][zk])
            for z_k in ("low", "mid", "high")
        },
    }

    # Sort behaviors list
    reverse = sort_dir.lower() == "desc"
    target_z = sort_zone if sort_zone in ("low", "mid", "high") else (valid_zones[0] if len(valid_zones) == 1 else None)

    def _sort_key(b: Dict[str, Any]):
        if sort_by == "id":
            return b["behavior_idx"]
        if sort_by == "name":
            return b["short_flow"]
        block = b["zones"][target_z] if target_z else b["selected"]
        if sort_by in ("S", "TC", "TC_comp", "improvement"):
            return block[sort_by]
        return block["S"]

    behaviors_out.sort(key=_sort_key, reverse=reverse)

    return {
        "cfg_idx": cfg_idx,
        "cfg_label": cfg_label,
        "kpi": {
            "key": kpi_info["key"],
            "label": kpi_info["label"],
            "short_label": kpi_info["short_label"],
            "unit": kpi_info["unit"],
        },
        "active_zones": valid_zones,
        "summaries": summaries,
        "behaviors": behaviors_out,
    }




def compute_behavior_centric_distribution(
    store: DataStore,
    cfg_idx: int,
    k_sigma: float = 1.0,
) -> Dict[str, Any]:
    """
    Computes the Behavior-Centric Distribution wrt Completion Time (TC) and Support (S).
    Instead of plotting individual PEs on the primary chart, each Behavior B_i is positioned
    by its Mean Completion Time (TC_i) and weighted by its Support (S_i), and partitioned into:
    - Fast Behaviors (Left Tail / Sotto Media): Behaviors with lowest mean TC
    - Mainstream Behaviors (In Media): Behaviors around the global average TC
    - Slow / Bottleneck Behaviors (Right Tail / Sopra Media): Behaviors with highest mean TC
    """
    runs = getattr(store.bundle, "cfg_runs", [])
    if not (0 <= cfg_idx < len(runs)):
        cfg_idx = 0
    run = runs[cfg_idx]
    patterns = getattr(run, "patterns", [])
    n_behaviors = len(patterns)

    tc_vals = store.kpis.get("TC", store.kpis[store.primary_kpi])["values"]
    all_pe_set = set(range(store.n_executions))
    global_pe_tc_mean, global_pe_tc_std = _mean_std(tc_vals)

    cfg_tuple = tuple(run.cfg)
    cfg_label = store.get_configurations()[cfg_idx]["label"]
    behavior_points: List[Dict[str, Any]] = []

    for b_idx, pat in enumerate(patterns):
        beh_id = f"B{b_idx + 1}"
        beh_set = set(getattr(pat, "in_exec_idx", []))
        out_set = all_pe_set.difference(beh_set)
        s_count = len(beh_set)
        tc_in = (sum(tc_vals[i] for i in beh_set) / s_count) if s_count > 0 else 0.0
        tc_out = (sum(tc_vals[i] for i in out_set) / len(out_set)) if out_set else 0.0
        imp = (tc_out - tc_in) if (s_count > 0 and out_set) else 0.0
        graph_pack = behavior_to_petri_net_and_dag(
            pat.pattern, beh_id, cfg_label, store=store, cfg_tuple=cfg_tuple, pat=pat
        )
        meta = graph_pack["description"]

        behavior_points.append({
            "behavior_idx": b_idx,
            "id": beh_id,
            "name": f"Behavior{b_idx + 1}",
            "short_flow": meta["short_name"],
            "objects_involved": [o["type"] for o in meta["objects_involved"]],
            "object_chips": meta["object_chips"],
            "dag": graph_pack["dag"],
            "S": s_count,
            "support_pct": round(100.0 * s_count / max(1, store.n_executions), 2),
            "TC": round(tc_in, 2),
            "TC_comp": round(tc_out, 2),
            "improvement": round(imp, 2),
        })

    if not behavior_points:
        return {
            "cfg_idx": cfg_idx,
            "n_behaviors": 0,
            "k_sigma": clamped_k,
            "low_cut": 0.0,
            "high_cut": 0.0,
            "mean": 0.0,
            "std": 0.0,
            "global_pe_tc_mean": round(global_pe_tc_mean, 2),
            "zones": {
                "low": {"count": 0, "pct": 0.0, "avg_support": 0.0, "avg_tc": 0.0},
                "mid": {"count": 0, "pct": 0.0, "avg_support": 0.0, "avg_tc": 0.0},
                "high": {"count": 0, "pct": 0.0, "avg_support": 0.0, "avg_tc": 0.0},
            },
            "bins": [],
            "behaviors": [],
        }

    beh_tcs = sorted(b["TC"] for b in behavior_points)
    b_mean, b_std = _mean_std(beh_tcs)
    clamped_k = max(0.1, min(2.5, round(float(k_sigma), 2)))
    v_min, v_max = beh_tcs[0], beh_tcs[-1]
    span = (v_max - v_min) if v_max > v_min else 0.0

    low_cut = b_mean - clamped_k * b_std
    high_cut = b_mean + clamped_k * b_std

    z_Groups: Dict[str, List[Dict[str, Any]]] = {"low": [], "mid": [], "high": []}
    for b in behavior_points:
        if b_std > 0 and b["TC"] < low_cut:
            b["zone"] = "low"
            z_Groups["low"].append(b)
        elif b_std > 0 and b["TC"] > high_cut:
            b["zone"] = "high"
            z_Groups["high"].append(b)
        else:
            b["zone"] = "mid"
            z_Groups["mid"].append(b)

    # Build histogram bins of Behaviors across their Mean TC + support-weighted KDE curve
    n_bins = min(24, max(10, n_behaviors // 3))
    hist_span = span if span > 0 else 1.0
    bin_width = hist_span / n_bins

    total_support = sum(max(0.0, float(b.get("S", 0))) for b in behavior_points)
    if total_support > 0:
        beh_weights = [max(0.0, float(b.get("S", 0))) / total_support for b in behavior_points]
    elif n_behaviors > 0:
        beh_weights = [1.0 / n_behaviors for _ in behavior_points]
    else:
        beh_weights = []

    w_mean = sum(w * b["TC"] for w, b in zip(beh_weights, behavior_points)) if beh_weights else b_mean
    w_var = sum(w * ((b["TC"] - w_mean) ** 2) for w, b in zip(beh_weights, behavior_points)) if beh_weights else 0.0
    w_std = math.sqrt(w_var)
    sum_w2 = sum(w * w for w in beh_weights) if beh_weights else 1.0
    n_eff = (1.0 / sum_w2) if sum_w2 > 0 else float(n_behaviors)

    # Silverman's rule of thumb bandwidth using weighted std and Kish effective sample size
    if n_eff >= 2 and w_std > 0:
        kde_bw = max(1.06 * w_std * (n_eff ** -0.2), hist_span / 18.0)
    else:
        kde_bw = hist_span / 10.0

    bins = []
    for bi in range(n_bins):
        b_start = v_min + bi * bin_width
        b_end = v_min + (bi + 1) * bin_width
        b_center = 0.5 * (b_start + b_end)
        if b_std > 0:
            z = (b_center - b_mean) / b_std
            gauss_y = (n_behaviors * bin_width) * (1.0 / (b_std * math.sqrt(2.0 * math.pi))) * math.exp(-0.5 * z * z)
        else:
            gauss_y = 0.0

        # Support-weighted Kernel Density Estimation (Gaussian kernel) scaled to histogram area
        if kde_bw > 0 and n_behaviors > 0 and beh_weights:
            kde_sum = sum(
                w * math.exp(-0.5 * ((b_center - b["TC"]) / kde_bw) ** 2)
                for w, b in zip(beh_weights, behavior_points)
            )
            kde_pdf = kde_sum / (kde_bw * math.sqrt(2.0 * math.pi))
            kde_y = (n_behaviors * bin_width) * kde_pdf
        else:
            kde_y = 0.0

        z_tag = "low" if (b_std > 0 and b_center < low_cut) else ("high" if (b_std > 0 and b_center > high_cut) else "mid")
        bins.append({
            "bin_idx": bi,
            "start": round(b_start, 2),
            "end": round(b_end, 2),
            "center": round(b_center, 2),
            "behavior_count": 0,
            "support_sum": 0,
            "behavior_ids": [],
            "gaussian": round(gauss_y, 2),
            "kde": round(kde_y, 2),
            "zone": z_tag,
        })

    for b in behavior_points:
        bi = int((b["TC"] - v_min) / bin_width) if span > 0 else 0
        bi = max(0, min(n_bins - 1, bi))
        bins[bi]["behavior_count"] += 1
        bins[bi]["support_sum"] += b["S"]
        bins[bi]["behavior_ids"].append(b["id"])

    def _summarize_b_zone(blist: List[Dict[str, Any]]) -> Dict[str, Any]:
        cnt = len(blist)
        return {
            "count": cnt,
            "pct": round(100.0 * cnt / max(1, n_behaviors), 1),
            "avg_support": round(sum(x["S"] for x in blist) / cnt, 1) if cnt > 0 else 0.0,
            "avg_tc": round(sum(x["TC"] for x in blist) / cnt, 2) if cnt > 0 else 0.0,
            "behavior_ids": [x["id"] for x in blist],
        }

    return {
        "cfg_idx": cfg_idx,
        "cfg_label": cfg_label,
        "n_behaviors": n_behaviors,
        "k_sigma": clamped_k,
        "low_cut": round(low_cut, 2),
        "high_cut": round(high_cut, 2),
        "mean": round(b_mean, 2),
        "std": round(b_std, 2),
        "min": round(v_min, 2),
        "max": round(v_max, 2),
        "global_pe_tc_mean": round(global_pe_tc_mean, 2),
        "zones": {
            "low": _summarize_b_zone(z_Groups["low"]),
            "mid": _summarize_b_zone(z_Groups["mid"]),
            "high": _summarize_b_zone(z_Groups["high"]),
        },
        "bins": bins,
        "behaviors": behavior_points,
    }


