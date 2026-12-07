from __future__ import annotations

import csv
import math
import os
import pickle
import random
import re
import sqlite3
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple


# 20 distinct readable colors avoiding red, green, and yellow (reserved for Fast/Med/Slow zones).
# Soft desaturated backgrounds with maximally distinct hues; first 8 belong to completely separate families.
OBJECT_COLOR_POOL: List[Dict[str, str]] = [
    {"bg": "#dbeafe", "border": "#2563eb", "text": "#1e3a8a"},  # 1. Blue
    {"bg": "#f3e8ff", "border": "#9333ea", "text": "#581c87"},  # 2. Purple
    {"bg": "#ffedd5", "border": "#ea580c", "text": "#7c2d12"},  # 3. Orange
    {"bg": "#fce7f3", "border": "#db2777", "text": "#831843"},  # 4. Pink
    {"bg": "#e0f2fe", "border": "#0284c7", "text": "#0c4a6e"},  # 5. Sky Cyan
    {"bg": "#efe6dd", "border": "#795548", "text": "#3e2723"},  # 6. Mocha Brown
    {"bg": "#e2e8f0", "border": "#475569", "text": "#1e293b"},  # 7. Slate
    {"bg": "#fae8ff", "border": "#c026d3", "text": "#701a75"},  # 8. Fuchsia
    {"bg": "#e0e7ff", "border": "#4f46e5", "text": "#312e81"},  # 9. Indigo
    {"bg": "#fbe9e7", "border": "#bf360c", "text": "#5d1904"},  # 10. Copper
    {"bg": "#ede9fe", "border": "#7c3aed", "text": "#4c1d95"},  # 11. Violet
    {"bg": "#cffafe", "border": "#0e7490", "text": "#083344"},  # 12. Deep Cyan
    {"bg": "#f5d0fe", "border": "#a21caf", "text": "#4a044e"},  # 13. Plum
    {"bg": "#f5ebe0", "border": "#8d6e63", "text": "#4e342e"},  # 14. Bronze
    {"bg": "#e0ecff", "border": "#1d4ed8", "text": "#172554"},  # 15. Cobalt
    {"bg": "#ffe4e6", "border": "#be185d", "text": "#831843"},  # 16. Mulberry
    {"bg": "#e8eaf6", "border": "#3949ab", "text": "#1a237e"},  # 17. Periwinkle
    {"bg": "#f5f5f4", "border": "#78716c", "text": "#292524"},  # 18. Warm Taupe
    {"bg": "#f1f5f9", "border": "#334155", "text": "#0f172a"},  # 19. Steel
    {"bg": "#eef2ff", "border": "#6366f1", "text": "#312e81"},  # 20. Lavender
]


class DummyObj:
    """Fallback class used by SafeUnpickler to deserialize custom classes from any pipeline."""
    def __init__(self, *args, **kwargs):
        pass

    def __setstate__(self, state):
        if isinstance(state, dict):
            self.__dict__.update(state)
        else:
            self._state = state


class SafeUnpickler(pickle.Unpickler):
    def find_class(self, module: str, name: str):
        try:
            return super().find_class(module, name)
        except (ModuleNotFoundError, AttributeError):
            return type(name, (DummyObj,), {"__module__": module})


def _try_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        v = float(val)
        return v if not math.isnan(v) and not math.isinf(v) else None
    except (ValueError, TypeError):
        return None


def _format_level_name(name: str) -> str:
    return str(name).replace("_", " ")


def format_cfg_label(types: List[str], level_names: Dict[str, List[str]], cfg: Tuple[int, ...]) -> str:
    parts = []
    for t, lv in zip(types, cfg):
        names = level_names.get(t, [])
        lbl = names[lv] if 0 <= lv < len(names) else f"lv{lv}"
        parts.append(f"{t}:{lbl}")
    return ", ".join(parts)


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


