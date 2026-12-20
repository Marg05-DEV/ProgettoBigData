from __future__ import annotations

from typing import Any, Dict, List, Optional

from src.analytics.embedding_cache import is_behavior_embedding
from src.analytics.modal_behavior_detail import compute_behavior_detail
from src.dataset.dataset_store import DataStore


def compare_behaviors(
    store: DataStore,
    cfg_idx: int,
    behavior_indices: List[int],
    kpi_key: str,
    partition: Dict[str, Any],
    other_cfg_idx: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Side-by-side comparison of 2 selected Behaviors (within the same configuration or cross-config).
    Computes:
      - 2x2 contingency matrix counts (A&B, A&!B, !A&B, !A&!B) and exact 100% implication
      - Block A relation KPIs: Jaccard, shared PEs, and delta_tc_shared_vs_exclusive (TC_excl - TC_shared)
      - Block C structural comparison via shared cached subgraph isomorphism (embedding)
    """
    runs = getattr(store.bundle, "cfg_runs", [])
    if not (0 <= cfg_idx < len(runs)):
        cfg_idx = 0

    cfg_b = other_cfg_idx if (other_cfg_idx is not None and 0 <= other_cfg_idx < len(runs)) else cfg_idx
    cfg_list = [cfg_idx, cfg_b] if len(behavior_indices) >= 2 else [cfg_idx] * len(behavior_indices)

    items: List[Dict[str, Any]] = []
    pe_sets: List[set] = []
    pat_objs: List[Any] = []
    item_cfgs: List[int] = []
    item_idxs: List[int] = []

    for c_i, b_i in zip(cfg_list, behavior_indices[:2]):
        pats = getattr(runs[c_i], "patterns", [])
        if 0 <= b_i < len(pats):
            detail = compute_behavior_detail(store, c_i, b_i, kpi_key, partition)
            detail["cfg_idx"] = c_i
            items.append(detail)
            pe_sets.append(set(getattr(pats[b_i], "in_exec_idx", [])))
            pat_objs.append(pats[b_i])
            item_cfgs.append(c_i)
            item_idxs.append(b_i)

    act_sets = [set(item["description"]["activity_sequence"]) for item in items]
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
    tc_vals = store.kpis.get("TC", store.kpis[store.primary_kpi])["values"]
    matrix: Dict[str, Any] = {"total_pe": total_pe}
    structural: Dict[str, Any] = {"relation": "none", "label": "Nessuna relazione strutturale"}
    delta_tc_shared_vs_excl: Optional[float] = None
    broader_id: Optional[str] = None

    if len(pe_sets) == 2:
        set_a, set_b = pe_sets[0], pe_sets[1]
        s_a, s_b = len(set_a), len(set_b)
        pe_both = len(pe_intersection)
        only_a_set = set_a - set_b
        only_b_set = set_b - set_a
        pe_only_a = len(only_a_set)
        pe_only_b = len(only_b_set)
        pe_neither = max(0, total_pe - len(pe_union))

        a_in_b_pct = round(100.0 * pe_both / s_a, 1) if s_a > 0 else 0.0
        b_in_a_pct = round(100.0 * pe_both / s_b, 1) if s_b > 0 else 0.0

        # Exact 100% implication check
        if pe_both == 0:
            implication = "disjoint"
        elif pe_only_a == 0 and pe_only_b == 0:
            implication = "equivalent"
        elif pe_only_a == 0:
            implication = "a_implies_b"
        elif pe_only_b == 0:
            implication = "b_implies_a"
        else:
            implication = "partial"

        # Delta TC shared vs exclusive of the broader behavior (same sign convention as TC_comp - TC:
        # positive = shared PEs are faster than exclusive PEs of broader behavior)
        broader_excl = only_a_set if s_a >= s_b else only_b_set
        broader_id = items[0]["id"] if s_a >= s_b else items[1]["id"]
        if pe_both > 0 and len(broader_excl) > 0:
            tc_shared = sum(tc_vals[i] for i in pe_intersection) / pe_both
            tc_excl = sum(tc_vals[i] for i in broader_excl) / len(broader_excl)
            delta_tc_shared_vs_excl = round(tc_excl - tc_shared, 2)

        # Block C: Structural embedding check (same cached function as Hasse hierarchy)
        id_a, id_b = items[0]["id"], items[1]["id"]
        if item_cfgs[0] == item_cfgs[1]:
            store_id = id(store)
            a_in_b = is_behavior_embedding(store_id, cfg_idx, item_idxs[0], item_idxs[1], pat_objs[0].pattern, pat_objs[1].pattern)
            b_in_a = is_behavior_embedding(store_id, cfg_idx, item_idxs[1], item_idxs[0], pat_objs[1].pattern, pat_objs[0].pattern)
        else:
            # Cross-config uncached direct check
            a_in_b = is_behavior_embedding(id(store), -1, item_idxs[0], item_idxs[1], pat_objs[0].pattern, pat_objs[1].pattern)
            b_in_a = is_behavior_embedding(id(store), -1, item_idxs[1], item_idxs[0], pat_objs[1].pattern, pat_objs[0].pattern)

        if a_in_b and b_in_a:
            structural = {
                "relation": "isomorphic",
                "label": f"{id_a} e {id_b} sono strutturalmente isomorfi",
                "shared_activities": shared_activities,
                "added_in_a": items[0]["comparison_highlights"]["exclusive_activities"],
                "added_in_b": items[1]["comparison_highlights"]["exclusive_activities"],
            }
        elif a_in_b:
            structural = {
                "relation": "a_subgraph_of_b",
                "label": f"{id_a} è un sottografo strutturale di {id_b}",
                "shared_activities": shared_activities,
                "added_in_a": items[0]["comparison_highlights"]["exclusive_activities"],
                "added_in_b": items[1]["comparison_highlights"]["exclusive_activities"],
            }
        elif b_in_a:
            structural = {
                "relation": "b_subgraph_of_a",
                "label": f"{id_b} è un sottografo strutturale di {id_a}",
                "shared_activities": shared_activities,
                "added_in_a": items[0]["comparison_highlights"]["exclusive_activities"],
                "added_in_b": items[1]["comparison_highlights"]["exclusive_activities"],
            }
        else:
            structural = {
                "relation": "none",
                "label": "Nessuna relazione strutturale",
                "shared_activities": shared_activities,
                "added_in_a": items[0]["comparison_highlights"]["exclusive_activities"],
                "added_in_b": items[1]["comparison_highlights"]["exclusive_activities"],
            }

        matrix = {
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
            "delta_tc_shared_vs_excl": delta_tc_shared_vs_excl,
            "broader_id": broader_id,
        }

    return {
        "cfg_idx": cfg_idx,
        "other_cfg_idx": cfg_b,
        "items": items,
        "overlap": {
            "shared_activities": shared_activities,
            "union_activities": union_activities,
            "pe_co_occurrence_count": len(pe_intersection),
            "pe_union_count": len(pe_union),
            "pe_jaccard_pct": round(100.0 * jaccard_pe, 2),
            "matrix": matrix,
            "structural": structural,
        },
    }
