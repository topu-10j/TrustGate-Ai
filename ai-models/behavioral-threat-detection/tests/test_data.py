"""Behavioral data validation, deduplication, and session-grouped split tests."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from behavioral_detection.data.clean import clean_and_deduplicate
from behavioral_detection.data.collect import generate_synthetic_sessions
from behavioral_detection.data.split import split_by_session_group
from behavioral_detection.data.validate import filter_valid_records


def test_session_grouped_split_and_validation() -> None:
    raw = generate_synthetic_sessions(total_sessions=100, windows_per_session=4, anomaly_session_ratio=0.3, seed=9)
    valid, rejected = filter_valid_records(
        raw + [{"session_group_id": "bad", "requests_5m": -1, "failed_logins_5m": 0, "denied_requests_5m": 0, "documents_accessed_5m": 0, "label": 0}]
    )
    assert len(rejected) == 1
    cleaned, _ = clean_and_deduplicate(valid)
    splits, manifest = split_by_session_group(cleaned, seed=9)
    assert manifest["leakage_check"]["passed"] is True
    assert manifest["leakage_check"]["train_test_session_overlap"] == 0
    assert len(splits["train"]) > len(splits["test"]) > 0
