"""FastAPI inference and shared contract validation tests for phishing service."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
sys.path.insert(0, str(ROOT / "src"))

from phishing_detection.api.app import create_app
from phishing_detection.data.collect import generate_synthetic_dataset
from phishing_detection.data.split import split_domain_disjoint
from phishing_detection.training.train import fit_phishing_model

spec = importlib.util.spec_from_file_location("check_contracts", REPO_ROOT / "contracts" / "check_contracts.py")
contracts_mod = importlib.util.module_from_spec(spec)
assert spec and spec.loader
spec.loader.exec_module(contracts_mod)


def _train_temp_artifact(art_dir: Path) -> None:
    rows = generate_synthetic_dataset(total_samples=240, phishing_ratio=0.5, seed=5)
    splits, _ = split_domain_disjoint(rows, seed=5)
    fit_phishing_model(
        splits["train"],
        splits["val"],
        {"model_id": "phishing", "model_version": "api-test-v1", "schema_version": "1.0", "input_dim": 86, "hidden_dims": [32, 16], "dropout_rate": 0.1, "l2_weight": 0.0005, "default_threshold": 0.5},
        {"seed": 5, "epochs": 12, "batch_size": 32, "learning_rate": 0.005, "positive_class_weight": 1.0, "max_val_fpr": 0.10},
        art_dir,
    )


def test_api_contract_predict_and_error_handling(tmp_path: Path) -> None:
    art_dir = tmp_path / "artifacts"
    _train_temp_artifact(art_dir)
    app = create_app(artifact_dir=art_dir, contracts_dir=REPO_ROOT / "contracts")
    client = TestClient(app)

    assert client.get("/health").status_code == 200

    req = {
        "schema_version": "1.0",
        "request_id": "req-phish-001",
        "model_id": "phishing",
        "stage": "input",
        "input": {"text": "URGENT verify password at http://192.0.2.40:8080/signin/otp-confirm"},
    }
    res = client.post("/v1/predict", json=req)
    assert res.status_code == 200
    body = res.json()
    contracts_mod.validate_pair(req, body)
    assert body["findings"] and body["findings"][0]["threat_type"] == "PHISHING"

    # Reject wrong stage, wrong model_id, blank input, and extra properties
    assert client.post("/v1/predict", json={**req, "stage": "behavior"}).status_code == 400
    assert client.post("/v1/predict", json={**req, "model_id": "dlp"}).status_code == 400
    assert client.post("/v1/predict", json={**req, "input": {"text": "   "}}).status_code == 400
    assert client.post("/v1/predict", json={**req, "extra": "nope"}).status_code == 400


def test_api_returns_503_when_artifact_missing(tmp_path: Path) -> None:
    app = create_app(artifact_dir=tmp_path / "missing", contracts_dir=REPO_ROOT / "contracts")
    client = TestClient(app)
    assert client.get("/health").status_code == 503
    req = {
        "schema_version": "1.0",
        "request_id": "req-phish-002",
        "model_id": "phishing",
        "stage": "input",
        "input": {"text": "https://nexustech-1.com/docs/getting-started"},
    }
    r = client.post("/v1/predict", json=req)
    assert r.status_code == 503
    assert r.json()["code"] == "MODEL_UNAVAILABLE"


def test_api_key_auth_and_artifact_checksum_fail_closed(tmp_path: Path, monkeypatch) -> None:
    art_dir = tmp_path / "artifacts"
    _train_temp_artifact(art_dir)
    monkeypatch.setenv("MODEL_API_KEY", "test-secret-key-at-least-32-characters")
    app = create_app(artifact_dir=art_dir, contracts_dir=REPO_ROOT / "contracts")
    client = TestClient(app)

    assert client.get("/health/ready").status_code == 200
    req = {
        "schema_version": "1.0",
        "request_id": "req-phish-003",
        "model_id": "phishing",
        "stage": "input",
        "input": {"text": "https://nexustech-1.com/docs/getting-started"},
    }
    assert client.post("/v1/predict", json=req).status_code == 401
    assert client.post("/v1/predict", json=req, headers={"X-API-Key": "wrong"}).status_code == 401
    assert client.post("/v1/predict", json=req, headers={"X-API-Key": "test-secret-key-at-least-32-characters"}).status_code == 200

    monkeypatch.setenv("PHISHING_MODEL_SHA256", "0" * 64)
    bad_app = create_app(artifact_dir=art_dir, contracts_dir=REPO_ROOT / "contracts")
    bad_client = TestClient(bad_app)
    assert bad_client.get("/health/ready").status_code == 503
    assert bad_client.post("/v1/predict", json=req, headers={"X-API-Key": "test-secret-key-at-least-32-characters"}).status_code == 503
