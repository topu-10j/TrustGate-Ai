"""Custom PhishingMLP training and predictor artifact tests."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from phishing_detection.data.collect import generate_synthetic_dataset
from phishing_detection.data.split import split_domain_disjoint
from phishing_detection.models.predictor import PhishingPredictor
from phishing_detection.training.train import fit_phishing_model


def test_train_and_predict_from_random_init(tmp_path: Path) -> None:
    rows = generate_synthetic_dataset(total_samples=320, phishing_ratio=0.5, seed=11)
    splits, _ = split_domain_disjoint(rows, seed=11)

    model_cfg = {
        "model_id": "phishing",
        "model_version": "test-v1",
        "schema_version": "1.0",
        "input_dim": 86,
        "hidden_dims": [32, 16],
        "dropout_rate": 0.1,
        "l2_weight": 0.0005,
        "default_threshold": 0.5,
    }
    train_cfg = {
        "seed": 11,
        "epochs": 15,
        "batch_size": 32,
        "learning_rate": 0.005,
        "positive_class_weight": 1.0,
        "max_val_fpr": 0.10,
    }

    fit_phishing_model(splits["train"], splits["val"], model_cfg, train_cfg, tmp_path)
    predictor = PhishingPredictor.from_artifact_dir(tmp_path)

    phish_out = predictor.predict("URGENT account locked verify password at http://192.0.2.55:8080/signin/otp")
    benign_out = predictor.predict("Office hours guide: https://nexustech-1.com/handbook/office-hours")

    assert 0 <= phish_out["risk_score"] <= 100
    assert 0 <= benign_out["risk_score"] <= 100
    assert phish_out["risk_score"] > benign_out["risk_score"]
