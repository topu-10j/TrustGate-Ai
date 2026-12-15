"""Session-grouped train / validation / test split with leakage audit."""

from __future__ import annotations

import random
from collections import Counter


def split_by_session_group(
    records: list[dict[str, object]],
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
    seed: int = 42,
) -> tuple[dict[str, list[dict[str, object]]], dict[str, object]]:
    if abs((train_ratio + val_ratio + test_ratio) - 1.0) > 1e-6:
        raise ValueError("Split ratios must sum to 1.0")

    groups: dict[str, list[dict[str, object]]] = {}
    for rec in records:
        groups.setdefault(str(rec["session_group_id"]), []).append(rec)

    keys = sorted(groups.keys())
    rng = random.Random(seed)
    rng.shuffle(keys)

    total = len(records)
    target_train = int(round(total * train_ratio))
    target_val = int(round(total * val_ratio))

    splits: dict[str, list[dict[str, object]]] = {"train": [], "val": [], "test": []}
    split_groups: dict[str, set[str]] = {"train": set(), "val": set(), "test": set()}

    for key in keys:
        rows = groups[key]
        if len(splits["train"]) < target_train:
            name = "train"
        elif len(splits["val"]) < target_val:
            name = "val"
        else:
            name = "test"
        splits[name].extend(rows)
        split_groups[name].add(key)

    overlap_tv = split_groups["train"] & split_groups["val"]
    overlap_tt = split_groups["train"] & split_groups["test"]
    overlap_vt = split_groups["val"] & split_groups["test"]
    if overlap_tv or overlap_tt or overlap_vt:
        raise RuntimeError("Session group leakage detected across splits")

    def summarize(rows: list[dict[str, object]]) -> dict[str, object]:
        c = Counter(int(r["label"]) for r in rows)
        n = len(rows)
        anom = c.get(1, 0)
        return {
            "count": n,
            "normal": c.get(0, 0),
            "anomalous": anom,
            "anomaly_rate": round(anom / n, 4) if n else 0.0,
            "unique_session_groups": len({r["session_group_id"] for r in rows}),
        }

    manifest = {
        "seed": seed,
        "total_records": total,
        "leakage_check": {
            "train_val_session_overlap": len(overlap_tv),
            "train_test_session_overlap": len(overlap_tt),
            "val_test_session_overlap": len(overlap_vt),
            "passed": True,
        },
        "splits": {k: summarize(v) for k, v in splits.items()},
    }
    return splits, manifest
