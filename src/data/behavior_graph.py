from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple


def parse_node_label(raw_label: str) -> Dict[str, Any]:
    """
    Parse a behavior node label like 'pay order [items:*, orders:1]'
    into activity name and object cardinalities.
    """
    m = re.match(r"^(.*?)\s*\[(.*)\]\s*$", str(raw_label))
    if not m:
        return {"activity": str(raw_label).strip(), "objects": [], "raw": str(raw_label)}
    act = m.group(1).strip()
    objs_str = m.group(2).strip()
    objs = []
    if objs_str and objs_str != "emptyset":
        for part in objs_str.split(","):
            part = part.strip()
            if ":" in part:
                ot, card = part.split(":", 1)
                objs.append({"type": ot.strip(), "cardinality": card.strip()})
            elif part:
                objs.append({"type": part, "cardinality": "1"})
    return {"activity": act, "objects": objs, "raw": str(raw_label)}


def parse_edge_label(raw_label: str) -> Dict[str, str]:
    """
    Parse an edge label like 'items (1->1)' or 'orders (1->*)'
    """
    m = re.match(r"^(.*?)\s*\((.*?)\)\s*$", str(raw_label))
    if not m:
        return {"object_type": str(raw_label).strip(), "cardinality": "1->1", "raw": str(raw_label)}
    return {
        "object_type": m.group(1).strip(),
        "cardinality": m.group(2).strip(),
        "raw": str(raw_label),
    }


