from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Set, Tuple

import config.strings as app_strings_module

# Compact offline English word list to assist DP segmentation of unspaced event names (e.g. CREATEPACKAGE)
_COMMON_WORDS: Set[str] = {
    "create", "pick", "send", "pay", "confirm", "place", "deliver", "delivered",
    "package", "packages", "order", "orders", "item", "items", "payment", "reminder",
    "failed", "delivery", "cancel", "cancelled", "canceled", "ship", "shipped",
    "pack", "packed", "check", "checked", "verify", "verified", "approve", "approved",
    "reject", "rejected", "close", "closed", "open", "opened", "start", "started",
    "finish", "finished", "complete", "completed", "receive", "received", "return",
    "returned", "refund", "refunded", "invoice", "invoiced", "update", "updated",
    "edit", "edited", "assign", "assigned", "process", "processed", "inspect",
    "inspected", "quality", "test", "tested", "produce", "produced", "assemble",
    "assembled", "cut", "drill", "weld", "paint", "polish", "store", "stored",
    "load", "loaded", "unload", "unloaded", "move", "moved", "transfer", "transferred",
    "register", "registered", "out", "of", "stock", "restock", "failed", "retry",
    "goods", "receipt", "issue", "change", "price", "quantity", "material", "part",
    "hinge", "batch", "lot", "machine", "station", "box", "pallet", "truck",
}


def _singularize(word: str) -> str:
    w = word.strip().lower()
    if w.endswith("ies") and len(w) > 4:
        return w[:-3] + "y"
    if w.endswith("es") and len(w) > 4 and not w.endswith(("ages", "ices", "ates")):
        return w[:-2]
    if w.endswith("s") and len(w) > 3 and not w.endswith("ss"):
        return w[:-1]
    return w


def _article_singular(noun: str) -> str:
    n = noun.strip().lower()
    if not n:
        return "un oggetto"
    if n[0] in "aeiou":
        return f"un {noun}"
    return f"un {noun}"


def normalize_activity_tokens(
    raw_name: str,
    vocab: Set[str],
) -> List[str]:
    """
    Splits an event name on spaces, '_', '-', camelCase.
    If it remains a single unspaced token (e.g. CREATEPACKAGE), attempts DP word segmentation
    against `vocab` choosing the segmentation covering the full string with the fewest tokens.
    """
    cleaned = raw_name.strip()
    if not cleaned:
        return []
    # Split on spaces, underscores, hyphens and camelCase boundaries
    spaced = re.sub(r"([a-z])([A-Z])", r"\1 \2", cleaned)
    parts = [p.lower() for p in re.split(r"[\s_\-]+", spaced) if p]
    if len(parts) > 1:
        return parts

    token = parts[0]
    if token in vocab or len(token) < 6:
        return [token]

    # Dynamic programming segmentation: dp[i] = best list of words covering token[:i]
    n = len(token)
    dp: List[Optional[List[str]]] = [None] * (n + 1)
    dp[0] = []
    for i in range(1, n + 1):
        best: Optional[List[str]] = None
        for j in range(max(0, i - 18), i):
            if dp[j] is None:
                continue
            piece = token[j:i]
            if len(piece) >= 2 and piece in vocab:
                cand = dp[j] + [piece]
                if best is None or len(cand) < len(best):
                    best = cand
        dp[i] = best

    if dp[n] and len(dp[n]) > 1:
        return dp[n]
    return [token]


def _build_vocabulary(all_activities: List[str], object_types: List[str], verb_lexicon: Dict[str, Any]) -> Set[str]:
    vocab = set(_COMMON_WORDS)
    for k in verb_lexicon.keys():
        for w in k.lower().split():
            vocab.add(w)
    for ot in object_types:
        low = ot.strip().lower()
        if low:
            vocab.add(low)
            vocab.add(_singularize(low))
    for act in all_activities:
        spaced = re.sub(r"([a-z])([A-Z])", r"\1 \2", act.strip())
        for w in re.split(r"[\s_\-]+", spaced):
            if len(w) >= 2:
                vocab.add(w.lower())
    return vocab


