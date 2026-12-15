"""Behavioral feature validation and consistency tests."""

from __future__ import annotations

import pytest
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from behavioral_detection.features.extract import extract_behavioral_vector
from behavioral_detection.features.schema import INPUT_DIM


def test_feature_vector_consistency_and_bounds() -> None:
    payload = {"requests_5m": 40, "failed_logins_5m": 12, "denied_requests_5m": 3, "documents_accessed_5m": 0}
    v1 = extract_behavioral_vector(payload)
    v2 = extract_behavioral_vector(payload)
    assert v1.shape == (INPUT_DIM,)
    assert (v1 == v2).all()

    with pytest.raises(ValueError):
        extract_behavioral_vector({**payload, "requests_5m": -5})
    with pytest.raises(ValueError):
        extract_behavioral_vector({**payload, "extra": 1})