class DataStore:
    """
    Loads and indexes the input folder (mined_behaviors.pkl, CSVs, and OCEL SQLite).
    Provides fast querying for Phase 1, Phase 2, and Phase 3.
    """

    def __init__(self, data_dir: str) -> None:
        self.data_dir = Path(data_dir)
        self.bundle: Any = None
        self.pkl_path: Optional[Path] = None
        self.sqlite_path: Optional[Path] = None
        self.csv_summary: Dict[str, Any] = {}
        self.csv_configs: List[Dict[str, Any]] = []
        self.ocel_stats: Dict[str, Any] = {}

        self.types: List[str] = []
        self.level_names: Dict[str, List[str]] = {}
        self.level_dag: Dict[str, Dict[str, Any]] = {}
        self.object_colors: Dict[str, Dict[str, str]] = {}
        self.leading_type: str = ""
        self.n_executions: int = 0
        self.pe_ids: List[str] = []
        self.pe_Leading_obj: List[str] = []
        self.pe_meta: List[Dict[str, Any]] = []
        self.attr_value_lookup: Dict[Tuple[str, str], Set[str]] = {}
        self.obj_attr_lookup: Dict[Tuple[str, str], Dict[str, str]] = {}
        self.activity_object_types: Dict[str, Set[str]] = {}
        self.pe_objects_by_type: List[Dict[str, List[str]]] = []

        # KPI dictionary: kpi_key -> {"name", "label", "unit", "description", "values": List[float]}
        self.kpis: Dict[str, Dict[str, Any]] = {}
        self.primary_kpi: str = "TC"

        self.load_from_directory(self.data_dir)

    def load_from_directory(self, folder: Path) -> None:
        self.data_dir = Path(folder)
        if not self.data_dir.exists():
            raise FileNotFoundError(f"Data directory not found: {self.data_dir}")

        # 1. Locate files
        pkl_files = sorted(self.data_dir.glob("*.pkl"))
        sqlite_files = sorted(list(self.data_dir.glob("*.sqlite")) + list(self.data_dir.glob("*.db")))
        csv_files = sorted(self.data_dir.glob("*.csv"))

        if not pkl_files:
            raise FileNotFoundError(f"No .pkl file found in {self.data_dir}")

        self.pkl_path = pkl_files[0]
        if sqlite_files:
            self.sqlite_path = sqlite_files[0]

        # 2. Load CSVs if present
        for cf in csv_files:
            name_lower = cf.name.lower()
            if "cfg_timing" in name_lower:
                self.csv_configs = self._read_csv_dicts(cf)
            elif "configs" in name_lower and not self.csv_configs:
                self.csv_configs = self._read_csv_dicts(cf)
            else:
                self.csv_summary = self._read_summary_csv(cf)

        # 3. Load Pickle bundle
        with open(self.pkl_path, "rb") as f:
            self.bundle = SafeUnpickler(f).load()

        self.types = list(getattr(self.bundle, "types", []))
        self.level_names = dict(getattr(self.bundle, "level_names", {}))
        self.leading_type = str(getattr(self.bundle, "leading_type", "orders"))
        executions = getattr(self.bundle, "executions", [])
        self.n_executions = len(executions)

        # Assign standardized object colors deterministically from the 20-color pool
        obj_types_map = getattr(self.bundle, "obj_types_map", {})
        all_obj_types = list(self.types)
        for ot in sorted(set(obj_types_map.values())):
            if ot and ot not in all_obj_types:
                all_obj_types.append(ot)
        pool_copy = list(OBJECT_COLOR_POOL)
        self.object_colors = {
            ot: pool_copy[i % len(pool_copy)]
            for i, ot in enumerate(all_obj_types)
        }

        # 4. Extract PE IDs, leading object IDs, attribute lookups, and Cost (C)
        per_type_attrs = getattr(self.bundle, "per_type_attrs", {})
        self.attr_value_lookup = {}
        self.obj_attr_lookup = {}
        for otype, attr_list in per_type_attrs.items():
            if isinstance(attr_list, list):
                for attr_name, mapping in attr_list:
                    if isinstance(mapping, dict):
                        str_map = {str(k): str(v) for k, v in mapping.items() if v is not None}
                        self.obj_attr_lookup[(otype, attr_name)] = str_map
                        self.attr_value_lookup[(otype, attr_name)] = set(str_map.values())

        # Build fast lookup for price/cost attributes across all object types
        price_lookups: Dict[str, Dict[str, float]] = {}
        for otype, attr_list in per_type_attrs.items():
            if isinstance(attr_list, list):
                for attr_name, mapping in attr_list:
                    if attr_name in ("price", "cost", "amount", "total", "value") and isinstance(mapping, dict):
                        price_lookups[otype] = {
                            k: v for k, val in mapping.items() if (v := _try_float(val)) is not None
                        }
                        break

        self.pe_ids = []
        self.pe_meta = []
        self.pe_objects_by_type = []
        cost_values: List[float] = []
        has_real_cost = False

        for idx, ex in enumerate(executions):
            objs = getattr(ex, "objects", frozenset())
            evs = getattr(ex, "events", set())
            by_type: Dict[str, List[str]] = {}
            for o in objs:
                ot = obj_types_map.get(o, "")
                if ot:
                    by_type.setdefault(ot, []).append(str(o))
            self.pe_objects_by_type.append(by_type)
            leading_objs = sorted(by_type.get(self.leading_type, []))
            lead_id = leading_objs[0] if leading_objs else f"PE_{idx + 1}"
            pe_label = f"PE_{idx + 1}"

            # Compute cost: prefer leading object's price/cost, fallback to sum of items prices
            pe_cost = 0.0
            lead_price_map = price_lookups.get(self.leading_type, {})
            if lead_id in lead_price_map:
                pe_cost = lead_price_map[lead_id]
                has_real_cost = True
            else:
                for o in objs:
                    ot = obj_types_map.get(o, "")
                    if ot in price_lookups and o in price_lookups[ot]:
                        pe_cost += price_lookups[ot][o]
                        has_real_cost = True

            cost_values.append(round(pe_cost, 2))
            self.pe_ids.append(pe_label)
            self.pe_meta.append({
                "pe_idx": idx,
                "pe_id": pe_label,
                "leading_object": lead_id,
                "n_events": len(evs),
                "n_objects": len(objs),
                "cost": round(pe_cost, 2),
            })

        # 5. Build KPI dictionary (TC = Completion Time, C = Cost, plus any extra KPIs in bundle)
        raw_kpi_values = getattr(self.bundle, "kpi_values", {})
        raw_kpi_specs = getattr(self.bundle, "kpi_specs", [])
        spec_by_name = {
            (s.get("name") if isinstance(s, dict) else getattr(s, "name", "")): s
            for s in raw_kpi_specs
        }

        self.kpis = {}
        if "duration" in raw_kpi_values:
            dur_vals = [float(x) for x in raw_kpi_values["duration"]]
            self.kpis["TC"] = {
                "key": "TC",
                "internal_name": "duration",
                "label": "TC (Tempo di Completamento)",
                "short_label": "TC",
                "unit": "s",
                "description": "Completion Time (durata complessiva della Process Execution)",
                "values": dur_vals,
            }

        if has_real_cost:
            self.kpis["C"] = {
                "key": "C",
                "internal_name": "cost",
                "label": "C (Costo / Prezzo Ordine)",
                "short_label": "C",
                "unit": "€",
                "description": f"Costo/Valore associato alla Process Execution ({self.leading_type})",
                "values": cost_values,
            }

        for k_name, vals in raw_kpi_values.items():
            if k_name == "duration":
                continue
            sp = spec_by_name.get(k_name, {})
            unit = sp.get("unit", "") if isinstance(sp, dict) else getattr(sp, "unit", "")
            desc = sp.get("description", "") if isinstance(sp, dict) else getattr(sp, "description", "")
            key_code = "N_EV" if k_name == "n_events" else k_name.upper()
            lbl = "N° Eventi (n_events)" if k_name == "n_events" else k_name
            self.kpis[key_code] = {
                "key": key_code,
                "internal_name": k_name,
                "label": lbl,
                "short_label": key_code,
                "unit": unit,
                "description": desc,
                "values": [float(x) for x in vals],
            }

        self.primary_kpi = "TC" if "TC" in self.kpis else next(iter(self.kpis.keys()))

        # 5b. Reconstruct branching Functional-Dependency DAG (cover_up / depths) per object type
        self.level_dag = self._build_level_dags(per_type_attrs, obj_types_map)

        # 6. Inspect SQLite OCEL metadata if available
        self.activity_object_types = {}
        if self.sqlite_path and self.sqlite_path.exists():
            self.ocel_stats = self._inspect_ocel_sqlite(self.sqlite_path)
            self.activity_object_types = self._load_activity_object_types(self.sqlite_path)

    def _build_level_dags(
        self,
        per_type_attrs: Dict[str, Any],
        obj_types_map: Dict[str, str],
    ) -> Dict[str, Dict[str, Any]]:
        """
        Reconstructs the branching abstraction lattice (cover_up + topological depths)
        for each object type using functional-dependency refinement, matching OC-behaviors.
        """
        def _atom_block_keys(oid2val: Dict[str, Any], type_oids: Set[str]) -> Dict[str, Any]:
            return {
                oid: ("V", str(oid2val[oid])) if oid in oid2val else ("M", oid)
                for oid in type_oids
            }

        def _refines(keys_a: Dict[str, Any], keys_b: Dict[str, Any], type_oids: Set[str]) -> bool:
            a_to_b: Dict[Any, Any] = {}
            for oid in type_oids:
                ka = keys_a[oid]
                kb = keys_b[oid]
                prev = a_to_b.get(ka, kb)
                if prev != kb:
                    return False
                a_to_b[ka] = kb
            return True

        out: Dict[str, Dict[str, Any]] = {}
        for tau in self.types:
            names = self.level_names.get(tau, [])
            type_oids = {oid for oid, t in obj_types_map.items() if t == tau}
            raw_atoms = per_type_attrs.get(tau, []) if isinstance(per_type_attrs, dict) else []
            # Align atoms to level_names[1:-1] if available
            atom_by_name = {a: m for a, m in raw_atoms if isinstance(m, dict)} if isinstance(raw_atoms, list) else {}
            if len(names) >= 2:
                middle_names = names[1:-1]
                atoms = [(nm, atom_by_name[nm]) for nm in middle_names if nm in atom_by_name]
            else:
                atoms = []

            n = len(atoms)
            k_top = n + 1
            if n == 0 or not type_oids:
                # Fallback linear chain across whatever levels exist
                cover_up = {str(i): ([i + 1] if i + 1 < len(names) else []) for i in range(len(names))}
                depths = {str(i): i for i in range(len(names))}
                out[tau] = {"cover_up": cover_up, "depths": depths}
                continue

            block_keys = [_atom_block_keys(m, type_oids) for _, m in atoms]
            refines = [[i == j for j in range(n)] for i in range(n)]
            for i in range(n):
                for j in range(n):
                    if i != j and _refines(block_keys[i], block_keys[j], type_oids):
                        refines[i][j] = True
            strict_lt = [[refines[i][j] and (not refines[j][i]) for j in range(n)] for i in range(n)]
            atom_cover_up: Dict[int, List[int]] = {i: [] for i in range(n)}
            atom_cover_dn: Dict[int, List[int]] = {i: [] for i in range(n)}
            for i in range(n):
                for j in range(n):
                    if not strict_lt[i][j]:
                        continue
                    if not any(strict_lt[i][m] and strict_lt[m][j] for m in range(n) if m != i and m != j):
                        atom_cover_up[i].append(j)
                        atom_cover_dn[j].append(i)

            minimal = [i for i in range(n) if not atom_cover_dn[i]]
            cover_up_int: Dict[int, List[int]] = {0: sorted(i + 1 for i in minimal), k_top: []}
            for i in range(n):
                lv = i + 1
                ups = sorted(j + 1 for j in atom_cover_up[i])
                cover_up_int[lv] = ups if ups else [k_top]

            # Longest-path depth from node 0 for clean left-to-right column layout
            depths_int: Dict[int, int] = {i: 0 for i in range(k_top + 1)}
            changed = True
            while changed:
                changed = False
                for u, nbrs in cover_up_int.items():
                    for v in nbrs:
                        if depths_int[v] < depths_int[u] + 1:
                            depths_int[v] = depths_int[u] + 1
                            changed = True

            out[tau] = {
                "cover_up": {str(k): v for k, v in cover_up_int.items()},
                "depths": {str(k): v for k, v in depths_int.items()},
            }
        return out

    def _load_activity_object_types(self, sqlite_path: Path) -> Dict[str, Set[str]]:
        out: Dict[str, Set[str]] = {}
        try:
            con = sqlite3.connect(str(sqlite_path))
            rows = con.execute(
                """
                SELECT DISTINCT e.ocel_type, o.ocel_type
                FROM event e
                JOIN event_object eo ON e.ocel_id = eo.ocel_event_id
                JOIN object o ON eo.ocel_object_id = o.ocel_id
                """
            ).fetchall()
            con.close()
            for act, ot in rows:
                out.setdefault(str(act), set()).add(str(ot))
        except Exception:
            pass
        return out

    def build_cfg_resolution_context(self, cfg_tuple: Tuple[int, ...]) -> Dict[str, Any]:
        """Precomputes per-object-type level names and possible abstracted values for a cfg tuple."""
        obj_types_map = getattr(self.bundle, "obj_types_map", {})
        level_for_type: Dict[str, str] = {}
        possible_vals: Dict[str, Set[str]] = {}
        for t_idx, ot in enumerate(self.types):
            names = self.level_names.get(ot, [])
            lv = cfg_tuple[t_idx] if t_idx < len(cfg_tuple) else -1
            lv_name = names[lv] if 0 <= lv < len(names) else "type"
            level_for_type[ot] = lv_name
            if lv_name == "type":
                possible_vals[ot] = {ot}
            elif lv_name == "id":
                possible_vals[ot] = set()
            else:
                possible_vals[ot] = self.attr_value_lookup.get((ot, lv_name), set())
        return {
            "level_for_type": level_for_type,
            "possible_vals": possible_vals,
            "obj_types_map": obj_types_map,
        }

    def _get_pe_counts_for_val(self, ot: str, raw_val: str, lv_name: str, sample_pe_idx: List[int]) -> Tuple[int, float]:
        """Returns (num_matching_pes, avg_cardinality_when_present) for candidate object type `ot`."""
        if not sample_pe_idx:
            return 0, 0.0
        attr_map = self.obj_attr_lookup.get((ot, lv_name), {})
        matched_pes = 0
        total_objs = 0
        for pe_i in sample_pe_idx:
            if not (0 <= pe_i < len(self.pe_objects_by_type)):
                continue
            objs_ot = self.pe_objects_by_type[pe_i].get(ot, [])
            if lv_name == "type":
                cnt = len(objs_ot) if raw_val == ot else 0
            elif lv_name == "id":
                cnt = 1 if raw_val in objs_ot else 0
            else:
                cnt = sum(1 for oid in objs_ot if attr_map.get(oid) == raw_val)
            if cnt > 0:
                matched_pes += 1
                total_objs += cnt
        avg_card = (total_objs / matched_pes) if matched_pes > 0 else 0.0
        return matched_pes, avg_card

    def resolve_node_objects(
        self,
        activity: str,
        raw_objects: List[Dict[str, str]],
        cfg_ctx: Dict[str, Any],
        sample_pe_idx: List[int],
    ) -> List[Dict[str, str]]:
        """Resolves each node slot's raw label (e.g. 'low', 'items', 'o_1') to its true object type and display text."""
        level_for_type: Dict[str, str] = cfg_ctx["level_for_type"]
        possible_vals: Dict[str, Set[str]] = cfg_ctx["possible_vals"]
        obj_types_map: Dict[str, str] = cfg_ctx["obj_types_map"]
        act_allowed = self.activity_object_types.get(activity)

        # Build candidate object types for each slot
        slot_cands: List[List[str]] = []
        for obj in raw_objects:
            raw_val = obj["type"]
            if raw_val in self.types and level_for_type.get(raw_val) == "type":
                cands = [raw_val]
            elif raw_val in obj_types_map:
                cands = [obj_types_map[raw_val]]
            else:
                cands = [ot for ot in self.types if raw_val in possible_vals.get(ot, set())]
                if not cands and raw_val in self.types:
                    cands = [raw_val]
                if act_allowed:
                    narrowed = [ot for ot in cands if ot in act_allowed]
                    if narrowed:
                        cands = narrowed
            slot_cands.append(cands)

        # Score candidates using actual sample executions & cardinality match
        used_types: Set[str] = set()
        resolved: List[Dict[str, str]] = []
        # Process unambiguous slots first so multi-slot nodes assign distinct object types cleanly
        order = sorted(range(len(raw_objects)), key=lambda i: len(slot_cands[i]))
        chosen_by_idx: Dict[int, str] = {}

        for i in order:
            raw_val = raw_objects[i]["type"]
            card = raw_objects[i]["cardinality"]
            cands = slot_cands[i]
            if not cands:
                chosen_by_idx[i] = raw_val
                continue
            if len(cands) == 1:
                chosen_by_idx[i] = cands[0]
                used_types.add(cands[0])
                continue

            prefer_unused = [ot for ot in cands if ot not in used_types]
            pool = prefer_unused if prefer_unused else cands

            def _score(ot: str) -> Tuple[int, float, int]:
                lv_name = level_for_type.get(ot, "type")
                m_pes, avg_c = self._get_pe_counts_for_val(ot, raw_val, lv_name, sample_pe_idx)
                want_many = "*" in card
                card_fit = 1 if ((want_many and avg_c > 1.05) or (not want_many and 0 < avg_c <= 1.05)) else 0
                return (m_pes, card_fit, -self.types.index(ot) if ot in self.types else 0)

            best_ot = max(pool, key=_score)
            chosen_by_idx[i] = best_ot
            used_types.add(best_ot)

        for i, obj in enumerate(raw_objects):
            raw_val = obj["type"]
            ot = chosen_by_idx.get(i, raw_val)
            disp = f"{ot}: {raw_val}" if raw_val != ot else ot
            resolved.append({
                "type": ot,
                "raw_type": raw_val,
                "display": disp,
                "cardinality": obj["cardinality"],
            })
        return resolved

    def resolve_edge_object(
        self,
        raw_val: str,
        u_objs: List[Dict[str, str]],
        v_objs: List[Dict[str, str]],
        cfg_ctx: Dict[str, Any],
    ) -> Tuple[str, str]:
        """Resolves an edge's abstracted object label using connected nodes' resolved object types."""
        u_matches = [o["type"] for o in u_objs if o.get("raw_type") == raw_val or o.get("type") == raw_val]
        v_matches = [o["type"] for o in v_objs if o.get("raw_type") == raw_val or o.get("type") == raw_val]
        both = [ot for ot in u_matches if ot in v_matches]
        if both:
            ot = both[0]
        elif u_matches:
            ot = u_matches[0]
        elif v_matches:
            ot = v_matches[0]
        elif raw_val in cfg_ctx["obj_types_map"]:
            ot = cfg_ctx["obj_types_map"][raw_val]
        elif raw_val in self.types and cfg_ctx["level_for_type"].get(raw_val) == "type":
            ot = raw_val
        else:
            cands = [t for t in self.types if raw_val in cfg_ctx["possible_vals"].get(t, set())]
            ot = cands[0] if cands else raw_val
        disp = f"{ot}: {raw_val}" if raw_val != ot else ot
        return ot, disp

    def _read_csv_dicts(self, path: Path) -> List[Dict[str, Any]]:
        try:
            with open(path, mode="r", encoding="utf-8", errors="replace") as f:
                return list(csv.DictReader(f))
        except Exception:
            return []

    def _read_summary_csv(self, path: Path) -> Dict[str, Any]:
        out: Dict[str, Any] = {"timing": {}, "summary": {}}
        try:
            with open(path, mode="r", encoding="utf-8", errors="replace") as f:
                for row in csv.DictReader(f):
                    sec = row.get("section", "")
                    name = row.get("name", "")
                    val = _try_float(row.get("value"))
                    if sec in ("timing", "summary") and name:
                        out.setdefault(sec, {})[name] = val if val is not None else row.get("value")
        except Exception:
            pass
        return out

    def _inspect_ocel_sqlite(self, sqlite_path: Path) -> Dict[str, Any]:
        stats: Dict[str, Any] = {"file": sqlite_path.name, "object_types": [], "event_types": []}
        try:
            con = sqlite3.connect(str(sqlite_path))
            obj_types = con.execute(
                "SELECT ocel_type, COUNT(*) FROM object GROUP BY ocel_type ORDER BY COUNT(*) DESC"
            ).fetchall()
            ev_types = con.execute(
                "SELECT ocel_type, COUNT(*) FROM event GROUP BY ocel_type ORDER BY COUNT(*) DESC"
            ).fetchall()
            e2o_count = con.execute("SELECT COUNT(*) FROM event_object").fetchone()[0]
            o2o_count = con.execute("SELECT COUNT(*) FROM object_object").fetchone()[0]
            con.close()
            stats["object_types"] = [{"type": r[0], "count": r[1]} for r in obj_types]
            stats["event_types"] = [{"activity": r[0], "count": r[1]} for r in ev_types]
            stats["event_object_relations"] = e2o_count
            stats["object_object_relations"] = o2o_count
        except Exception as e:
            stats["error"] = str(e)
        return stats

    def get_kpis_for_cfg(self, cfg_idx: int = 0) -> Dict[str, Dict[str, Any]]:
        """
        Returns all available KPIs for filtering/visualization, including dynamic S (number of active behaviors per PE)
        at the selected abstraction level cfg_idx, and detects whether each KPI is binary or continuous.
        """
        out = dict(self.kpis)
        runs = getattr(self.bundle, "cfg_runs", [])
        if 0 <= cfg_idx < len(runs):
            patterns = getattr(runs[cfg_idx], "patterns", [])
            pe_s = [0.0] * self.n_executions
            for p in patterns:
                for pe_i in getattr(p, "in_exec_idx", []):
                    if 0 <= pe_i < self.n_executions:
                        pe_s[pe_i] += 1.0
            out["S"] = {
                "key": "S",
                "internal_name": "support_pe",
                "label": "S (N° Behaviors attivi nella PE)",
                "short_label": "S",
                "unit": "behaviors",
                "description": "Numero di Behaviors attivi che caratterizzano la Process Execution",
                "values": pe_s,
            }

        for k_meta in out.values():
            vals = k_meta.get("values", [])
            distinct = sorted(set(vals))
            k_meta["is_binary"] = len(distinct) == 2 and set(distinct).issubset({0.0, 1.0})
        return out

    def get_configurations(self) -> List[Dict[str, Any]]:
        configs = []
        for idx, run in enumerate(getattr(self.bundle, "cfg_runs", [])):
            cfg_tuple = tuple(run.cfg)
            n_pat = len(getattr(run, "patterns", []))
            configs.append({
                "cfg_idx": idx,
                "cfg": list(cfg_tuple),
                "cfg_tuple_str": str(cfg_tuple),
                "label": format_cfg_label(self.types, self.level_names, cfg_tuple),
                "K": int(getattr(run, "K", 0)),
                "n_executions": int(getattr(run, "n_executions", self.n_executions)),
                "n_behaviors": n_pat,
                "is_interesting": bool(getattr(run, "is_interesting", n_pat > 0)),
                "reduction": float(getattr(run, "reduction", 0.0) or 0.0),
                "compression": float(getattr(run, "compression", 0.0) or 0.0),
            })
        return configs
