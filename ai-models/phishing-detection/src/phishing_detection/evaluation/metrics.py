"""Binary classification, calibration, and ROC/PR-AUC metrics."""

from __future__ import annotations

import numpy as np


def compute_binary_metrics(y_true: np.ndarray, y_prob: np.ndarray, threshold: float = 0.5) -> dict[str, object]:
    y_pred = (y_prob >= threshold).astype(np.int64)
    tp = int(np.sum((y_true == 1) & (y_pred == 1)))
    fp = int(np.sum((y_true == 0) & (y_pred == 1)))
    tn = int(np.sum((y_true == 0) & (y_pred == 0)))
    fn = int(np.sum((y_true == 1) & (y_pred == 0)))

    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    fpr = fp / (fp + tn) if (fp + tn) else 0.0
    fnr = fn / (fn + tp) if (fn + tp) else 0.0
    accuracy = (tp + tn) / max(1, len(y_true))

    return {
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "fpr": round(fpr, 4),
        "fnr": round(fnr, 4),
        "accuracy": round(accuracy, 4),
        "confusion_matrix": {"tp": tp, "fp": fp, "tn": tn, "fn": fn},
    }


def compute_roc_pr_auc(y_true: np.ndarray, y_prob: np.ndarray) -> dict[str, float]:
    order = np.argsort(-y_prob, kind="mergesort")
    y_sorted = y_true[order]
    n_pos = int(np.sum(y_true == 1))
    n_neg = int(np.sum(y_true == 0))
    if n_pos == 0 or n_neg == 0:
        return {"roc_auc": 0.0, "pr_auc": 0.0}

    tps = np.cumsum(y_sorted == 1).astype(np.float64)
    fps = np.cumsum(y_sorted == 0).astype(np.float64)
    tpr = np.concatenate(([0.0], tps / n_pos))
    fpr = np.concatenate(([0.0], fps / n_neg))
    roc_auc = float(np.trapezoid(tpr, fpr))

    precisions = tps / (tps + fps)
    recalls = tps / n_pos
    pr_auc = float(np.sum(np.diff(np.concatenate(([0.0], recalls))) * precisions))
    return {"roc_auc": round(roc_auc, 4), "pr_auc": round(pr_auc, 4)}


def compute_calibration(y_true: np.ndarray, y_prob: np.ndarray, n_bins: int = 10) -> dict[str, object]:
    brier = float(np.mean((y_prob - y_true) ** 2))
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = max(1, len(y_true))
    bin_rows: list[dict[str, float | int]] = []
    for i in range(n_bins):
        lo, hi = bins[i], bins[i + 1]
        mask = (y_prob >= lo) & (y_prob <= hi if i == n_bins - 1 else y_prob < hi)
        count = int(np.sum(mask))
        if count > 0:
            avg_conf = float(np.mean(y_prob[mask]))
            avg_acc = float(np.mean(y_true[mask]))
            ece += (count / n) * abs(avg_acc - avg_conf)
            bin_rows.append({"bin": i, "count": count, "mean_confidence": round(avg_conf, 4), "empirical_rate": round(avg_acc, 4)})
    return {"brier_score": round(brier, 4), "ece": round(ece, 4), "bins": bin_rows}
