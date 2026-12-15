"""Held-out test evaluation, threshold sensitivity, and latency benchmark."""

from __future__ import annotations

import platform
import time
import numpy as np

from behavioral_detection.evaluation.metrics import compute_binary_metrics, compute_calibration, compute_roc_pr_auc
from behavioral_detection.models.predictor import BehavioralPredictor


def evaluate_predictor(predictor: BehavioralPredictor, test_rows: list[dict[str, object]], warmup: int = 20) -> dict[str, object]:
    def feat_dict(r: dict[str, object]) -> dict[str, object]:
        return {
            "requests_5m": r["requests_5m"],
            "failed_logins_5m": r["failed_logins_5m"],
            "denied_requests_5m": r["denied_requests_5m"],
            "documents_accessed_5m": r["documents_accessed_5m"],
        }

    samples = [feat_dict(r) for r in test_rows]
    y_true = np.array([int(r["label"]) for r in test_rows], dtype=np.int64)

    for s in samples[: min(warmup, len(samples))]:
        predictor.predict(s)

    probs: list[float] = []
    latencies: list[float] = []
    fps: list[dict[str, object]] = []
    fns: list[dict[str, object]] = []

    for row, feat in zip(test_rows, samples):
        t0 = time.perf_counter()
        out = predictor.predict(feat)
        latencies.append((time.perf_counter() - t0) * 1000.0)
        p = float(out["raw_probability"])
        probs.append(p)
        pred = 1 if p >= predictor.threshold else 0
        lbl = int(row["label"])
        if pred == 1 and lbl == 0 and len(fps) < 5:
            fps.append({"scenario": row.get("scenario"), "features": feat, "prob": round(p, 4)})
        elif pred == 0 and lbl == 1 and len(fns) < 5:
            fns.append({"scenario": row.get("scenario"), "features": feat, "prob": round(p, 4)})

    y_prob = np.array(probs, dtype=np.float64)
    metrics = compute_binary_metrics(y_true, y_prob, threshold=predictor.threshold)
    aucs = compute_roc_pr_auc(y_true, y_prob)
    cal = compute_calibration(y_true, y_prob)
    lat = np.array(latencies, dtype=np.float64)

    return {
        "model_version": predictor.model_version,
        "threshold": predictor.threshold,
        "test_samples": len(test_rows),
        "metrics": {**metrics, **aucs},
        "calibration": cal,
        "latency_ms": {
            "mean": round(float(np.mean(lat)), 4),
            "p50": round(float(np.percentile(lat, 50)), 4),
            "p95": round(float(np.percentile(lat, 95)), 4),
            "hardware": f"{platform.machine()} / {platform.processor() or 'CPU'} / {platform.system()}",
            "measurement": "Single-sample synchronous Python perf_counter() including feature engineering + ResMLP forward pass",
        },
        "error_analysis": {"sample_false_positives": fps, "sample_false_negatives": fns},
    }
