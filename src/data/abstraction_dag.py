from __future__ import annotations

from typing import Any, Dict, List, Set


def build_level_dags(
    types: List[str],
    level_names: Dict[str, List[str]],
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
    for tau in types:
        names = level_names.get(tau, [])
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
