"""BehavioralResMLP training and inference tests."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from behavioral_detection.data.collect import generate_synthetic_sessions
from behavioral_detection.data.split import split_by_session_group
from behavioral_detection.models.predictor import BehavioralPredictor
from behavioral_detection.training.train import fit_behavioral_model


def test_behavioral_train_and_predict(tmp_path: Path) -> None:
    rows = generate_synthetic_sessions(total_sessions=120, windows_per_session=4, anomaly_session_ratio=0.3, seed=13)
    splits, _ = split_by_session_group(rows, seed=13)
    fit_behavioral_model(
        splits["train"],
        splits["val"],
        {"model_id": "behavioral", "model_version": "test-v1", "schema_version": "1.0", "input_dim": 10, "hidden_dims": [16, 8], "l2_weight": 0.0008, "default_threshold": 0.5},
        {"seed": 13, "epochs": 25, "batch_size": 32, "learning_rate": 0.005, "positive_class_weight": 2.0, "max_val_fpr": 0.08},
        tmp_path,
    )
    predictor = BehavioralPredictor.from_artifact_dir(tmp_path)
    normal = predictor.predict({"requests_5m": 8, "failed_logins_5m": 0, "denied_requests_5m": 0, "documents_accessed_5m": 2})
    attack = predictor.predict({"requests_5m": 55, "failed_logins_5m": 28, "denied_requests_5m": 10, "documents_accessed_5m": 0})
    assert 0 <= normal["risk_score"] <= 100
    assert 0 <= attack["risk_score"] <= 100
    assert attack["risk_score"] > normal["risk_score"]