def behavior_to_petri_net_and_dag(
    nx_graph,
    behavior_id: str,
    cfg_str: str,
    store: Optional["DataStore"] = None,
    cfg_tuple: Optional[Tuple[int, ...]] = None,
    pat: Any = None,
) -> Dict[str, Any]:
    """
    Builds both:
    1. Direct Behavior DAG (nodes = activities with object cardinalities, edges = object flows)
    2. Object-Centric Petri Net (OCPN) representation (Transitions = rectangles for activities,
       Places = circles colored by object type between transitions, plus initial/final places)
    3. Structured topological & semantic description (activities sequence, loops/reworks,
       involved object types and cardinalities).
    """
    dag_nodes = []
    dag_edges = []
    ocpn_nodes = []
    ocpn_edges = []

    node_list = list(nx_graph.nodes(data=True))
    parsed_nodes: Dict[Any, Dict[str, Any]] = {}
    object_types_involved: Dict[str, Set[str]] = {}
    object_chips_map: Dict[Tuple[str, str], Dict[str, str]] = {}
    activity_counts: Dict[str, int] = {}

    cfg_ctx = store.build_cfg_resolution_context(cfg_tuple) if (store is not None and cfg_tuple is not None) else None
    sample_pe_idx = list(getattr(pat, "in_exec_idx", []))[:12] if pat is not None else []

    for n, d in node_list:
        raw_lbl = d.get("label", str(n))
        parsed = parse_node_label(raw_lbl)
        act = parsed["activity"]
        activity_counts[act] = activity_counts.get(act, 0) + 1

        if store is not None and cfg_ctx is not None:
            resolved_objs = store.resolve_node_objects(act, parsed["objects"], cfg_ctx, sample_pe_idx)
        else:
            resolved_objs = [
                {
                    "type": o["type"],
                    "raw_type": o["type"],
                    "display": o["type"],
                    "cardinality": o["cardinality"],
                }
                for o in parsed["objects"]
            ]
        parsed["objects"] = resolved_objs
        parsed_nodes[n] = parsed

        obj_Readable = []
        for obj in resolved_objs:
            ot = obj["type"]
            disp = obj["display"]
            raw_t = obj["raw_type"]
            c = obj["cardinality"]
            object_types_involved.setdefault(ot, set()).add(c)
            object_chips_map[(ot, raw_t)] = {"type": ot, "raw_type": raw_t, "display": disp}
            obj_Readable.append(f"{disp}: {'molti (*)' if '*' in c else 'singolo (1)'}")

        explicit_label = f"{act.upper()}\n({', '.join(obj_Readable)})" if obj_Readable else act.upper()

        dag_nodes.append({
            "data": {
                "id": f"n{n}",
                "label": explicit_label,
                "raw_label": raw_lbl,
                "activity": act,
                "objects": resolved_objs,
                "objects_readable": obj_Readable,
                "node_type": "activity",
            }
        })
        ocpn_nodes.append({
            "data": {
                "id": f"t{n}",
                "label": act,
                "full_label": raw_lbl,
                "objects": resolved_objs,
                "node_type": "transition",
            }
        })

    eid = 0
    place_id = 0
    edge_relations = []

    # Track incoming/outgoing per object type for source/sink places in OCPN
    in_deg_by_obj: Dict[Tuple[Any, str], int] = {}
    out_deg_by_obj: Dict[Tuple[Any, str], int] = {}

    for u, v, d in nx_graph.edges(data=True):
        labels = d.get("labels")
        if labels is None:
            lbl = d.get("label")
            sorted_lbls = [str(lbl)] if lbl is not None else [""]
        else:
            sorted_lbls = sorted(str(l) for l in labels)

        n_lbls = len(sorted_lbls)
        u_objs = parsed_nodes.get(u, {}).get("objects", [])
        v_objs = parsed_nodes.get(v, {}).get("objects", [])

        for k, lbl_text in enumerate(sorted_lbls):
            ep = parse_edge_label(lbl_text)
            raw_ot = ep["object_type"]
            card = ep["cardinality"]

            if store is not None and cfg_ctx is not None:
                ot, disp = store.resolve_edge_object(raw_ot, u_objs, v_objs, cfg_ctx)
            else:
                ot, disp = raw_ot, raw_ot

            object_types_involved.setdefault(ot, set()).add(card)
            object_chips_map[(ot, raw_ot)] = {"type": ot, "raw_type": raw_ot, "display": disp}
            readable_edge = f"{disp} [{card.replace('->', ' ➔ ')}]"

            dag_edges.append({
                "data": {
                    "id": f"e{eid}",
                    "source": f"n{u}",
                    "target": f"n{v}",
                    "label": readable_edge,
                    "raw_label": lbl_text,
                    "object_type": ot,
                    "object_display": disp,
                    "cardinality": card,
                    "variable_arc": "*" in card,
                    "parallel_idx": k,
                    "parallel_n": n_lbls,
                }
            })
            eid += 1

            # In OCPN, each flow (u -> v) for object type `ot` goes through a Place p
            pid = f"p{place_id}"
            place_id += 1
            cards = card.split("->")
            c_in = cards[0].strip() if len(cards) > 0 else "1"
            c_out = cards[1].strip() if len(cards) > 1 else "1"

            ocpn_nodes.append({
                "data": {
                    "id": pid,
                    "label": disp,
                    "object_type": ot,
                    "cardinality": card,
                    "node_type": "place",
                }
            })
            ocpn_edges.append({
                "data": {
                    "id": f"pe_in_{pid}",
                    "source": f"t{u}",
                    "target": pid,
                    "label": c_in if c_in != "1" else "",
                    "cardinality": c_in,
                    "object_type": ot,
                    "variable_arc": "*" in c_in,
                }
            })
            ocpn_edges.append({
                "data": {
                    "id": f"pe_out_{pid}",
                    "source": pid,
                    "target": f"t{v}",
                    "label": c_out if c_out != "1" else "",
                    "cardinality": c_out,
                    "object_type": ot,
                    "variable_arc": "*" in c_out,
                }
            })

            out_deg_by_obj[(u, ot)] = out_deg_by_obj.get((u, ot), 0) + 1
            in_deg_by_obj[(v, ot)] = in_deg_by_obj.get((v, ot), 0) + 1

            edge_relations.append({
                "from_activity": parsed_nodes[u]["activity"],
                "to_activity": parsed_nodes[v]["activity"],
                "object_type": ot,
                "object_display": disp,
                "cardinality": card,
            })

    # Add start/end places for transitions in OCPN to make it a complete Petri Net
    for n, parsed in parsed_nodes.items():
        for obj in parsed["objects"]:
            ot = obj["type"]
            card = obj["cardinality"]
            if in_deg_by_obj.get((n, ot), 0) == 0:
                pid = f"p_start_{n}_{ot}"
                ocpn_nodes.append({
                    "data": {
                        "id": pid,
                        "label": f"{ot} (in)",
                        "object_type": ot,
                        "node_type": "place_start",
                    }
                })
                ocpn_edges.append({
                    "data": {
                        "id": f"pe_start_{n}_{ot}",
                        "source": pid,
                        "target": f"t{n}",
                        "label": card if card != "1" else "",
                        "cardinality": card,
                        "object_type": ot,
                        "variable_arc": "*" in card,
                    }
                })
            if out_deg_by_obj.get((n, ot), 0) == 0:
                pid = f"p_end_{n}_{ot}"
                ocpn_nodes.append({
                    "data": {
                        "id": pid,
                        "label": f"{ot} (out)",
                        "object_type": ot,
                        "node_type": "place_end",
                    }
                })
                ocpn_edges.append({
                    "data": {
                        "id": f"pe_end_{n}_{ot}",
                        "source": f"t{n}",
                        "target": pid,
                        "label": card if card != "1" else "",
                        "cardinality": card,
                        "object_type": ot,
                        "variable_arc": "*" in card,
                    }
                })

    # Compute topological sequence and detect loops / repeated activities
    import networkx as nx
    has_cycle = not nx.is_directed_acyclic_graph(nx_graph)
    if not has_cycle:
        try:
            topo_order = list(nx.topological_sort(nx_graph))
        except Exception:
            topo_order = [n for n, _ in node_list]
    else:
        topo_order = [n for n, _ in node_list]

    activity_sequence = [parsed_nodes[n]["activity"] for n in topo_order if n in parsed_nodes]
    repeated_activities = [act for act, cnt in activity_counts.items() if cnt > 1]

    obj_summary = [
        {"type": ot, "cardinalities": sorted(list(cards))}
        for ot, cards in sorted(object_types_involved.items())
    ]
    object_chips = [
        object_chips_map[k]
        for k in sorted(object_chips_map.keys())
    ]

    short_name = " ➔ ".join(activity_sequence[:4])
    if len(activity_sequence) > 4:
        short_name += f" (+{len(activity_sequence) - 4})"

    return {
        "dag": {"nodes": dag_nodes, "edges": dag_edges},
        "ocpn": {"nodes": ocpn_nodes, "edges": ocpn_edges},
        "description": {
            "behavior_id": behavior_id,
            "short_name": short_name or behavior_id,
            "activity_sequence": activity_sequence,
            "has_cycle": has_cycle,
            "repeated_activities": repeated_activities,
            "objects_involved": obj_summary,
            "object_chips": object_chips,
            "edge_relations": edge_relations,
            "abstraction_level": cfg_str,
            "n_activities": len(node_list),
            "n_flows": len(dag_edges),
        },
    }


