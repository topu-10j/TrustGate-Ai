"""Shared behavioral feature engineering used identically in training and inference."""

from __future__ import annotations

import math
import numpy as np

from behavioral_detection.features.activity_parser import parse_activity_features
from behavioral_detection.features.schema import INPUT_DIM


def extract_behavioral_vector(features: dict[str, object]) -> np.ndarray:
    parsed = parse_activity_features(features)
    req = parsed["requests_5m"]
    failed = parsed["failed_logins_5m"]
    denied = parsed["denied_requests_5m"]
    docs = parsed["documents_accessed_5m"]

    vec = np.array(
        [
            math.log1p(req),
            math.log1p(failed),
            math.log1p(denied),
            math.log1p(docs),
            failed / max(1.0, float(req + failed)),
            denied / max(1.0, float(req)),
            docs / max(1.0, float(req)),
            (failed + 2.0 * denied + 1.5 * docs) / max(1.0, float(req + 5)),
            1.0 if (failed >= 4 and docs == 0) else 0.0,
            1.0 if (docs >= 15 and denied == 0) else 0.0,
        ],
        dtype=np.float32,
    )
    assert vec.shape == (INPUT_DIM,)
    return vec


def extract_behavioral_batch(records: list[dict[str, object]]) -> np.ndarray:
    if not records:
        return np.zeros((0, INPUT_DIM), dtype=np.float32)
    return np.vstack([extract_behavioral_vector(r) for r in records])
