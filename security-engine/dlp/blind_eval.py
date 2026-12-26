"""Score the fresh, synthetic DLP holdout without changing policy thresholds.

The corpus is frozen separately from the prior release and Phase 1.4 fixtures.
This evaluator reports exact-span detection and benign specificity only; it is
not a claim of external annotation or production representativeness.
"""
import argparse
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CORPUS = ROOT / "development_holdout.jsonl"
TYPE_TO_CLASS = {
    "CARD": "FINANCIAL", "IBAN": "FINANCIAL", "ACCOUNT": "FINANCIAL",
    "EMAIL": "PII", "PHONE": "PII", "NID": "PII",
    "API_KEY": "CREDENTIAL", "PASSWORD": "CREDENTIAL",
}


def load_detector(path):
    spec = importlib.util.spec_from_file_location("holdout_dlp_spans", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--module", type=Path, default=ROOT / "dlp_spans.py")
    parser.add_argument("--corpus", type=Path, default=CORPUS)
    args = parser.parse_args()
    detector = load_detector(args.module)
    rows = [json.loads(line) for line in args.corpus.read_text(encoding="utf-8").splitlines()]
    if len({row["id"] for row in rows}) != len(rows) or len({row["group"] for row in rows}) != len(rows):
        raise SystemExit("holdout IDs and groups must be unique")

    counts = {label: {"positive": 0, "exact": 0} for label in ("PII", "FINANCIAL", "CREDENTIAL")}
    safe_total = safe_clear = exact_total = exact_matches = returned_total = 0
    false_positive_ids = []
    misses = []
    for row in rows:
        findings = detector.detect_spans(row["text"])
        returned_total += len(findings)
        expected = row["expected"]
        if expected == "SAFE":
            safe_total += 1
            safe_clear += not findings
            if findings:
                false_positive_ids.append(row["id"])
            continue
        counts[expected]["positive"] += 1
        expected_span = (row["text"].index(row["span"]), row["text"].index(row["span"]) + len(row["span"]), row["type"])
        returned = [(item["start"], item["end"], item["type"]) for item in findings]
        exact_total += 1
        matched = expected_span in returned
        exact_matches += matched
        counts[expected]["exact"] += matched
        if not matched:
            misses.append(row["id"])

    print(json.dumps({
        "examples": len(rows),
        "exact_span_recall": {"numerator": exact_matches, "denominator": exact_total,
                              "value": round(exact_matches / exact_total, 4)},
        "exact_span_precision": {"numerator": exact_matches, "denominator": returned_total,
                                 "value": round(exact_matches / returned_total, 4) if returned_total else 0},
        "class_exact_recall": {label: round(item["exact"] / item["positive"], 4)
                               for label, item in counts.items()},
        "safe_specificity": {"numerator": safe_clear, "denominator": safe_total,
                             "value": round(safe_clear / safe_total, 4)},
        "false_positive_ids": false_positive_ids,
        "exact_span_miss_ids": misses,
    }, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
