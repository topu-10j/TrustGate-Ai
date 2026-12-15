"""Validation-only threshold tuning for phishing classification."""

from __future__ import annotations

import numpy as np
from phishing_detection.evaluation.metrics import compute_binary_metrics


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
) -> dict[str, object]:
    best_constrained = None
    best_overall = None

    for step in range(20, 86):
        thr = step / 100.0
        m = compute_binary_metrics(y_true, y_prob, threshold=thr)
        candidate = {"threshold": thr, **m}
        if _is_better(candidate, best_overall):
            best_overall = candidate
        if m["fpr"] <= max_val_fpr and _is_better(candidate, best_constrained):
            best_constrained = candidate

    chosen = best_constrained or best_overall
    assert chosen is not None
    return chosen
