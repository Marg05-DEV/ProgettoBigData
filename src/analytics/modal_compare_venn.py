from __future__ import annotations

from typing import Any, Dict, List

from src.dataset.dataset_store import DataStore
from src.analytics.modal_behavior_detail import compute_behavior_detail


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


