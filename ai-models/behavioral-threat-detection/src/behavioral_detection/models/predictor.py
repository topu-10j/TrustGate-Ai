"""Artifact loader and single-window behavioral predictor."""

from __future__ import annotations

import json
from pathlib import Path
import numpy as np

from behavioral_detection.features.extract import extract_behavioral_vector
from behavioral_detection.models.architecture import BehavioralResMLP


class BehavioralPredictor:
    def __init__(
        self,
        model: BehavioralResMLP,
        scaler_mean: np.ndarray,
        scaler_std: np.ndarray,
        threshold: float,
        model_version: str,
    ) -> None:
        self.model = model
        self.scaler_mean = scaler_mean.astype(np.float32)
        self.scaler_std = np.where(scaler_std < 1e-6, 1.0, scaler_std).astype(np.float32)
        self.threshold = float(threshold)
        self.model_version = model_version

    @classmethod
    def from_artifact_dir(cls, artifact_dir: str | Path) -> "BehavioralPredictor":
        base = Path(artifact_dir)
        weights_path = base / "behavioral_model.npz"
        meta_path = base / "model_meta.json"
        if not weights_path.is_file() or not meta_path.is_file():
            raise FileNotFoundError("Behavioral model artifact is missing")
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        npz = np.load(weights_path)
        model = BehavioralResMLP(
            input_dim=int(meta["input_dim"]),
            hidden_dims=tuple(meta["hidden_dims"]),
            l2_weight=float(meta.get("l2_weight", 0.0)),
            seed=int(meta.get("seed", 42)),
        )
        model.load_state_dict({k: npz[k] for k in ("W1", "b1", "W2", "b2", "W_skip", "W3", "b3")})
        return cls(
            model=model,
            scaler_mean=npz["scaler_mean"],
            scaler_std=npz["scaler_std"],
            threshold=float(meta["threshold"]),
            model_version=str(meta["model_version"]),
        )

    def predict(self, features: dict[str, object]) -> dict[str, object]:
        raw_vec = extract_behavioral_vector(features)
        norm_vec = ((raw_vec - self.scaler_mean) / self.scaler_std).reshape(1, -1)
        prob = float(self.model.predict_proba(norm_vec)[0])
        risk_score = max(0, min(100, int(round(prob * 100.0))))

        # Contract forbids start/end spans on behavioral findings.
        findings: list[dict[str, object]] = []
        if prob >= self.threshold:
            findings.append(
                {
                    "threat_type": "BEHAVIORAL_ANOMALY",
                    "confidence": round(max(0.0, min(1.0, prob)), 4),
                }
            )
        return {
            "raw_probability": prob,
            "risk_score": risk_score,
            "findings": findings,
        }
