"""Offline URL parser and feature consistency tests."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from phishing_detection.features.extract import extract_features_with_urls
from phishing_detection.features.schema import TOTAL_FEATURE_DIM


def test_offline_url_extraction_and_offsets() -> None:
    text = "Alert: verify immediately at http://192.0.2.15:8080/login?id=1 now"
    vec1, urls1 = extract_features_with_urls(text)
    vec2, urls2 = extract_features_with_urls(text)

    assert vec1.shape == (TOTAL_FEATURE_DIM,)
    assert (vec1 == vec2).all()
    assert len(urls1) == 1
    u = urls1[0]
    assert text[u.start : u.end] == u.raw
    assert u.is_ip_literal is True
    assert u.port == 8080
    assert u.scheme == "http"
    assert len(urls2) == 1
