from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Set, Tuple

from backend.data_loader import DataStore, behavior_to_petri_net_and_dag


def format_kpi_value(val: float, unit: str, mode: str = "auto") -> str:
    """
    Format numeric KPI value into human-readable string.
    If unit is 's' (seconds), converts to days/hours/minutes or keeps raw if requested.
    """
    if val is None or math.isnan(val) or math.isinf(val):
        return "0.00"
    if unit == "s" and mode == "pretty":
        sign = "-" if val < 0 else ""
        av = abs(val)
        if av >= 86400:
            return f"{sign}{av / 86400:.2f} d"
        if av >= 3600:
            return f"{sign}{av / 3600:.2f} h"
        if av >= 60:
            return f"{sign}{av / 60:.2f} min"
        return f"{sign}{av:.2f} s"
    if unit == "€":
        return f"{val:,.2f} €"
    return f"{val:,.2f}"


def _quantile(sorted_vals: List[float], q: float) -> float:
    if not sorted_vals:
        return 0.0
    n = len(sorted_vals)
    if n == 1:
        return float(sorted_vals[0])
    pos = (n - 1) * max(0.0, min(1.0, q))
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return float(sorted_vals[lo])
    frac = pos - lo
    return float(sorted_vals[lo]) * (1.0 - frac) + float(sorted_vals[hi]) * frac


def _mean_std(vals: List[float]) -> Tuple[float, float]:
    if not vals:
        return 0.0, 0.0
    m = sum(vals) / len(vals)
    var = sum((v - m) ** 2 for v in vals) / len(vals)
    return m, math.sqrt(var)


