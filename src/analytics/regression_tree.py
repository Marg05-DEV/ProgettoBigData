from __future__ import annotations

import math
from collections import Counter
from typing import Any, Dict, List, Optional, Set, Tuple

from src.analytics.tab1_behaviors_list import compute_behavior_centric_distribution
from src.dataset.dataset_store import DataStore


def _get_tc_values(store: DataStore) -> List[float]:
    kpis = getattr(store, "kpis", None) or {}
    if "TC" in kpis and isinstance(kpis["TC"], dict) and "values" in kpis["TC"]:
        return [float(v) for v in kpis["TC"]["values"]]
    if "TC" in kpis and isinstance(kpis["TC"], (list, tuple)):
        return [float(v) for v in kpis["TC"]]
    kv = getattr(store.bundle, "kpi_values", None) or {}
    for key in ("duration", "TC", getattr(store, "primary_kpi", "duration")):
        if key in kv:
            return [float(v) for v in kv[key]]
    first = next(iter(kv.values()), [])
    return [float(v) for v in first]


def _node_stats(pe_idxs: List[int], tc_vals: List[float]) -> Tuple[int, float, float, float]:
    """Returns (n, mean, sse, std) in seconds."""
    n = len(pe_idxs)
    if n == 0:
        return 0, 0.0, 0.0, 0.0
    total = sum(tc_vals[i] for i in pe_idxs)
    mean = total / n
    sse = sum((tc_vals[i] - mean) ** 2 for i in pe_idxs)
    std = math.sqrt(sse / n)
    return n, mean, sse, std