def _describe_event_clause(
    node: Dict[str, Any],
    vocab: Set[str],
    verb_lexicon: Dict[str, Dict[str, str]],
    incoming_edge: Optional[Dict[str, Any]] = None,
    is_first: bool = False,
) -> str:
    act = str(node.get("activity") or "").strip()
    objs = node.get("objects") or []
    tokens = normalize_activity_tokens(act, vocab)

    # Identify primary object phrase from node objects
    primary_obj = None
    if objs:
        # Prefer object matching one of the activity tokens, else first object
        tok_set = set(tokens) | {_singularize(t) for t in tokens}
        for o in objs:
            ot = str(o.get("type") or o.get("display") or "").strip()
            if ot.lower() in tok_set or _singularize(ot) in tok_set:
                primary_obj = o
                break
        if primary_obj is None:
            primary_obj = objs[0]

    def _obj_phrase(o: Dict[str, Any]) -> str:
        raw_t = str(o.get("display") or o.get("type") or "oggetto").strip()
        card = str(o.get("cardinality") or "1").strip()
        if "*" in card:
            return f"più {raw_t}"
        return _article_singular(_singularize(raw_t))

    obj_text = _obj_phrase(primary_obj) if primary_obj else "un oggetto"

    # Check multi-word lexicon match first, then first token (imperative) or last token (passive participle)
    lex_entry = None
    full_key = " ".join(tokens)
    if full_key in verb_lexicon:
        lex_entry = verb_lexicon[full_key]
    elif tokens and tokens[0] in verb_lexicon:
        lex_entry = verb_lexicon[tokens[0]]
    elif len(tokens) >= 2 and tokens[-1] in verb_lexicon:
        lex_entry = verb_lexicon[tokens[-1]]

    # Cardinality / transition phrasing
    card_prefix = ""
    if incoming_edge:
        ec = str(incoming_edge.get("cardinality") or "")
        if ec in ("*->1", "*:1"):
            card_prefix = "ciascun elemento viene gestito separatamente: "
        elif ec in ("1->*", "1:*"):
            card_prefix = "più elementi vengono raccolti insieme: "

    act_tag = f"(<em>{act}</em>)"
    if lex_entry:
        participle = lex_entry.get("participle", "")
        business = lex_entry.get("business", "")
        if business:
            clause = f"{card_prefix}{business.format(obj=obj_text)} {act_tag}"
        else:
            clause = f"{card_prefix}{obj_text} viene {participle} {act_tag}"
    elif tokens and re.search(r"(ed|en)$", tokens[-1]) and len(tokens[-1]) > 4:
        clause = f"{card_prefix}{obj_text} risulta «{tokens[-1]}» {act_tag}"
    else:
        clause = f"{card_prefix}viene eseguita l'attività «<em>{act}</em>»"

    if is_first and clause:
        clause = clause[0].upper() + clause[1:]
    return clause


def generate_behavior_narrative_html(
    dag: Dict[str, Any],
    all_activities: Optional[List[str]] = None,
    object_types: Optional[List[str]] = None,
) -> str:
    """
    Generates a concise, readable Italian business narrative (Version A: compact with
    original activity names in italicized parentheses) from the behavior DAG.
    Never hardcodes domain subjects or dataset-specific names.
    """
    nodes = [n.get("data", n) for n in (dag.get("nodes") or [])]
    edges = [e.get("data", e) for e in (dag.get("edges") or [])]
    if not nodes:
        return ""

    verb_lexicon: Dict[str, Dict[str, str]] = getattr(app_strings_module, "NARRATIVE_VERB_LEXICON", {})
    vocab = _build_vocabulary(
        all_activities or [str(n.get("activity") or "") for n in nodes],
        object_types or [],
        verb_lexicon,
    )

    node_by_id = {n["id"]: n for n in nodes if "id" in n}
    out_adj: Dict[str, List[Tuple[str, Dict[str, Any]]]] = {nid: [] for nid in node_by_id}
    in_deg: Dict[str, int] = {nid: 0 for nid in node_by_id}
    seen_pairs: Set[Tuple[str, str]] = set()
    for e in edges:
        u, v = e.get("source"), e.get("target")
        if u in node_by_id and v in node_by_id and (u, v) not in seen_pairs:
            seen_pairs.add((u, v))
            out_adj[u].append((v, e))
            in_deg[v] += 1

    roots = [nid for nid, d in in_deg.items() if d == 0] or [nodes[0]["id"]]
    visited: Set[str] = set()

    def walk_chain(start_id: str, inc_edge: Optional[Dict[str, Any]], is_first: bool) -> str:
        clauses: List[str] = []
        curr = start_id
        edge_in = inc_edge
        first_flag = is_first

        while curr and curr not in visited:
            visited.add(curr)
            clauses.append(_describe_event_clause(node_by_id[curr], vocab, verb_lexicon, edge_in, first_flag))
            first_flag = False
            kids = [(v, e) for v, e in out_adj.get(curr, []) if v not in visited]
            if len(kids) == 0:
                break
            if len(kids) == 1:
                curr, edge_in = kids[0]
            else:
                branch_texts = [walk_chain(v, e, False) for v, e in kids]
                head_txt = "; ".join(clauses)
                n_br = len(branch_texts)
                br_joined = "; oppure ".join(branch_texts) if n_br == 2 else "; ".join(branch_texts)
                return f"{head_txt}; poi {n_br} rami: {br_joined}"

        if len(clauses) <= 1:
            return clauses[0] if clauses else ""
        if len(clauses) == 2:
            return f"{clauses[0]}; poi {clauses[1]}"
        return f"{'; '.join(clauses[:-1])} e infine {clauses[-1]}"

    parts = [walk_chain(r, None, idx == 0) for idx, r in enumerate(roots) if r not in visited]
    sentence = ". ".join(p for p in parts if p).strip()
    if sentence and not sentence.endswith("."):
        sentence += "."
    return sentence
