"""Train BehavioralResMLP from random initialization."""

from __future__ import annotations

import json
import sys
from pathlib import Path
import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from behavioral_detection.training.train import fit_behavioral_model, load_jsonl


def main() -> None:
    data_cfg = yaml.safe_load((ROOT / "configs" / "data.yaml").read_text(encoding="utf-8"))
    model_cfg = yaml.safe_load((ROOT / "configs" / "model.yaml").read_text(encoding="utf-8"))
    train_cfg = yaml.safe_load((ROOT / "configs" / "training.yaml").read_text(encoding="utf-8"))

    processed = ROOT / data_cfg["processed_dir"]
    result = fit_behavioral_model(
        train_rows=load_jsonl(processed / "train.jsonl"),
        val_rows=load_jsonl(processed / "val.jsonl"),
        model_cfg=model_cfg,
        train_cfg=train_cfg,
        artifact_dir=ROOT / model_cfg["artifact_dir"],
    )
    h_path = ROOT / train_cfg["history_report_path"]
    h_path.parent.mkdir(parents=True, exist_ok=True)
    h_path.write_text(json.dumps(result["history"], indent=2), encoding="utf-8")
    print("Training complete. Tuned threshold:", result["meta"]["threshold"])
    print("Validation metrics:", json.dumps(result["meta"]["val_metrics_at_threshold"]))


if __name__ == "__main__":
    main()
