from __future__ import annotations

from typing import Any, Dict, List, Tuple


def build_strategic_bubbles(
    behaviors: List[Dict[str, Any]],
    mean_tc: float,
    mean_support: float,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Assigns each behavior to one of the 4 strategic quadrants (TC vs Support S)
    and returns (enriched_behaviors, bubbles) for the Strategic Map (Tab 3).
    """
    bubbles: List[Dict[str, Any]] = []
    for b in behaviors:
        slow = b["TC"] >= mean_tc
        high_s = b["S"] >= mean_support
        if slow and high_s:
            quadrant = "critical_bottleneck"
        elif (not slow) and high_s:
            quadrant = "fast_pillar"
        elif slow and (not high_s):
            quadrant = "rare_anomaly"
        else:
            quadrant = "fast_niche"

        b["quadrant"] = quadrant
        bubbles.append({
            "behavior_idx": b["behavior_idx"],
            "id": b["id"],
            "short_flow": b["short_flow"],
            "x": b["TC"],
            "y": b["S"],
            "r": 9,
            "support_pct": b["support_pct"],
            "improvement": b["improvement"],
            "zone": b["zone"],
            "quadrant": quadrant,
        })
    return behaviors, bubbles
