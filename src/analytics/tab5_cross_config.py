from __future__ import annotations

from typing import Any, Dict, List

from src.dataset.behavior_uml_graph import behavior_to_petri_net_and_dag
from src.dataset.dataset_store import DataStore


def compute_cross_config_analysis(
    store: DataStore,
    cfg_idx: int,
    behavior_idx: int,
    limit: int = 50,
    offset: int = 0,
) -> Dict[str, Any]:
    """
    Given a behavior in `cfg_idx`, finds correlated behaviors across all OTHER configurations
    in `store.bundle.cfg_runs` based on shared Process Executions (PEs).
    Returns rows sorted by Jaccard descending with relation type (equiv / subset / superset / partial).
    """
    runs = getattr(store.bundle, "cfg_runs", [])
    configs = store.get_configurations()
    if not (0 <= cfg_idx < len(runs)):
        return {"status": "ok", "rows": [], "total": 0, "has_more": False}

    src_pats = getattr(runs[cfg_idx], "patterns", [])
    if not (0 <= behavior_idx < len(src_pats)):
        return {"status": "ok", "rows": [], "total": 0, "has_more": False}

    src_set = set(getattr(src_pats[behavior_idx], "in_exec_idx", []))
    if not src_set:
        return {"status": "ok", "rows": [], "total": 0, "has_more": False}

    all_rows: List[Dict[str, Any]] = []
    for other_cfg_idx, other_run in enumerate(runs):
        if other_cfg_idx == cfg_idx:
            continue
        other_pats = getattr(other_run, "patterns", [])
        if not other_pats:
            continue
        cfg_meta = configs[other_cfg_idx] if other_cfg_idx < len(configs) else {"cfg": list(other_run.cfg), "label": ""}
        cfg_tuple = tuple(other_run.cfg)

        for j, pat in enumerate(other_pats):
            o_set = set(getattr(pat, "in_exec_idx", []))
            if not o_set:
                continue
            inter = len(src_set & o_set)
            if inter == 0:
                continue
            union = len(src_set | o_set)
            jacc = inter / union if union > 0 else 0.0
            if src_set == o_set:
                rel = "equiv"
                rel_symbol = "≈ (100%)"
            elif src_set.issubset(o_set):
                rel = "subset"
                rel_symbol = "⊂ (contenuto in)"
            elif o_set.issubset(src_set):
                rel = "superset"
                rel_symbol = "⊃ (contiene)"
            else:
                rel = "partial"
                rel_symbol = "∩ (parziale)"

            all_rows.append({
                "other_cfg_idx": other_cfg_idx,
                "other_cfg_tuple": list(cfg_tuple),
                "other_cfg_label": cfg_meta.get("label", ""),
                "other_behavior_idx": j,
                "other_behavior_id": f"B{j + 1}",
                "other_S": len(o_set),
                "shared_pe": inter,
                "jaccard_pct": round(100.0 * jacc, 1),
                "relation": rel,
                "relation_label": rel_symbol,
                "_pat": pat,
                "_cfg_tuple": cfg_tuple,
            })

    all_rows.sort(key=lambda r: (-r["jaccard_pct"], -r["shared_pe"], r["other_cfg_idx"], r["other_behavior_idx"]))
    total = len(all_rows)
    page = all_rows[offset : offset + limit]

    # Build lightweight DAGs only for the visible page rows
    out_rows: List[Dict[str, Any]] = []
    for r in page:
        pat = r.pop("_pat")
        ct = r.pop("_cfg_tuple")
        g = behavior_to_petri_net_and_dag(
            pat.pattern, r["other_behavior_id"], r["other_cfg_label"], store=store, cfg_tuple=ct, pat=pat
        )
        r["dag"] = g["dag"]
        out_rows.append(r)

    return {
        "status": "ok",
        "cfg_idx": cfg_idx,
        "behavior_idx": behavior_idx,
        "behavior_id": f"B{behavior_idx + 1}",
        "source_S": len(src_set),
        "total": total,
        "offset": offset,
        "limit": limit,
        "has_more": (offset + limit) < total,
        "rows": out_rows,
    }
