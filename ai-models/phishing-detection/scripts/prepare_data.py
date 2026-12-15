"""Prepare synthetic phishing dataset, clean/validate, and perform domain-disjoint splits."""

from __future__ import annotations

import json
import sys
from pathlib import Path
import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from phishing_detection.data.collect import generate_synthetic_dataset
from phishing_detection.data.validate import filter_valid_records
from phishing_detection.data.clean import clean_and_deduplicate
from phishing_detection.data.split import split_domain_disjoint


def write_jsonl(path: Path, rows: list[dict[str, object]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n", encoding="utf-8")


def main() -> None:
    cfg = yaml.safe_load((ROOT / "configs" / "data.yaml").read_text(encoding="utf-8"))
    raw = generate_synthetic_dataset(
        total_samples=int(cfg["total_samples"]),
        phishing_ratio=float(cfg["phishing_ratio"]),
        seed=int(cfg["seed"]),
    )
    write_jsonl(ROOT / cfg["raw_path"], raw)

    valid, rejected = filter_valid_records(raw, max_len=int(cfg["max_text_length"]))
    cleaned, duplicates = clean_and_deduplicate(valid)
    write_jsonl(ROOT / cfg["interim_path"], cleaned)

    splits_cfg = cfg["splits"]
    splits, manifest = split_domain_disjoint(
        cleaned,
        train_ratio=float(splits_cfg["train"]),
        val_ratio=float(splits_cfg["val"]),
        test_ratio=float(splits_cfg["test"]),
        seed=int(cfg["seed"]),
    )
    processed_dir = ROOT / cfg["processed_dir"]
    for name, rows in splits.items():
        write_jsonl(processed_dir / f"{name}.jsonl", rows)

    sample_rows = splits["test"][:10]
    write_jsonl(ROOT / "data" / "samples" / "phishing_samples.jsonl", sample_rows)

    manifest["rejected_count"] = len(rejected)
    manifest["duplicates_removed"] = duplicates
    manifest_path = ROOT / cfg["manifest_path"]
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print("Prepared phishing dataset:", json.dumps(manifest["splits"]))


if __name__ == "__main__":
    main()
