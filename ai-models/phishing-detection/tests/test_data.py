"""Dataset, cleaning, validation, and leakage-free split tests."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from phishing_detection.data.clean import clean_and_deduplicate
from phishing_detection.data.collect import generate_synthetic_dataset
from phishing_detection.data.split import split_domain_disjoint
from phishing_detection.data.validate import filter_valid_records


def test_dataset_generation_and_domain_disjoint_split() -> None:
    raw = generate_synthetic_dataset(total_samples=400, phishing_ratio=0.45, seed=7)
    assert len(raw) == 400
    assert all(r["is_synthetic"] is True for r in raw)

    valid, rejected = filter_valid_records(raw + [{"text": "", "label": 0, "domain_group": "x"}])
    assert len(rejected) == 1
    cleaned, _ = clean_and_deduplicate(valid)
    splits, manifest = split_domain_disjoint(cleaned, seed=7)

    assert manifest["leakage_check"]["passed"] is True
    assert manifest["leakage_check"]["train_test_domain_overlap"] == 0
    assert len(splits["train"]) > len(splits["val"]) > 0
    assert len(splits["test"]) > 0
