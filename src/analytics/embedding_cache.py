from __future__ import annotations

from typing import Dict, Tuple

import networkx as nx
from networkx.algorithms import isomorphism

# Module-level cache keyed by (id(store), cfg_idx, sub_idx, sup_idx) -> bool
_EMBEDDING_CACHE: Dict[Tuple[int, int, int, int], bool] = {}


def clear_embedding_cache() -> None:
    _EMBEDDING_CACHE.clear()


def _node_match(n1: dict, n2: dict) -> bool:
    return n1.get("label", "") == n2.get("label", "")


def _edge_match(e1: dict, e2: dict) -> bool:
    return e1.get("labels", frozenset()) == e2.get("labels", frozenset())


def is_behavior_embedding(
    store_id: int,
    cfg_idx: int,
    sub_idx: int,
    sup_idx: int,
    g_sub: nx.Graph,
    g_sup: nx.Graph,
) -> bool:
    """
    Tests whether behavior `sub` is a labeled subgraph embedding in `sup`
    (Definitions 7-8 of the paper: subgraph isomorphism preserving node 'label'
    and edge 'labels'). Results are cached per (store_id, cfg_idx, sub_idx, sup_idx).
    """
    if sub_idx == sup_idx:
        return True
    key = (store_id, cfg_idx, sub_idx, sup_idx)
    if key in _EMBEDDING_CACHE:
        return _EMBEDDING_CACHE[key]

    if g_sub is None or g_sup is None:
        _EMBEDDING_CACHE[key] = False
        return False

    if g_sub.number_of_nodes() > g_sup.number_of_nodes() or g_sub.number_of_edges() > g_sup.number_of_edges():
        _EMBEDDING_CACHE[key] = False
        return False

    sub_labels = {d.get("label", "") for _, d in g_sub.nodes(data=True)}
    sup_labels = {d.get("label", "") for _, d in g_sup.nodes(data=True)}
    if not sub_labels.issubset(sup_labels):
        _EMBEDDING_CACHE[key] = False
        return False

    if isinstance(g_sup, nx.MultiDiGraph) or isinstance(g_sub, nx.MultiDiGraph):
        matcher = isomorphism.MultiDiGraphMatcher(g_sup, g_sub, node_match=_node_match, edge_match=_edge_match)
    else:
        matcher = isomorphism.DiGraphMatcher(g_sup, g_sub, node_match=_node_match, edge_match=_edge_match)

    res = bool(matcher.subgraph_is_isomorphic())
    _EMBEDDING_CACHE[key] = res
    return res
