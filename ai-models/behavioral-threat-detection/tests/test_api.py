"""Behavioral FastAPI endpoint and shared contract tests."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
sys.path.insert(0, str(ROOT / "src"))

from behavioral_detection.api.app import create_app
from behavioral_detection.data.collect import generate_synthetic_sessions
from behavioral_detection.data.split import split_by_session_group
from behavioral_detection.training.train import fit_behavioral_model

spec = importlib.util.spec_from_file_location("check_contracts", REPO_ROOT / "contracts" / "check_contracts.py")
contracts_mod = importlib.util.module_from_spec(spec)
assert spec and spec.loader
spec.loader.exec_module(contracts_mod)


def test_behavioral_api_contract_and_errors(tmp_path: Path) -> None:
    art_dir = tmp_path / "artifacts"
    rows = generate_synthetic_sessions(total_sessions=90, windows_per_session=4, anomaly_session_ratio=0.3, seed=19)
    splits, _ = split_by_session_group(rows, seed=19)
    fit_behavioral_model(
        splits["train"],
        splits["val"],
        {"model_id": "behavioral", "model_version": "api-test-v1", "schema_version": "1.0", "input_dim": 10, "hidden_dims": [16, 8], "l2_weight": 0.0008, "default_threshold": 0.5},
        {"seed": 19, "epochs": 20, "batch_size": 32, "learning_rate": 0.005, "positive_class_weight": 2.0, "max_val_fpr": 0.08},
        art_dir,
    )
    client = TestClient(create_app(artifact_dir=art_dir, contracts_dir=REPO_ROOT / "contracts"))
    assert client.get("/health").status_code == 200

    req = {
        "schema_version": "1.0",
        "request_id": "req-beh-001",
        "model_id": "behavioral",
        "stage": "behavior",
        "input": {"features": {"requests_5m": 65, "failed_logins_5m": 25, "denied_requests_5m": 12, "documents_accessed_5m": 0}},
    }
    res = client.post("/v1/predict", json=req)
    assert res.status_code == 200
    body = res.json()
    contracts_mod.validate_pair(req, body)
    assert body["findings"] and "start" not in body["findings"][0]

    # Contract rejections: text forbidden, wrong stage, negative counts
    assert client.post("/v1/predict", json={**req, "input": {"text": "not allowed"}}).status_code == 400
    assert client.post("/v1/predict", json={**req, "stage": "input"}).status_code == 400
    assert client.post("/v1/predict", json={**req, "input": {"features": {**req["input"]["features"], "failed_logins_5m": -1}}}).status_code == 400


def test_behavioral_api_503_when_missing_artifact(tmp_path: Path) -> None:
    client = TestClient(create_app(artifact_dir=tmp_path / "missing", contracts_dir=REPO_ROOT / "contracts"))
    assert client.get("/health").status_code == 503
    req = {
        "schema_version": "1.0",
        "request_id": "req-beh-002",
        "model_id": "behavioral",
        "stage": "behavior",
        "input": {"features": {"requests_5m": 10, "failed_logins_5m": 0, "denied_requests_5m": 0, "documents_accessed_5m": 2}},
    }
    res = client.post("/v1/predict", json=req)
    assert res.status_code == 503
    assert res.json()["code"] == "MODEL_UNAVAILABLE"


def test_behavioral_api_key_auth_and_checksum_fail_closed(tmp_path: Path, monkeypatch) -> None:
    art_dir = tmp_path / "artifacts"
    rows = generate_synthetic_sessions(total_sessions=60, windows_per_session=4, anomaly_session_ratio=0.3, seed=21)
    splits, _ = split_by_session_group(rows, seed=21)
    fit_behavioral_model(
        splits["train"],
        splits["val"],
        {"model_id": "behavioral", "model_version": "api-test-v1", "schema_version": "1.0", "input_dim": 10, "hidden_dims": [16, 8], "l2_weight": 0.0008, "default_threshold": 0.5},
        {"seed": 21, "epochs": 15, "batch_size": 32, "learning_rate": 0.005, "positive_class_weight": 2.0, "max_val_fpr": 0.08},
        art_dir,
    )
    monkeypatch.setenv("MODEL_API_KEY", "test-secret-key-at-least-32-characters")
    client = TestClient(create_app(artifact_dir=art_dir, contracts_dir=REPO_ROOT / "contracts"))
    assert client.get("/health/ready").status_code == 200

    req = {
        "schema_version": "1.0",
        "request_id": "req-beh-003",
        "model_id": "behavioral",
        "stage": "behavior",
        "input": {"features": {"requests_5m": 10, "failed_logins_5m": 0, "denied_requests_5m": 0, "documents_accessed_5m": 2}},
    }
    assert client.post("/v1/predict", json=req).status_code == 401
    assert client.post("/v1/predict", json=req, headers={"X-API-Key": "wrong"}).status_code == 401
    assert client.post("/v1/predict", json=req, headers={"X-API-Key": "test-secret-key-at-least-32-characters"}).status_code == 200

    monkeypatch.setenv("BEHAVIORAL_MODEL_SHA256", "0" * 64)
    bad_client = TestClient(create_app(artifact_dir=art_dir, contracts_dir=REPO_ROOT / "contracts"))
    assert bad_client.get("/health/ready").status_code == 503
    assert bad_client.post("/v1/predict", json=req, headers={"X-API-Key": "test-secret-key-at-least-32-characters"}).status_code == 503
