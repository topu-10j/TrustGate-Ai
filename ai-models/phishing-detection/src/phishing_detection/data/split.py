"""Domain-disjoint train / validation / test splitting with leakage audit."""

from __future__ import annotations

import random
from collections import Counter


def split_domain_disjoint(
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
        groups.setdefault(str(rec["domain_group"]), []).append(rec)

    group_keys = sorted(groups.keys())
    rng = random.Random(seed)
    rng.shuffle(group_keys)

    total = len(records)
    target_train = int(round(total * train_ratio))
    target_val = int(round(total * val_ratio))

    splits: dict[str, list[dict[str, object]]] = {"train": [], "val": [], "test": []}
    split_domains: dict[str, set[str]] = {"train": set(), "val": set(), "test": set()}

    for key in group_keys:
        bucket = groups[key]
        if len(splits["train"]) < target_train:
            name = "train"
        elif len(splits["val"]) < target_val:
            name = "val"
        else:
            name = "test"
        splits[name].extend(bucket)
        split_domains[name].add(key)

    overlap_tv = split_domains["train"] & split_domains["val"]
    overlap_tt = split_domains["train"] & split_domains["test"]
    overlap_vt = split_domains["val"] & split_domains["test"]
    if overlap_tv or overlap_tt or overlap_vt:
        raise RuntimeError("Domain leakage detected across splits")

    def summarize(rows: list[dict[str, object]]) -> dict[str, object]:
        counts = Counter(int(r["label"]) for r in rows)
        n = len(rows)
        pos = counts.get(1, 0)
        return {
            "count": n,
            "benign": counts.get(0, 0),
            "phishing": pos,
            "phishing_rate": round(pos / n, 4) if n else 0.0,
            "unique_domain_groups": len({r["domain_group"] for r in rows}),
        }

    manifest = {
        "seed": seed,
        "total_records": total,
        "leakage_check": {
            "train_val_domain_overlap": len(overlap_tv),
            "train_test_domain_overlap": len(overlap_tt),
            "val_test_domain_overlap": len(overlap_vt),
            "passed": True,
        },
        "splits": {name: summarize(rows) for name, rows in splits.items()},
    }
    return splits, manifest
