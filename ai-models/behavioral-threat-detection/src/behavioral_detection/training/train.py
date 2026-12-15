"""Training pipeline for BehavioralResMLP from random initialization."""

from __future__ import annotations

import json
from pathlib import Path
import numpy as np

from behavioral_detection.evaluation.metrics import compute_binary_metrics
from behavioral_detection.features.extract import extract_behavioral_batch
from behavioral_detection.models.architecture import BehavioralResMLP
from behavioral_detection.training.tune_threshold import tune_threshold


def load_jsonl(path: Path) -> list[dict[str, object]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def fit_behavioral_model(
    train_rows: list[dict[str, object]],
    val_rows: list[dict[str, object]],
    model_cfg: dict[str, object],
    train_cfg: dict[str, object],
    artifact_dir: Path,
) -> dict[str, object]:
    seed = int(train_cfg["seed"])
    rng = np.random.default_rng(seed)

    def feat_dict(r: dict[str, object]) -> dict[str, object]:
        return {
            "requests_5m": r["requests_5m"],
            "failed_logins_5m": r["failed_logins_5m"],
            "denied_requests_5m": r["denied_requests_5m"],
            "documents_accessed_5m": r["documents_accessed_5m"],
        }

    x_train_raw = extract_behavioral_batch([feat_dict(r) for r in train_rows])
    y_train = np.array([int(r["label"]) for r in train_rows], dtype=np.int64)
    x_val_raw = extract_behavioral_batch([feat_dict(r) for r in val_rows])
    y_val = np.array([int(r["label"]) for r in val_rows], dtype=np.int64)

    mean = x_train_raw.mean(axis=0).astype(np.float32)
    std = x_train_raw.std(axis=0).astype(np.float32)
    safe_std = np.where(std < 1e-6, 1.0, std).astype(np.float32)

    x_train = (x_train_raw - mean) / safe_std
    x_val = (x_val_raw - mean) / safe_std

    model = BehavioralResMLP(
        input_dim=int(model_cfg["input_dim"]),
        hidden_dims=tuple(model_cfg["hidden_dims"]),
        l2_weight=float(model_cfg["l2_weight"]),
        seed=seed,
    )

    epochs = int(train_cfg["epochs"])
    batch_size = int(train_cfg["batch_size"])
    lr = float(train_cfg["learning_rate"])
    pos_weight = float(train_cfg["positive_class_weight"])

    best_val_f1 = -1.0
    best_state = model.state_dict()
    history: list[dict[str, float]] = []

    n_train = x_train.shape[0]
    for epoch in range(1, epochs + 1):
        perm = rng.permutation(n_train)
        losses: list[float] = []
        for start in range(0, n_train, batch_size):
            idx = perm[start : start + batch_size]
            losses.append(model.train_step(x_train[idx], y_train[idx], lr=lr, pos_weight=pos_weight))

        val_probs = model.predict_proba(x_val)
        val_m = compute_binary_metrics(y_val, val_probs, threshold=float(model_cfg["default_threshold"]))
        history.append(
            {
                "epoch": epoch,
                "train_loss": round(float(np.mean(losses)), 5),
                "val_f1": val_m["f1"],
                "val_precision": val_m["precision"],
                "val_recall": val_m["recall"],
                "val_fpr": val_m["fpr"],
            }
        )
        if val_m["f1"] >= best_val_f1:
            best_val_f1 = val_m["f1"]
            best_state = model.state_dict()

    model.load_state_dict(best_state)
    val_probs = model.predict_proba(x_val)
    tuned, sensitivity = tune_threshold(y_val, val_probs, max_val_fpr=float(train_cfg.get("max_val_fpr", 0.05)))

    artifact_dir.mkdir(parents=True, exist_ok=True)
    np.savez(
        artifact_dir / "behavioral_model.npz",
        scaler_mean=mean,
        scaler_std=safe_std,
        **model.state_dict(),
    )

    meta = {
        "model_id": model_cfg["model_id"],
        "model_version": model_cfg["model_version"],
        "schema_version": model_cfg["schema_version"],
        "input_dim": int(model_cfg["input_dim"]),
        "hidden_dims": list(model_cfg["hidden_dims"]),
        "l2_weight": float(model_cfg["l2_weight"]),
        "seed": seed,
        "threshold": float(tuned["threshold"]),
        "val_metrics_at_threshold": tuned,
        "val_threshold_sensitivity": sensitivity,
        "trained_from_random_init": True,
        "is_synthetic_training_data": True,
    }
    (artifact_dir / "model_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return {"meta": meta, "history": history}
