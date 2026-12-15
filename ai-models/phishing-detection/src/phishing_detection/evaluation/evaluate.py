"""Held-out test evaluation and latency benchmarking."""

from __future__ import annotations

import platform
import time
import numpy as np

from phishing_detection.evaluation.metrics import compute_binary_metrics, compute_calibration, compute_roc_pr_auc
from phishing_detection.models.predictor import PhishingPredictor


def evaluate_predictor(predictor: PhishingPredictor, test_rows: list[dict[str, object]], warmup: int = 20) -> dict[str, object]:
    texts = [str(r["text"]) for r in test_rows]
    y_true = np.array([int(r["label"]) for r in test_rows], dtype=np.int64)

    for text in texts[: min(warmup, len(texts))]:
        predictor.predict(text)

    probs: list[float] = []
    latencies_ms: list[float] = []
    false_positives: list[dict[str, object]] = []
    false_negatives: list[dict[str, object]] = []

    for row in test_rows:
        text = str(row["text"])
        label = int(row["label"])
        t0 = time.perf_counter()
        out = predictor.predict(text)
        dt_ms = (time.perf_counter() - t0) * 1000.0
        latencies_ms.append(dt_ms)
        prob = float(out["probability"])
        probs.append(prob)
        pred = 1 if prob >= predictor.threshold else 0
        if pred == 1 and label == 0 and len(false_positives) < 5:
            false_positives.append({"id": row.get("id"), "scenario": row.get("scenario"), "prob": round(prob, 4)})
        elif pred == 0 and label == 1 and len(false_negatives) < 5:
            false_negatives.append({"id": row.get("id"), "scenario": row.get("scenario"), "prob": round(prob, 4)})

    y_prob = np.array(probs, dtype=np.float64)
    metrics = compute_binary_metrics(y_true, y_prob, threshold=predictor.threshold)
    aucs = compute_roc_pr_auc(y_true, y_prob)
    calibration = compute_calibration(y_true, y_prob)

    lat_arr = np.array(latencies_ms, dtype=np.float64)
    return {
        "model_version": predictor.model_version,
        "threshold": predictor.threshold,
        "test_samples": len(test_rows),
        "metrics": {**metrics, **aucs},
        "calibration": calibration,
        "latency_ms": {
            "mean": round(float(np.mean(lat_arr)), 4),
            "p50": round(float(np.percentile(lat_arr, 50)), 4),
            "p95": round(float(np.percentile(lat_arr, 95)), 4),
            "hardware": f"{platform.machine()} / {platform.processor() or 'CPU'} / {platform.system()}",
            "measurement": "Single-sample synchronous Python perf_counter() including feature extraction + MLP forward pass",
        },
        "error_analysis": {
            "sample_false_positives": false_positives,
            "sample_false_negatives": false_negatives,
        },
    }
