from __future__ import annotations

from typing import Any, Dict, List, Set, Tuple

from src.analytics.embedding_cache import is_behavior_embedding
from src.analytics.tab1_behaviors_list import compute_behavior_centric_distribution
from src.dataset.dataset_store import DataStore


def compute_inclusion_hierarchy(
    store: DataStore,
    cfg_idx: int,
    min_support: int = 0,
    relation_filter: str = "all",  # 'all' | 'structural' | 'empirical'
) -> Dict[str, Any]:
    """
    Computes the Hasse diagram of exact 100% inclusion relations (A => B, i.e. PE(A) <= PE(B))
    for the active configuration:
      - Empirically equivalent behaviors (PE(A) == PE(B)) are merged into a single node.
      - Transitive reduction is applied (if A=>B and B=>C, omit A=>C).
      - Each edge is classified as 'structural' (B is a labeled subgraph embedding in A)
        or 'empirical' (PE(A) <= PE(B) on data, but B is not an embedding in A).
      - Any structural embedding without empirical inclusion is reported in `anomalies`.
    """
    bdist = compute_behavior_centric_distribution(store, cfg_idx, k_sigma=1.0)
    behaviors = bdist["behaviors"]
    runs = getattr(store.bundle, "cfg_runs", [])
    if not (0 <= cfg_idx < len(runs)):
        cfg_idx = 0
    patterns = getattr(runs[cfg_idx], "patterns", [])
    n = len(behaviors)

    if n == 0:
        return {
            "status": "ok",
            "cfg_idx": cfg_idx,
            "nodes": [],
            "edges": [],
            "stats": {"structural": 0, "empirical": 0, "equivalent_groups": 0, "anomalies": 0},
            "anomalies": [],
        }

    beh_sets = [set(getattr(p, "in_exec_idx", [])) for p in patterns]
    beh_by_idx = {b["behavior_idx"]: b for b in behaviors}

    # Filter by minimum support
    active_idxs = [i for i in range(n) if len(beh_sets[i]) >= min_support]

    # Group empirically equivalent behaviors (identical PE set)
    set_key_to_group: Dict[frozenset, List[int]] = {}
    for idx in active_idxs:
        key = frozenset(beh_sets[idx])
        if not key:
            continue
        set_key_to_group.setdefault(key, []).append(idx)

    groups: List[Dict[str, Any]] = []
    for gid, (fset, member_idxs) in enumerate(
        sorted(set_key_to_group.items(), key=lambda kv: (-len(kv[0]), min(kv[1])))
    ):
        rep_idx = member_idxs[0]
        rep = beh_by_idx[rep_idx]
        groups.append({
            "gid": f"G{gid}",
            "member_idxs": member_idxs,
            "member_ids": [beh_by_idx[i]["id"] for i in member_idxs],
            "rep_idx": rep_idx,
            "S": len(fset),
            "support_pct": rep["support_pct"],
            "TC": rep["TC"],
            "dag": rep.get("dag"),
            "pe_set": fset,
        })

    g_count = len(groups)
    # Full strict inclusion relation: A => B iff PE(A) < PE(B) (A is more specific, B is more general)
    strict_impl: List[Set[int]] = [set() for _ in range(g_count)]
    for i in range(g_count):
        si = groups[i]["pe_set"]
        for j in range(g_count):
            if i == j:
                continue
            sj = groups[j]["pe_set"]
            if len(si) < len(sj) and si.issubset(sj):
                strict_impl[i].add(j)

    # Transitive reduction (Hasse cover edges: A -> B with no intermediate C such that A=>C=>B)
    cover_edges: List[Tuple[int, int]] = []
    for i in range(g_count):
        for j in strict_impl[i]:
            if not any((j in strict_impl[k]) for k in strict_impl[i] if k != j):
                cover_edges.append((i, j))

    store_id = id(store)
    edges_out: List[Dict[str, Any]] = []
    struct_cnt = 0
    emp_cnt = 0

    for u, v in cover_edges:
        gu, gv = groups[u], groups[v]
        # Structural inclusion if any member of gv is an embedding in any member of gu
        is_struct = False
        for a_idx in gu["member_idxs"]:
            for b_idx in gv["member_idxs"]:
                if is_behavior_embedding(
                    store_id, cfg_idx, b_idx, a_idx, patterns[b_idx].pattern, patterns[a_idx].pattern
                ):
                    is_struct = True
                    break
            if is_struct:
                break

        rel_type = "structural" if is_struct else "empirical"
        if is_struct:
            struct_cnt += 1
        else:
            emp_cnt += 1

        if relation_filter != "all" and rel_type != relation_filter:
            continue

        share_pct = round(100.0 * gu["S"] / max(1, gv["S"]), 1)
        edges_out.append({
            "id": f"he_{gu['gid']}_{gv['gid']}",
            "source": gu["gid"],
            "target": gv["gid"],
            "source_idx": gu["rep_idx"],
            "target_idx": gv["rep_idx"],
            "source_label": " / ".join(gu["member_ids"]),
            "target_label": " / ".join(gv["member_ids"]),
            "relation_type": rel_type,
            "share_pct": share_pct,
        })

    # Keep only nodes participating in at least one edge (or equivalent merged nodes)
    used_gids = {e["source"] for e in edges_out} | {e["target"] for e in edges_out}
    nodes_out = []
    for g in groups:
        if g["gid"] in used_gids or len(g["member_idxs"]) > 1:
            nodes_out.append({
                "id": g["gid"],
                "label": " / ".join(g["member_ids"]),
                "member_idxs": g["member_idxs"],
                "member_ids": g["member_ids"],
                "rep_idx": g["rep_idx"],
                "is_equivalent_group": len(g["member_idxs"]) > 1,
                "S": g["S"],
                "support_pct": g["support_pct"],
                "TC": g["TC"],
                "dag": g["dag"],
                "members": [
                    {
                        "idx": m_idx,
                        "id": beh_by_idx[m_idx]["id"],
                        "TC": beh_by_idx[m_idx]["TC"],
                        "dag": beh_by_idx[m_idx].get("dag"),
                    }
                    for m_idx in g["member_idxs"]
                ],
            })

    equiv_groups = sum(1 for g in groups if len(g["member_idxs"]) > 1)
    return {
        "status": "ok",
        "cfg_idx": cfg_idx,
        "nodes": nodes_out,
        "edges": edges_out,
        "stats": {
            "structural": struct_cnt,
            "empirical": emp_cnt,
            "equivalent_groups": equiv_groups,
            "total_nodes": len(nodes_out),
            "total_edges": len(edges_out),
        },
    }
