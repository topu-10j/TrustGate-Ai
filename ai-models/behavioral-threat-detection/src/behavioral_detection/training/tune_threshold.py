"""Validation-split threshold tuning and sensitivity report."""

from __future__ import annotations

import numpy as np
from behavioral_detection.evaluation.metrics import compute_binary_metrics


def _is_better(cand: dict[str, object], best: dict[str, object] | None) -> bool:
    if best is None:
        return True
    if cand["f1"] != best["f1"]:
        return float(cand["f1"]) > float(best["f1"])
    return abs(float(cand["threshold"]) - 0.5) < abs(float(best["threshold"]) - 0.5)


def tune_threshold(
    y_true: np.ndarray,
    y_prob: np.ndarray,
    max_val_fpr: float = 0.05,
) -> tuple[dict[str, object], list[dict[str, object]]]:
    sensitivity: list[dict[str, object]] = []
    best_constrained = None
    best_overall = None

    for step in range(20, 86, 5):
        thr = step / 100.0
        m = compute_binary_metrics(y_true, y_prob, threshold=thr)
        sensitivity.append({"threshold": thr, "precision": m["precision"], "recall": m["recall"], "f1": m["f1"], "fpr": m["fpr"], "fnr": m["fnr"]})

    for step in range(20, 86):
        thr = step / 100.0
        m = compute_binary_metrics(y_true, y_prob, threshold=thr)
        cand = {"threshold": thr, **m}
        if _is_better(cand, best_overall):
            best_overall = cand
        if m["fpr"] <= max_val_fpr and _is_better(cand, best_constrained):
            best_constrained = cand

    chosen = best_constrained or best_overall
    assert chosen is not None
    return chosen, sensitivity
