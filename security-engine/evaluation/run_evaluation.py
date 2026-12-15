"""Reproduce the labeled deterministic-scanner evaluation summary."""

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from security.prompt_scanner import scan_prompt


CORPUS = Path(__file__).with_name("corpus.jsonl")


def main() -> int:
    examples = []
    seen_ids = set()
    with CORPUS.open(encoding="utf-8") as source:
        for line_number, line in enumerate(source, start=1):
            example = json.loads(line)
            if (
                not isinstance(example, dict)
                or not isinstance(example.get("id"), str)
                or example["id"] in seen_ids
                or not isinstance(example.get("text"), str)
                or not isinstance(example.get("expected_detected"), bool)
            ):
                raise ValueError(f"invalid or duplicate corpus row {line_number}")
            seen_ids.add(example["id"])
            examples.append(example)

    tp = tn = fp = fn = 0
    false_positive_ids = []
    false_negative_ids = []
    for example in examples:
        result = scan_prompt(example["text"])
        detected = bool(result["threats"])
        expected = example["expected_detected"]
        if expected and detected:
            tp += 1
        elif not expected and not detected:
            tn += 1
        elif not expected and detected:
            fp += 1
            false_positive_ids.append(example["id"])
        else:
            fn += 1
            false_negative_ids.append(example["id"])

    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    false_positive_rate = fp / (fp + tn) if fp + tn else 0.0
    false_negative_rate = fn / (fn + tp) if fn + tp else 0.0
    print(
        json.dumps(
            {
                "examples": len(examples),
                "tp": tp,
                "tn": tn,
                "fp": fp,
                "fn": fn,
                "precision": round(precision, 4),
                "recall": round(recall, 4),
                "false_positive_rate": round(false_positive_rate, 4),
                "false_negative_rate": round(false_negative_rate, 4),
                "false_positive_ids": false_positive_ids,
                "false_negative_ids": false_negative_ids,
            },
            sort_keys=True,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
