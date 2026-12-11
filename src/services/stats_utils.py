from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Set, Tuple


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


