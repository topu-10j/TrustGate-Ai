"""Activity feature validation and normalization from shared contract inputs."""

from __future__ import annotations

from behavioral_detection.features.schema import RAW_FEATURE_NAMES


def parse_activity_features(features: dict[str, object]) -> dict[str, int]:
    if not isinstance(features, dict):
        raise ValueError("input.features must be an object")
    extra = set(features.keys()) - set(RAW_FEATURE_NAMES)
    if extra:
        raise ValueError(f"Unexpected behavioral fields: {sorted(extra)}")
    parsed: dict[str, int] = {}
    for name in RAW_FEATURE_NAMES:
        val = features.get(name)
        if isinstance(val, bool) or not isinstance(val, int) or val < 0:
            raise ValueError(f"{name} must be a non-negative integer")
        parsed[name] = val
    return parsed
