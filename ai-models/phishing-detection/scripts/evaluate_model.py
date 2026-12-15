"""Evaluate trained PhishingMLP on held-out test set and measure latency."""

from __future__ import annotations

import json
import sys
from pathlib import Path
import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from phishing_detection.evaluation.evaluate import evaluate_predictor
from phishing_detection.models.predictor import PhishingPredictor
from phishing_detection.training.train import load_jsonl


def main() -> None:
    data_cfg = yaml.safe_load((ROOT / "configs" / "data.yaml").read_text(encoding="utf-8"))
    model_cfg = yaml.safe_load((ROOT / "configs" / "model.yaml").read_text(encoding="utf-8"))
    train_cfg = yaml.safe_load((ROOT / "configs" / "training.yaml").read_text(encoding="utf-8"))

    test_rows = load_jsonl(ROOT / data_cfg["processed_dir"] / "test.jsonl")
    predictor = PhishingPredictor.from_artifact_dir(ROOT / model_cfg["artifact_dir"])
    report = evaluate_predictor(predictor, test_rows)

    out_path = ROOT / train_cfg["metrics_report_path"]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
