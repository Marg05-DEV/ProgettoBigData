from __future__ import annotations

import math
from typing import Any, Dict, List, Set

from src.dataset.dataset_store import DataStore
from src.analytics.tab1_behaviors_list import compute_behavior_centric_distribution
from src.analytics.tab3_strategic_map import build_strategic_bubbles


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

    # 1. Build Strategic Quadrant Bubbles (delegated to strategic_map.py) and Network Nodes
    behaviors, bubbles = build_strategic_bubbles(behaviors, mean_tc, mean_support)
    net_nodes = []
    for b in behaviors:
        s_ratio = b["S"] / max(1, max_support)
        node_size = round(26 + 44 * math.sqrt(s_ratio), 1)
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
                "quadrant": b["quadrant"],
                "size": node_size,
            }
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