def compute_tripartite_zones(
    values: List[float],
    method: str = "quantile",
    threshold_pct: float = 5.0,
    k_sigma: float = 1.96,
    custom_low: Optional[float] = None,
    custom_high: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Partitions Process Executions into 3 disjoint cohorts (Phase 1.1.3):
    - low ("Sotto media" / Fast / Left Tail): value < low_cut
    - mid ("In media" / In-Control / Mainstream): low_cut <= value <= high_cut
    - high ("Sopra media" / Slow / Right Tail): value > high_cut

    Methods:
    - 'quantile': threshold_pct (e.g. 5%) splits tail_q = threshold_pct / 200.0 (e.g. 2.5% left, 2.5% right)
    - 'sigma': mu +/- k_sigma * std
    - 'custom': explicit custom_low and custom_high
    """
    n = len(values)
    if n == 0:
        return {
            "low_cut": 0.0,
            "high_cut": 0.0,
            "mean": 0.0,
            "std": 0.0,
            "median": 0.0,
            "min": 0.0,
            "max": 0.0,
            "pe_zone": [],
            "zones": {
                "low": {"indices": [], "count": 0, "pct": 0.0},
                "mid": {"indices": [], "count": 0, "pct": 0.0},
                "high": {"indices": [], "count": 0, "pct": 0.0},
            },
        }

    s_vals = sorted(values)
    mean_v, std_v = _mean_std(values)
    median_v = _quantile(s_vals, 0.5)

    distinct_vals = sorted(set(values))
    is_binary = len(distinct_vals) == 2 and set(distinct_vals).issubset({0.0, 1.0})

    if is_binary:
        low_cut = 0.5
        high_cut = 0.5
        left_tail_pct = 0.0
        right_tail_pct = 0.0
        low_idx = [i for i, v in enumerate(values) if v == 0.0]
        mid_idx = []
        high_idx = [i for i, v in enumerate(values) if v != 0.0]
        pe_zone = ["low" if v == 0.0 else "high" for v in values]
        bins = [
            {
                "bin_idx": 0,
                "start": 0.0,
                "end": 0.0,
                "center": 0.0,
                "count": len(low_idx),
                "gaussian": 0.0,
                "zone": "low",
            },
            {
                "bin_idx": 1,
                "start": 1.0,
                "end": 1.0,
                "center": 1.0,
                "count": len(high_idx),
                "gaussian": 0.0,
                "zone": "high",
            },
        ]
        return {
            "is_binary": True,
            "method": "binary",
            "threshold_pct": threshold_pct,
            "left_tail_pct": 0.0,
            "right_tail_pct": 0.0,
            "k_sigma": k_sigma,
            "low_cut": 0.0,
            "high_cut": 1.0,
            "mean": mean_v,
            "std": std_v,
            "median": median_v,
            "min": s_vals[0],
            "max": s_vals[-1],
            "pe_zone": pe_zone,
            "zones": {
                "low": {
                    "key": "low",
                    "label": "Valore 0 / Assente (N)",
                    "short_label": "Valore 0 (N)",
                    "indices": low_idx,
                    "count": len(low_idx),
                    "pct": round(100.0 * len(low_idx) / n, 2),
                },
                "mid": {
                    "key": "mid",
                    "label": "Non applicabile (KPI Binario)",
                    "short_label": "N/A",
                    "indices": mid_idx,
                    "count": 0,
                    "pct": 0.0,
                },
                "high": {
                    "key": "high",
                    "label": "Valore 1 / Presente (Y)",
                    "short_label": "Valore 1 (Y)",
                    "indices": high_idx,
                    "count": len(high_idx),
                    "pct": round(100.0 * len(high_idx) / n, 2),
                },
            },
            "distribution_bins": bins,
        }

    if method == "sigma":
        low_cut = mean_v - k_sigma * std_v
        high_cut = mean_v + k_sigma * std_v
        left_tail_pct = threshold_pct / 2.0
        right_tail_pct = threshold_pct / 2.0
    elif method == "custom" and custom_low is not None and custom_high is not None:
        low_cut = float(custom_low)
        high_cut = float(custom_high)
        left_tail_pct = 0.0
        right_tail_pct = 0.0
    else:
        # Default: quantile mode where threshold_pct (e.g. 5%) means 2.5% left tail + 2.5% right tail
        clamped_pct = max(0.1, min(99.0, float(threshold_pct)))
        tail_q = (clamped_pct / 100.0) / 2.0
        low_cut = _quantile(s_vals, tail_q)
        high_cut = _quantile(s_vals, 1.0 - tail_q)
        left_tail_pct = clamped_pct / 2.0
        right_tail_pct = clamped_pct / 2.0

    low_idx: List[int] = []
    mid_idx: List[int] = []
    high_idx: List[int] = []
    pe_zone: List[str] = []

    for i, v in enumerate(values):
        if v < low_cut:
            low_idx.append(i)
            pe_zone.append("low")
        elif v > high_cut:
            high_idx.append(i)
            pe_zone.append("high")
        else:
            mid_idx.append(i)
            pe_zone.append("mid")

    # Build histogram + Gaussian curve points for the interactive distribution chart
    n_bins = 45
    v_min, v_max = s_vals[0], s_vals[-1]
    span = (v_max - v_min) if v_max > v_min else 1.0
    bin_width = span / n_bins
    bins = []
    for b in range(n_bins):
        b_start = v_min + b * bin_width
        b_end = v_min + (b + 1) * bin_width
        b_center = 0.5 * (b_start + b_end)
        # Gaussian PDF scaled to count * bin_width
        if std_v > 0:
            z = (b_center - mean_v) / std_v
            gauss_y = (n * bin_width) * (1.0 / (std_v * math.sqrt(2.0 * math.pi))) * math.exp(-0.5 * z * z)
        else:
            gauss_y = 0.0
        zone_tag = "low" if b_center < low_cut else ("high" if b_center > high_cut else "mid")
        bins.append({
            "bin_idx": b,
            "start": b_start,
            "end": b_end,
            "center": b_center,
            "count": 0,
            "gaussian": round(gauss_y, 3),
            "zone": zone_tag,
        })

    for v in values:
        b_idx = int((v - v_min) / bin_width) if span > 0 else 0
        if b_idx >= n_bins:
            b_idx = n_bins - 1
        if b_idx < 0:
            b_idx = 0
        bins[b_idx]["count"] += 1

    return {
        "method": method,
        "threshold_pct": threshold_pct,
        "left_tail_pct": left_tail_pct,
        "right_tail_pct": right_tail_pct,
        "k_sigma": k_sigma,
        "low_cut": low_cut,
        "high_cut": high_cut,
        "mean": mean_v,
        "std": std_v,
        "median": median_v,
        "min": v_min,
        "max": v_max,
        "pe_zone": pe_zone,
        "zones": {
            "low": {
                "key": "low",
                "label": "TC sotto media (Fast / Left Tail)",
                "short_label": "Sotto media",
                "indices": low_idx,
                "count": len(low_idx),
                "pct": round(100.0 * len(low_idx) / n, 2),
            },
            "mid": {
                "key": "mid",
                "label": "TC in media (In-Control / Mainstream)",
                "short_label": "In media",
                "indices": mid_idx,
                "count": len(mid_idx),
                "pct": round(100.0 * len(mid_idx) / n, 2),
            },
            "high": {
                "key": "high",
                "label": "TC sopra media (Slow / Right Tail)",
                "short_label": "Sopra media",
                "indices": high_idx,
                "count": len(high_idx),
                "pct": round(100.0 * len(high_idx) / n, 2),
            },
        },
        "distribution_bins": bins,
    }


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


def _compute_behavior_stats_for_cohort(
    beh_set: Set[int],
    cohort_set: Set[int],
    kpi_vals: List[float],
    cost_vals: List[float],
) -> Dict[str, Any]:
    """
    Computes behavior metrics inside a given cohort (either the entire log or a specific zone):
    - S (Support): number of PEs in the cohort where behavior is 'Y'
    - TC: mean KPI of PEs in the cohort where behavior is 'Y'
    - TC_comp: mean KPI of PEs in the cohort where behavior is 'N'
    - improvement (TC_comp - TC): how much the behavior speeds up (+) or slows down (-) TC
    """
    if not cohort_set:
        return {
            "S": 0,
            "support_pct": 0.0,
            "TC": 0.0,
            "TC_comp": 0.0,
            "improvement": 0.0,
            "C_mean": 0.0,
        }

    in_cohort = beh_set.intersection(cohort_set)
    out_cohort = cohort_set.difference(beh_set)

    s_count = len(in_cohort)
    support_pct = (100.0 * s_count / len(cohort_set)) if cohort_set else 0.0

    tc_in = (sum(kpi_vals[i] for i in in_cohort) / s_count) if s_count > 0 else 0.0
    tc_out = (sum(kpi_vals[i] for i in out_cohort) / len(out_cohort)) if out_cohort else 0.0
    # When S == 0, improvement is 0.0; when S > 0 and out_cohort > 0, TC_comp - TC
    improvement = (tc_out - tc_in) if (s_count > 0 and len(out_cohort) > 0) else 0.0
    c_in = (sum(cost_vals[i] for i in in_cohort) / s_count) if s_count > 0 else 0.0

    return {
        "S": s_count,
        "support_pct": round(support_pct, 2),
        "TC": round(tc_in, 2),
        "TC_comp": round(tc_out, 2),
        "improvement": round(improvement, 2),
        "C_mean": round(c_in, 2),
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
    zone_counts_in_beh = {"low": 0, "mid": 0, "high": 0}
    for z_k in ("low", "mid", "high"):
        z_set = set(partition["zones"][z_k]["indices"])
        st = _compute_behavior_stats_for_cohort(beh_set, z_set, kpi_vals, cost_vals)
        zone_stats[z_k] = st
        zone_counts_in_beh[z_k] = st["S"]

    s_total = max(1, global_stats["S"])
    pie_zones = {
        "low": {
            "label": "Sotto media (Fast)",
            "count": zone_counts_in_beh["low"],
            "pct": round(100.0 * zone_counts_in_beh["low"] / s_total, 2),
        },
        "mid": {
            "label": "In media (Mainstream)",
            "count": zone_counts_in_beh["mid"],
            "pct": round(100.0 * zone_counts_in_beh["mid"] / s_total, 2),
        },
        "high": {
            "label": "Sopra media (Slow)",
            "count": zone_counts_in_beh["high"],
            "pct": round(100.0 * zone_counts_in_beh["high"] / s_total, 2),
        },
    }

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

    # Compute subset / superset inclusion relations (>= 98% directional containment)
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
            pct_curr_in_other = 100.0 * inter / curr_len
            pct_other_in_curr = 100.0 * inter / other_len
            if pct_curr_in_other >= 98.0 and other_len >= curr_len:
                included_in.append({
                    "behavior_idx": other_idx,
                    "id": f"B{other_idx + 1}",
                    "S": other_len,
                    "inter": inter,
                    "coverage_pct": round(pct_curr_in_other, 1),
                    "share_of_other_pct": round(pct_other_in_curr, 1),
                    "is_exact": inter == curr_len,
                    "is_equivalent": pct_other_in_curr >= 98.0,
                })
            elif pct_other_in_curr >= 98.0 and other_len < curr_len:
                contains.append({
                    "behavior_idx": other_idx,
                    "id": f"B{other_idx + 1}",
                    "S": other_len,
                    "inter": inter,
                    "coverage_pct": round(pct_other_in_curr, 1),
                    "share_of_curr_pct": round(100.0 * inter / curr_len, 1),
                    "is_exact": inter == other_len,
                })
    included_in.sort(key=lambda x: (x["S"], -x["coverage_pct"]))
    contains.sort(key=lambda x: (-x["S"], -x["coverage_pct"]))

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
        "pie_zones": pie_zones,
        "scatter": {
            "with_behavior": scatter_in,
            "without_behavior": scatter_out,
        },
        "ocpn": graphs_and_desc["ocpn"],
        "dag": graphs_and_desc["dag"],
        "description": graphs_and_desc["description"],
        "inclusions": {
            "included_in": included_in,
            "contains": contains,
            "total_pe": store.n_executions,
        },
    }


def compare_behaviors(
    store: DataStore,
    cfg_idx: int,
    behavior_indices: List[int],
    kpi_key: str,
    partition: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Phase 3 & Mockup 2.1 (Page 5): Side-by-side comparison of 2 or more selected Behaviors.
    Computes structural overlap (shared activities, exclusive activities, shared object flows)
    and execution overlap (Jaccard index, intersection of PEs).
    """
    runs = getattr(store.bundle, "cfg_runs", [])
    if not (0 <= cfg_idx < len(runs)):
        cfg_idx = 0
    run = runs[cfg_idx]
    patterns = getattr(run, "patterns", [])

    valid_indices = [idx for idx in behavior_indices if 0 <= idx < len(patterns)]
    items = [
        compute_behavior_detail(store, cfg_idx, idx, kpi_key, partition)
        for idx in valid_indices
    ]

    # Compute structural & PE overlap
    act_sets = [set(item["description"]["activity_sequence"]) for item in items]
    pe_sets = [set(getattr(patterns[idx], "in_exec_idx", [])) for idx in valid_indices]

    shared_activities = sorted(set.intersection(*act_sets)) if act_sets else []
    union_activities = sorted(set.union(*act_sets)) if act_sets else []
    pe_intersection = set.intersection(*pe_sets) if pe_sets else set()
    pe_union = set.union(*pe_sets) if pe_sets else set()
    jaccard_pe = (len(pe_intersection) / len(pe_union)) if pe_union else 0.0

    for item, act_s in zip(items, act_sets):
        other_acts = set.union(*(s for s in act_sets if s is not act_s)) if len(act_sets) > 1 else set()
        item["comparison_highlights"] = {
            "shared_activities": shared_activities,
            "exclusive_activities": sorted(act_s.difference(other_acts)),
        }

    total_pe = store.n_executions
    venn: Dict[str, Any] = {"total_pe": total_pe}
    if len(pe_sets) == 2:
        s_a = len(pe_sets[0])
        s_b = len(pe_sets[1])
        pe_both = len(pe_intersection)
        pe_only_a = len(pe_sets[0] - pe_sets[1])
        pe_only_b = len(pe_sets[1] - pe_sets[0])
        pe_neither = max(0, total_pe - len(pe_union))
        a_in_b_pct = round(100.0 * pe_both / s_a, 1) if s_a > 0 else 0.0
        b_in_a_pct = round(100.0 * pe_both / s_b, 1) if s_b > 0 else 0.0
        if pe_both == 0:
            implication = "disjoint"
        elif a_in_b_pct >= 98.0 and b_in_a_pct >= 98.0:
            implication = "equivalent"
        elif a_in_b_pct >= 98.0:
            implication = "a_implies_b"
        elif b_in_a_pct >= 98.0:
            implication = "b_implies_a"
        else:
            implication = "partial"
        venn = {
            "total_pe": total_pe,
            "pe_a": s_a,
            "pe_b": s_b,
            "pe_both": pe_both,
            "pe_only_a": pe_only_a,
            "pe_only_b": pe_only_b,
            "pe_neither": pe_neither,
            "a_in_b_pct": a_in_b_pct,
            "b_in_a_pct": b_in_a_pct,
            "implication": implication,
        }

    return {
        "cfg_idx": cfg_idx,
        "items": items,
        "overlap": {
            "shared_activities": shared_activities,
            "union_activities": union_activities,
            "pe_co_occurrence_count": len(pe_intersection),
            "pe_union_count": len(pe_union),
            "pe_jaccard_pct": round(100.0 * jaccard_pe, 2),
            "venn": venn,
        },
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


def compute_behavior_network_and_quadrant(
    store: DataStore,
    cfg_idx: int,
    min_jaccard: float = 0.25,
    k_sigma: float = 1.0,
) -> Dict[str, Any]:
    """
    Computes the data for the 2 Purely Visual Behavior Analyses:
    1. Behavior Co-Occurrence Network Graph (Nodes = Behaviors sized by Support S and
       colored by TC zone green/yellow/red; Edges = strong co-occurrences in the same PEs).
    2. 4-Quadrant Bubble Map (X = Mean TC, Y = Support S, Bubble Radius = Support / Impact,
       divided by mean TC and mean Support into 4 visual strategic quadrants).
    """
    bdist = compute_behavior_centric_distribution(store, cfg_idx, k_sigma=k_sigma)
    behaviors = bdist["behaviors"]
    n_behaviors = len(behaviors)

    runs = getattr(store.bundle, "cfg_runs", [])
    if not (0 <= cfg_idx < len(runs)):
        cfg_idx = 0
    run = runs[cfg_idx]
    patterns = getattr(run, "patterns", [])

    if n_behaviors == 0:
        return {
            "status": "ok",
            "cfg_idx": cfg_idx,
            "mean_tc": 0.0,
            "mean_support": 0.0,
            "max_support": 1,
            "network": {"nodes": [], "edges": []},
            "bubbles": [],
        }

    beh_sets = [set(getattr(p, "in_exec_idx", [])) for p in patterns]
    mean_tc = bdist["mean"]
    mean_support = sum(b["S"] for b in behaviors) / n_behaviors
    max_support = max((b["S"] for b in behaviors), default=1)

    # 1. Build Network Nodes and Uniform-Size Quadrant Bubbles
    net_nodes = []
    bubbles = []
    uniform_bubble_r = 9.0
    for b in behaviors:
        s_ratio = b["S"] / max(1, max_support)
        node_size = round(26 + 44 * math.sqrt(s_ratio), 1)

        # Assign Quadrant:
        # Q1 (top-right): High Support & High TC (Critical Systemic Bottlenecks)
        # Q2 (top-left): High Support & Low TC (Fast Core Pillars)
        # Q3 (bottom-left): Low Support & Low TC (Fast Niche)
        # Q4 (bottom-right): Low Support & High TC (Slow Rare Anomalies)
        high_s = b["S"] >= mean_support
        high_tc = b["TC"] >= mean_tc
        if high_s and high_tc:
            quadrant = "critical_bottleneck"
        elif high_s and not high_tc:
            quadrant = "fast_pillar"
        elif not high_s and high_tc:
            quadrant = "rare_anomaly"
        else:
            quadrant = "fast_niche"

        net_nodes.append({
            "data": {
                "id": b["id"],
                "behavior_idx": b["behavior_idx"],
                "label": b["id"],
                "short_flow": b["short_flow"],
                "S": b["S"],
                "support_pct": b["support_pct"],
                "TC": b["TC"],
                "improvement": b["improvement"],
                "zone": b["zone"],
                "quadrant": quadrant,
                "size": node_size,
            }
        })

        bubbles.append({
            "behavior_idx": b["behavior_idx"],
            "id": b["id"],
            "short_flow": b["short_flow"],
            "x": b["TC"],
            "y": b["S"],
            "r": uniform_bubble_r,
            "zone": b["zone"],
            "quadrant": quadrant,
            "support_pct": b["support_pct"],
            "improvement": b["improvement"],
        })

    # 2. Build Co-Occurrence details for every pair of Behaviors (Top co-occurrences)
    focal_neighbors: Dict[int, List[Dict[str, Any]]] = {i: [] for i in range(n_behaviors)}
    tc_vals = store.kpis.get("TC", store.kpis[store.primary_kpi])["values"]
    beh_by_idx = {b["behavior_idx"]: b for b in behaviors}

    for i in range(n_behaviors):
        set_i = beh_sets[i]
        for j in range(i + 1, n_behaviors):
            set_j = beh_sets[j]
            inter_set = set_i.intersection(set_j)
            inter = len(inter_set)
            union = len(set_i) + len(set_j) - inter
            jacc = inter / union if union > 0 else 0.0
            combined_tc = (sum(tc_vals[pe_i] for pe_i in inter_set) / inter) if inter > 0 else None

            conf_i_to_j = round(100.0 * inter / len(set_i), 1) if len(set_i) > 0 else 0.0
            conf_j_to_i = round(100.0 * inter / len(set_j), 1) if len(set_j) > 0 else 0.0
            jacc_pct = round(100.0 * jacc, 1)

            entry_i = {
                "neighbor_idx": j,
                "neighbor_id": f"B{j + 1}",
                "short_flow": beh_by_idx[j]["short_flow"],
                "zone": beh_by_idx[j]["zone"],
                "S": beh_by_idx[j]["S"],
                "TC": beh_by_idx[j]["TC"],
                "co_pe": inter,
                "jaccard": round(jacc, 3),
                "jaccard_pct": jacc_pct,
                "confidence_pct": conf_i_to_j,
                "combined_tc": round(combined_tc, 2) if combined_tc is not None else None,
                "synergy_delta": round(combined_tc - beh_by_idx[i]["TC"], 2) if combined_tc is not None else None,
                "no_co_occurrence": inter == 0,
            }
            entry_j = {
                "neighbor_idx": i,
                "neighbor_id": f"B{i + 1}",
                "short_flow": beh_by_idx[i]["short_flow"],
                "zone": beh_by_idx[i]["zone"],
                "S": beh_by_idx[i]["S"],
                "TC": beh_by_idx[i]["TC"],
                "co_pe": inter,
                "jaccard": round(jacc, 3),
                "jaccard_pct": jacc_pct,
                "confidence_pct": conf_j_to_i,
                "combined_tc": round(combined_tc, 2) if combined_tc is not None else None,
                "synergy_delta": round(combined_tc - beh_by_idx[j]["TC"], 2) if combined_tc is not None else None,
                "no_co_occurrence": inter == 0,
            }

            if inter > 0:
                focal_neighbors[i].append(entry_i)
                focal_neighbors[j].append(entry_j)

    # Keep top 10 strongest neighbors per behavior
    top_neighbors_map: Dict[str, List[Dict[str, Any]]] = {}
    for b_idx in range(n_behaviors):
        n_list = focal_neighbors[b_idx]
        n_list.sort(key=lambda x: (x["jaccard"], x["co_pe"]), reverse=True)
        top_neighbors_map[str(b_idx)] = n_list[:10]

    # Pick default focal behavior: the most frequent slow bottleneck (or highest TC behavior)
    slow_behs = [b for b in behaviors if b["zone"] == "high"]
    if slow_behs:
        slow_behs.sort(key=lambda b: b["S"], reverse=True)
        default_focal_idx = slow_behs[0]["behavior_idx"]
    else:
        default_focal_idx = behaviors[0]["behavior_idx"] if behaviors else 0

    return {
        "status": "ok",
        "cfg_idx": cfg_idx,
        "cfg_label": bdist["cfg_label"],
        "n_behaviors": n_behaviors,
        "mean_tc": round(mean_tc, 2),
        "low_cut_tc": bdist["low_cut"],
        "high_cut_tc": bdist["high_cut"],
        "mean_support": round(mean_support, 1),
        "max_support": max_support,
        "default_focal_idx": default_focal_idx,
        "behaviors": behaviors,
        "focal_neighbors": top_neighbors_map,
        "bubbles": bubbles,
    }


def compute_behavior_navigation_step(
    store: DataStore,
    cfg_idx: int,
    path: List[int],
    k_sigma: float = 1.0,
    exclude_redundant: bool = True,
) -> Dict[str, Any]:
    """
    Computes cumulative Situation Table filtering along a navigation path [B_1, B_2, ..., B_k].
    Returns step-by-step KPI history (starting from Step 0 = full log) and candidate next
    behaviors with their intersected PE count, confidence %, and resulting mean TC.
    """
    bdist = compute_behavior_centric_distribution(store, cfg_idx, k_sigma=k_sigma)
    behaviors = bdist["behaviors"]
    n_behaviors = len(behaviors)

    runs = getattr(store.bundle, "cfg_runs", [])
    if not (0 <= cfg_idx < len(runs)):
        cfg_idx = 0
    run = runs[cfg_idx]
    patterns = getattr(run, "patterns", [])

    tc_vals = store.kpis.get("TC", store.kpis[store.primary_kpi])["values"]
    total_pe = len(tc_vals)
    global_tc_mean = bdist["global_pe_tc_mean"]

    if n_behaviors == 0:
        return {
            "status": "ok",
            "cfg_idx": cfg_idx,
            "total_pe": total_pe,
            "global_pe_tc_mean": global_tc_mean,
            "path": [],
            "current_pe_count": 0,
            "current_pe_pct": 0.0,
            "current_mean_tc": None,
            "steps": [],
            "top_neighbors": [],
        }

    beh_sets = [set(getattr(p, "in_exec_idx", [])) for p in patterns]
    beh_by_idx = {b["behavior_idx"]: b for b in behaviors}

    clean_path: List[int] = []
    seen = set()
    for idx in path:
        if 0 <= idx < n_behaviors and idx not in seen:
            clean_path.append(idx)
            seen.add(idx)
    if not clean_path:
        clean_path = [behaviors[0]["behavior_idx"]]
        seen = {clean_path[0]}

    steps: List[Dict[str, Any]] = [
        {
            "step": 0,
            "is_root": True,
            "behavior_idx": None,
            "behavior_id": None,
            "short_flow": None,
            "zone": None,
            "pe_count": total_pe,
            "pe_pct": 100.0,
            "mean_tc": round(global_tc_mean, 2),
            "tc_delta": 0.0,
            "tc_delta_pct": 0.0,
        }
    ]

    current_set: set = set()
    for step_num, b_idx in enumerate(clean_path, start=1):
        if step_num == 1:
            current_set = set(beh_sets[b_idx])
        else:
            current_set = current_set.intersection(beh_sets[b_idx])

        pe_count = len(current_set)
        mean_tc_raw = (sum(tc_vals[pe_i] for pe_i in current_set) / pe_count) if pe_count > 0 else None
        mean_tc_round = round(mean_tc_raw, 2) if mean_tc_raw is not None else None
        prev_tc = steps[-1]["mean_tc"]
        tc_delta = (
            round(mean_tc_raw - prev_tc, 2)
            if (mean_tc_raw is not None and prev_tc is not None)
            else None
        )
        tc_delta_pct = (
            round(100.0 * (mean_tc_raw - prev_tc) / prev_tc, 1)
            if (mean_tc_raw is not None and prev_tc not in (None, 0))
            else None
        )
        b_info = beh_by_idx[b_idx]
        steps.append({
            "step": step_num,
            "is_root": False,
            "behavior_idx": b_idx,
            "behavior_id": b_info["id"],
            "short_flow": b_info["short_flow"],
            "zone": b_info["zone"],
            "pe_count": pe_count,
            "pe_pct": round(100.0 * pe_count / max(1, total_pe), 1),
            "mean_tc": mean_tc_round,
            "tc_delta": tc_delta,
            "tc_delta_pct": tc_delta_pct,
        })

    current_pe_count = len(current_set)
    current_pe_pct = round(100.0 * current_pe_count / max(1, total_pe), 1)
    current_mean_tc = steps[-1]["mean_tc"]

    def _beh_activity_set(b_obj: Dict[str, Any]) -> Set[str]:
        dag_nodes = (b_obj.get("dag") or {}).get("nodes") or []
        acts: Set[str] = set()
        for nd in dag_nodes:
            d = nd.get("data") or {}
            act = d.get("activity") or d.get("label")
            if act:
                acts.add(str(act).strip().lower())
        return acts

    path_activities: Set[str] = set()
    for p_idx in clean_path:
        path_activities.update(_beh_activity_set(beh_by_idx[p_idx]))

    top_neighbors: List[Dict[str, Any]] = []

    for cand_idx in range(n_behaviors):
        if cand_idx in seen:
            continue
        b_cand = beh_by_idx[cand_idx]
        inter_set = current_set.intersection(beh_sets[cand_idx])
        co_pe = len(inter_set)
        confidence_pct = round(100.0 * co_pe / current_pe_count, 1) if current_pe_count > 0 else 0.0
        combined_tc_raw = (sum(tc_vals[pe_i] for pe_i in inter_set) / co_pe) if co_pe > 0 else None
        combined_tc = round(combined_tc_raw, 2) if combined_tc_raw is not None else None
        tc_delta = (
            round(combined_tc_raw - current_mean_tc, 2)
            if (combined_tc_raw is not None and current_mean_tc is not None)
            else None
        )

        entry = {
            "neighbor_idx": cand_idx,
            "neighbor_id": b_cand["id"],
            "short_flow": b_cand["short_flow"],
            "zone": b_cand["zone"],
            "S": b_cand["S"],
            "TC": b_cand["TC"],
            "co_pe": co_pe,
            "confidence_pct": confidence_pct,
            "combined_tc": combined_tc,
            "tc_delta": tc_delta,
            "no_co_occurrence": co_pe == 0,
        }
        # Exclude near-duplicate / structurally redundant behaviors:
        # >= 98% co-occurrence with current path AND introduces no new activities
        cand_acts = _beh_activity_set(b_cand)
        is_structurally_redundant = (
            exclude_redundant
            and confidence_pct >= 98.0
            and bool(cand_acts)
            and cand_acts.issubset(path_activities)
        )
        if co_pe > 0 and not is_structurally_redundant:
            top_neighbors.append(entry)

    top_neighbors.sort(key=lambda x: (x["confidence_pct"], x["co_pe"]), reverse=True)

    return {
        "status": "ok",
        "cfg_idx": cfg_idx,
        "total_pe": total_pe,
        "global_pe_tc_mean": global_tc_mean,
        "path": clean_path,
        "current_pe_count": current_pe_count,
        "current_pe_pct": current_pe_pct,
        "current_mean_tc": current_mean_tc,
        "steps": steps,
        "top_neighbors": top_neighbors,
    }


def compute_regression_tree_analysis(
    store: DataStore,
    cfg_idx: int,
    max_depth: int = 3,
    min_samples_leaf: int = 25,
) -> Dict[str, Any]:
    """
    Pure-Python CART Regression Tree (like Chiara's oc_tree_analysis.py) that explains
    Completion Time (TC) using the Situation Table binary features (Behaviors B1..BN).
    Finds which Behaviors (and combinations of Behaviors) drive Process Executions into
    slow bottlenecks vs fast completions.
    """
    runs = getattr(store.bundle, "cfg_runs", [])
    if not (0 <= cfg_idx < len(runs)):
        cfg_idx = 0
    run = runs[cfg_idx]
    patterns = getattr(run, "patterns", [])
    n_behaviors = len(patterns)
    n_pe = store.n_executions

    tc_vals = store.kpis.get("TC", store.kpis[store.primary_kpi])["values"]
    cfg_tuple = tuple(run.cfg)
    cfg_label = store.get_configurations()[cfg_idx]["label"]

    if n_behaviors == 0 or n_pe == 0:
        return {"status": "empty", "cfg_idx": cfg_idx, "nodes": [], "leaves": [], "feature_importance": []}

    # Precompute short names and binary membership sets
    beh_info = []
    beh_sets = []
    for b_idx, pat in enumerate(patterns):
        bid = f"B{b_idx + 1}"
        bset = set(getattr(pat, "in_exec_idx", []))
        meta = behavior_to_petri_net_and_dag(
            pat.pattern, bid, cfg_label, store=store, cfg_tuple=cfg_tuple, pat=pat
        )["description"]
        beh_info.append({
            "behavior_idx": b_idx,
            "id": bid,
            "short_flow": meta["short_name"],
            "S": len(bset),
        })
        beh_sets.append(bset)

    global_mean = sum(tc_vals) / n_pe
    total_ss = sum((v - global_mean) ** 2 for v in tc_vals)

    nodes_out: List[Dict[str, Any]] = []
    leaves_out: List[Dict[str, Any]] = []
    importance_scores: Dict[int, float] = {}
    node_counter = [0]

    def _fit_node(pe_indices: List[int], depth: int, path_conditions: List[Dict[str, Any]]) -> int:
        my_id = node_counter[0]
        node_counter[0] += 1

        n_samples = len(pe_indices)
        mean_val = (sum(tc_vals[i] for i in pe_indices) / n_samples) if n_samples > 0 else 0.0
        node_ss = sum((tc_vals[i] - mean_val) ** 2 for i in pe_indices)

        # Stopping criteria
        if depth >= max_depth or n_samples < 2 * min_samples_leaf or node_ss <= 1e-6:
            leaf_data = {
                "node_id": my_id,
                "is_leaf": True,
                "depth": depth,
                "n_samples": n_samples,
                "sample_pct": round(100.0 * n_samples / n_pe, 1),
                "mean_tc": round(mean_val, 2),
                "delta_vs_global": round(mean_val - global_mean, 2),
                "path": path_conditions,
                "pe_sample": [store.pe_ids[i] for i in pe_indices[:10]],
            }
            nodes_out.append(leaf_data)
            leaves_out.append(leaf_data)
            return my_id

        # Find best binary split among Behaviors B_0 .. B_{N-1}
        best_gain = 0.0
        best_b_idx = -1
        best_left: List[int] = []
        best_right: List[int] = []

        for b_idx in range(n_behaviors):
            bset = beh_sets[b_idx]
            left_pe = [i for i in pe_indices if i not in bset]  # Behavior = N (0)
            right_pe = [i for i in pe_indices if i in bset]     # Behavior = Y (1)

            n_l = len(left_pe)
            n_r = len(right_pe)
            if n_l < min_samples_leaf or n_r < min_samples_leaf:
                continue

            mean_l = sum(tc_vals[i] for i in left_pe) / n_l
            mean_r = sum(tc_vals[i] for i in right_pe) / n_r
            # Variance reduction (SSE gain)
            gain = (n_l * (mean_l - mean_val) ** 2) + (n_r * (mean_r - mean_val) ** 2)
            if gain > best_gain:
                best_gain = gain
                best_b_idx = b_idx
                best_left = left_pe
                best_right = right_pe

        if best_b_idx < 0:
            leaf_data = {
                "node_id": my_id,
                "is_leaf": True,
                "depth": depth,
                "n_samples": n_samples,
                "sample_pct": round(100.0 * n_samples / n_pe, 1),
                "mean_tc": round(mean_val, 2),
                "delta_vs_global": round(mean_val - global_mean, 2),
                "path": path_conditions,
                "pe_sample": [store.pe_ids[i] for i in pe_indices[:10]],
            }
            nodes_out.append(leaf_data)
            leaves_out.append(leaf_data)
            return my_id

        importance_scores[best_b_idx] = importance_scores.get(best_b_idx, 0.0) + best_gain
        b_meta = beh_info[best_b_idx]

        # Reserve slot in nodes_out
        placeholder = {
            "node_id": my_id,
            "is_leaf": False,
            "depth": depth,
            "n_samples": n_samples,
            "sample_pct": round(100.0 * n_samples / n_pe, 1),
            "mean_tc": round(mean_val, 2),
            "delta_vs_global": round(mean_val - global_mean, 2),
            "split_behavior_idx": best_b_idx,
            "split_behavior_id": b_meta["id"],
            "split_behavior_flow": b_meta["short_flow"],
            "left_child_id": None,
            "right_child_id": None,
            "path": path_conditions,
        }
        nodes_out.append(placeholder)

        cond_no = {
            "behavior_idx": best_b_idx,
            "behavior_id": b_meta["id"],
            "short_flow": b_meta["short_flow"],
            "present": False,
            "label": f"{b_meta['id']} Assente (N)",
        }
        cond_yes = {
            "behavior_idx": best_b_idx,
            "behavior_id": b_meta["id"],
            "short_flow": b_meta["short_flow"],
            "present": True,
            "label": f"{b_meta['id']} Presente (Y)",
        }

        left_id = _fit_node(best_left, depth + 1, path_conditions + [cond_no])
        right_id = _fit_node(best_right, depth + 1, path_conditions + [cond_yes])
        placeholder["left_child_id"] = left_id
        placeholder["right_child_id"] = right_id
        return my_id

    _fit_node(list(range(n_pe)), 0, [])

    # Sort leaves from slowest (bottleneck) to fastest
    leaves_sorted = sorted(leaves_out, key=lambda x: x["mean_tc"], reverse=True)

    # Normalize feature importances
    tot_imp = sum(importance_scores.values()) or 1.0
    feat_imp = [
        {
            "behavior_idx": b_idx,
            "id": beh_info[b_idx]["id"],
            "short_flow": beh_info[b_idx]["short_flow"],
            "S": beh_info[b_idx]["S"],
            "importance_pct": round(100.0 * score / tot_imp, 1),
        }
        for b_idx, score in sorted(importance_scores.items(), key=lambda kv: kv[1], reverse=True)
    ]

    explained_var = sum(importance_scores.values())
    r2_score = (explained_var / total_ss) if total_ss > 0 else 0.0

    return {
        "status": "ok",
        "cfg_idx": cfg_idx,
        "cfg_label": cfg_label,
        "max_depth": max_depth,
        "min_samples_leaf": min_samples_leaf,
        "global_mean_tc": round(global_mean, 2),
        "r2_score": round(r2_score, 3),
        "n_leaves": len(leaves_out),
        "max_leaf_gap": round(leaves_sorted[0]["mean_tc"] - leaves_sorted[-1]["mean_tc"], 2) if leaves_sorted else 0.0,
        "nodes": nodes_out,
        "leaves_ranked": leaves_sorted,
        "feature_importance": feat_imp,
    }

