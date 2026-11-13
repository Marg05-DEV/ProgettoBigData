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

    cfg_label = store.get_configurations()[cfg_idx]["label"]

    behaviors_out: List[Dict[str, Any]] = []
    for b_idx, pat in enumerate(patterns):
        beh_id = f"B{b_idx + 1}"
        beh_set = set(getattr(pat, "in_exec_idx", []))
        meta = behavior_to_petri_net_and_dag(pat.pattern, beh_id, cfg_label)["description"]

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
    cfg_label = store.get_configurations()[cfg_idx]["label"]
    graphs_and_desc = behavior_to_petri_net_and_dag(pat.pattern, beh_id, cfg_label)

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

    return {
        "cfg_idx": cfg_idx,
        "items": items,
        "overlap": {
            "shared_activities": shared_activities,
            "union_activities": union_activities,
            "pe_co_occurrence_count": len(pe_intersection),
            "pe_union_count": len(pe_union),
            "pe_jaccard_pct": round(100.0 * jaccard_pe, 2),
        },
    }
