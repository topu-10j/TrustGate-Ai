"""Prepare synthetic session-grouped behavioral telemetry dataset."""

from __future__ import annotations

import json
import sys
from pathlib import Path
import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from behavioral_detection.data.clean import clean_and_deduplicate
from behavioral_detection.data.collect import generate_synthetic_sessions
from behavioral_detection.data.label import audit_labels
from behavioral_detection.data.split import split_by_session_group
from behavioral_detection.data.validate import filter_valid_records


def write_jsonl(path: Path, rows: list[dict[str, object]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")


def main() -> None:
    cfg = yaml.safe_load((ROOT / "configs" / "data.yaml").read_text(encoding="utf-8"))
    raw = generate_synthetic_sessions(
        total_sessions=int(cfg["total_sessions"]),
        windows_per_session=int(cfg["windows_per_session"]),
        anomaly_session_ratio=float(cfg["anomaly_session_ratio"]),
        seed=int(cfg["seed"]),
    )
    write_jsonl(ROOT / cfg["raw_path"], raw)

    valid, rejected = filter_valid_records(raw)
    cleaned, duplicates = clean_and_deduplicate(valid)
    write_jsonl(ROOT / cfg["interim_path"], cleaned)

    splits_cfg = cfg["splits"]
    splits, manifest = split_by_session_group(
        cleaned,
        train_ratio=float(splits_cfg["train"]),
        val_ratio=float(splits_cfg["val"]),
        test_ratio=float(splits_cfg["test"]),
        seed=int(cfg["seed"]),
    )
    processed_dir = ROOT / cfg["processed_dir"]
    for name, rows in splits.items():
        write_jsonl(processed_dir / f"{name}.jsonl", rows)

    write_jsonl(ROOT / "data" / "samples" / "behavioral_samples.jsonl", splits["test"][:10])
    manifest["label_audit"] = audit_labels(cleaned)
    manifest["rejected_count"] = len(rejected)
    manifest["duplicates_removed"] = duplicates
    m_path = ROOT / cfg["manifest_path"]
    m_path.parent.mkdir(parents=True, exist_ok=True)
    m_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print("Prepared behavioral dataset:", json.dumps(manifest["splits"]))


if __name__ == "__main__":
    main()