def compute_regression_tree(
    store: DataStore,
    cfg_idx: int,
    max_depth: int = 3,
    min_leaf: int = 30,
    forced_root_idx: Optional[int] = None,
    subset_pe_idxs: Optional[List[int]] = None,
    min_var_red_pct: float = 5.0,
    expanded_paths: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """
    Fits a CART-style Regression Tree (MSE / variance reduction criterion) on TC (duration)
    using all behaviors of `cfg_idx` as binary features (present=YES vs absent=NO).
    Stopping criteria:
      - max_depth (can be overridden branch-by-branch via `expanded_paths`)
      - min_leaf (minimum PEs per child)
      - min_var_red_pct (pre-pruning: minimum local MSE variance reduction %;
        can be overridden on a specific leaf via `expanded_paths`)
    """
    runs = getattr(store.bundle, "cfg_runs", [])
    if not runs:
        return {"status": "error", "message": "Nessuna configurazione disponibile."}
    if not (0 <= cfg_idx < len(runs)):
        cfg_idx = 0

    tc_vals: List[float] = _get_tc_values(store)
    n_total = len(tc_vals)
    if n_total == 0:
        return {"status": "error", "message": "Nessuna Process Execution disponibile."}

    global_mean_tc = sum(tc_vals) / n_total

    if subset_pe_idxs is not None:
        valid_pe = sorted({int(i) for i in subset_pe_idxs if 0 <= int(i) < n_total})
    else:
        valid_pe = list(range(n_total))

    if not valid_pe:
        return {"status": "error", "message": "Nessuna Process Execution nello split selezionato."}

    max_depth = max(1, min(6, int(max_depth)))
    min_leaf = max(2, int(min_leaf))
    min_var_red_pct = max(0.0, min(50.0, float(min_var_red_pct)))
    expanded_set: Set[str] = set(expanded_paths or [])

    bdist = compute_behavior_centric_distribution(store, cfg_idx, k_sigma=1.0)
    behaviors = bdist.get("behaviors", [])
    beh_by_idx = {b["behavior_idx"]: b for b in behaviors}
    patterns = getattr(runs[cfg_idx], "patterns", [])

    beh_sets: List[Tuple[int, Set[int]]] = []
    for b_idx, pat in enumerate(patterns):
        pset = set(getattr(pat, "in_exec_idx", []))
        if pset:
            beh_sets.append((b_idx, pset))

    nodes_flat: List[Dict[str, Any]] = []
    n_root = len(valid_pe)

    def fit(
        pe_idxs: List[int],
        depth: int,
        used: Set[int],
        rules: List[Dict[str, Any]],
        path_id: str,
        force_idx: Optional[int] = None,
    ) -> Dict[str, Any]:
        nid = path_id
        n, mean_tc, sse, std_tc = _node_stats(pe_idxs, tc_vals)
        is_manual_exp = nid in expanded_set

        node: Dict[str, Any] = {
            "id": nid,
            "depth": depth,
            "n": n,
            "pct_of_root": round(100.0 * n / max(1, n_root), 1),
            "pct_of_log": round(100.0 * n / max(1, n_total), 1),
            "mean_tc": round(mean_tc, 2),
            "std_tc": round(std_tc, 2),
            "delta_vs_log": round(mean_tc - global_mean_tc, 2),
            "sse": sse,
            "rules": rules,
            "pe_idxs": pe_idxs,
            "is_leaf": True,
            "split_behavior": None,
            "var_red_pct": 0.0,
            "can_expand": False,
            "next_best_id": None,
            "next_best_var_red": 0.0,
            "is_manually_expanded": False,
            "stop_reason": None,
            "yes_child": None,
            "no_child": None,
        }

        # Find best candidate split (even at max_depth, to know if leaf is expandable!)
        best: Optional[Tuple[float, int, List[int], List[int]]] = None
        if n >= 2 * min_leaf or (force_idx is not None and n >= 2):
            candidates = (
                [(bi, bs) for bi, bs in beh_sets if bi == force_idx]
                if force_idx is not None
                else beh_sets
            )
            for b_idx, bset in candidates:
                if b_idx in used:
                    continue
                yes_pe = [i for i in pe_idxs if i in bset]
                no_pe = [i for i in pe_idxs if i not in bset]
                if force_idx is None and (len(yes_pe) < min_leaf or len(no_pe) < min_leaf):
                    continue
                if not yes_pe or not no_pe:
                    continue
                _, _, sse_y, _ = _node_stats(yes_pe, tc_vals)
                _, _, sse_n, _ = _node_stats(no_pe, tc_vals)
                gain = sse - (sse_y + sse_n)
                if best is None or gain > best[0]:
                    best = (gain, b_idx, yes_pe, no_pe)

        best_var_red = round(100.0 * best[0] / sse, 1) if (best is not None and sse > 0) else 0.0

        # Decide whether to split automatically or via manual branch expansion
        within_depth = depth < max_depth
        passes_gain = (force_idx is not None) or (best_var_red >= min_var_red_pct)
        should_split = (
            best is not None
            and (force_idx is not None or best[0] > 1e-6)
            and ((within_depth and passes_gain) or (is_manual_exp and depth < 7))
        )

        if should_split and best is not None:
            gain, b_idx, yes_pe, no_pe = best
            b_info = beh_by_idx.get(b_idx, {})
            b_id = b_info.get("id", f"B{b_idx + 1}")

            node["is_leaf"] = False
            node["var_red_pct"] = best_var_red
            node["is_manually_expanded"] = bool(is_manual_exp and (not within_depth or not passes_gain))
            node["split_behavior"] = {
                "behavior_idx": b_idx,
                "id": b_id,
                "S": b_info.get("S", len(getattr(patterns[b_idx], "in_exec_idx", []))),
                "TC": b_info.get("TC", 0.0),
                "dag": b_info.get("dag"),
            }
            next_used = used | {b_idx}
            rule_yes = rules + [{"behavior_idx": b_idx, "id": b_id, "present": True}]
            rule_no = rules + [{"behavior_idx": b_idx, "id": b_id, "present": False}]
            node["yes_child"] = fit(yes_pe, depth + 1, next_used, rule_yes, f"{path_id}.Y", None)
            node["no_child"] = fit(no_pe, depth + 1, next_used, rule_no, f"{path_id}.N", None)
        else:
            if best is not None and best[0] > 1e-6 and depth < 7:
                b_info = beh_by_idx.get(best[1], {})
                node["can_expand"] = True
                node["next_best_id"] = b_info.get("id", f"B{best[1] + 1}")
                node["next_best_var_red"] = best_var_red
                node["stop_reason"] = "max_depth" if not within_depth else "gain_below_threshold"
            else:
                node["stop_reason"] = "min_leaf" if n < 2 * min_leaf else "no_split"

        rule_text = (
            " ∧ ".join(f"{r['id']}={'SÌ' if r['present'] else 'NO'}" for r in rules)
            if rules
            else "Tutte le PE"
        )
        nodes_flat.append({
            "id": nid,
            "depth": depth,
            "is_leaf": node["is_leaf"],
            "n": n,
            "pct_of_log": node["pct_of_log"],
            "mean_tc": node["mean_tc"],
            "std_tc": node["std_tc"],
            "delta_vs_log": node["delta_vs_log"],
            "rule_text": rule_text,
            "rules": rules,
            "split_id": node["split_behavior"]["id"] if node["split_behavior"] else None,
            "split_idx": node["split_behavior"]["behavior_idx"] if node["split_behavior"] else None,
            "pe_idxs": pe_idxs,
        })
        return node

    root = fit(valid_pe, 0, set(), [], "R", forced_root_idx)

    # Compute total variance explained (R^2) across leaves
    def _leaf_sse(nd: Dict[str, Any]) -> float:
        if nd["is_leaf"]:
            return float(nd["sse"])
        return _leaf_sse(nd["yes_child"]) + _leaf_sse(nd["no_child"])

    total_sse = float(root["sse"])
    r2_pct = round(max(0.0, 100.0 * (1.0 - _leaf_sse(root) / total_sse)), 1) if total_sse > 0 else 0.0

    # Strip internal `sse` from response
    def _strip_sse(nd: Dict[str, Any]) -> Dict[str, Any]:
        nd.pop("sse", None)
        if not nd["is_leaf"]:
            _strip_sse(nd["yes_child"])
            _strip_sse(nd["no_child"])
        return nd

    _strip_sse(root)

    cfg_tuple = list(getattr(runs[cfg_idx], "cfg", []))
    lv_names = getattr(store, "level_names", {})
    types = list(getattr(store, "types", []))
    cfg_levels = [
        {"type": t, "level": (lv_names.get(t, [])[cfg_tuple[i]] if i < len(cfg_tuple) and cfg_tuple[i] < len(lv_names.get(t, [])) else f"lv{cfg_tuple[i]}")}
        for i, t in enumerate(types)
    ]

    return {
        "status": "ok",
        "cfg_idx": cfg_idx,
        "cfg_tuple": cfg_tuple,
        "cfg_levels": cfg_levels,
        "n_total_log": n_total,
        "n_root_pe": n_root,
        "is_subset": subset_pe_idxs is not None,
        "global_mean_tc": round(global_mean_tc, 2),
        "r2_pct": r2_pct,
        "max_depth": max_depth,
        "min_leaf": min_leaf,
        "forced_root_idx": forced_root_idx,
        "root": root,
        "nodes_flat": nodes_flat,
    }


def compute_split_attribute_profile(
    store: DataStore,
    pe_idxs: List[int],
    sort_by: str = "lift",  # 'lift' | 'count' | 'tc'
) -> Dict[str, Any]:
    """
    Computes dynamic object-attribute enrichment (Lift, split %, log %, mean TC)
    for any subset of Process Executions `pe_idxs`, independent of the active configuration.
    Also suggests configurations in the bundle whose abstraction levels include each attribute.
    """
    tc_vals: List[float] = _get_tc_values(store)
    n_total = len(tc_vals)
    if n_total == 0:
        return {"status": "ok", "n_split": 0, "n_total": 0, "attributes": []}

    pe_set = {int(i) for i in pe_idxs if 0 <= int(i) < n_total}
    if not pe_set:
        pe_set = set(range(n_total))
    n_split = len(pe_set)
    split_mean_tc = sum(tc_vals[i] for i in pe_set) / n_split
    global_mean_tc = sum(tc_vals) / n_total

    per_type_attrs = getattr(store.bundle, "per_type_attrs", {}) or {}
    pe_objs = getattr(store, "pe_objects_by_type", []) or []
    runs = getattr(store.bundle, "cfg_runs", []) or []
    types = list(getattr(store, "types", []))
    lv_names = getattr(store, "level_names", {}) or {}

    # Pre-index configurations by (object_type, level_name)
    cfg_by_type_level: Dict[Tuple[str, str], List[Dict[str, Any]]] = {}
    for c_idx, run in enumerate(runs):
        tup = list(getattr(run, "cfg", []))
        n_pats = len(getattr(run, "patterns", []))
        if n_pats == 0:
            continue
        for ti, otype in enumerate(types):
            if ti < len(tup):
                lv_list = lv_names.get(otype, [])
                lv = lv_list[tup[ti]] if tup[ti] < len(lv_list) else ""
                if lv:
                    cfg_by_type_level.setdefault((otype, lv), []).append({
                        "cfg_idx": c_idx,
                        "tuple": tup,
                        "n_patterns": n_pats,
                    })

    attributes_out: List[Dict[str, Any]] = []
    for otype, attrs in per_type_attrs.items():
        for aname, amap in attrs:
            if not isinstance(amap, dict) or not amap:
                continue
            uniq_vals = set(amap.values())
            # Keep categorical / banded attributes (2..60 distinct values)
            if len(uniq_vals) < 2 or len(uniq_vals) > 60:
                continue

            c_split: Counter = Counter()
            c_all: Counter = Counter()
            tc_sum_split: Dict[str, float] = {}

            for pe_i in range(n_total):
                if pe_i >= len(pe_objs):
                    continue
                objs = pe_objs[pe_i].get(otype, [])
                vals = {str(amap[o]) for o in objs if o in amap}
                in_split = pe_i in pe_set
                t_val = tc_vals[pe_i]
                for v in vals:
                    c_all[v] += 1
                    if in_split:
                        c_split[v] += 1
                        tc_sum_split[v] = tc_sum_split.get(v, 0.0) + t_val

            rows: List[Dict[str, Any]] = []
            for v, cnt_s in c_split.items():
                cnt_a = c_all[v]
                pct_s = 100.0 * cnt_s / n_split
                pct_a = 100.0 * cnt_a / n_total
                lift = pct_s / pct_a if pct_a > 0 else 1.0
                mean_tc_v = tc_sum_split[v] / cnt_s
                rows.append({
                    "value": v,
                    "count_split": cnt_s,
                    "pct_split": round(pct_s, 1),
                    "count_log": cnt_a,
                    "pct_log": round(pct_a, 1),
                    "lift": round(lift, 2),
                    "mean_tc_split": round(mean_tc_v, 2),
                })

            if sort_by == "count":
                rows.sort(key=lambda r: (-r["count_split"], -r["lift"]))
            elif sort_by == "tc":
                rows.sort(key=lambda r: (-r["mean_tc_split"], -r["lift"]))
            else:
                rows.sort(key=lambda r: (-r["lift"], -r["count_split"]))

            # Find best matching configuration that has this attribute as abstraction level
            matching = cfg_by_type_level.get((otype, aname), [])
            matching_sorted = sorted(matching, key=lambda x: (-x["n_patterns"], x["cfg_idx"]))
            suggested_cfg = matching_sorted[0] if matching_sorted else None

            max_lift = max((r["lift"] for r in rows), default=1.0)
            attributes_out.append({
                "key": f"{otype}.{aname}",
                "object_type": otype,
                "attr_name": aname,
                "distinct_count": len(rows),
                "max_lift": round(max_lift, 2),
                "suggested_cfg": suggested_cfg,
                "values": rows,
            })

    # Order cards so most informative (highest lift) attributes appear first
    attributes_out.sort(key=lambda a: (-a["max_lift"], a["object_type"], a["attr_name"]))

    return {
        "status": "ok",
        "n_split": n_split,
        "n_total": n_total,
        "pct_of_log": round(100.0 * n_split / n_total, 1),
        "split_mean_tc": round(split_mean_tc, 2),
        "global_mean_tc": round(global_mean_tc, 2),
        "delta_vs_log": round(split_mean_tc - global_mean_tc, 2),
        "sort_by": sort_by,
        "attributes": attributes_out,
    }
