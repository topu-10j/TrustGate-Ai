"""Read-only audit of the checked-in DLP release and synthetic splits.

Run from security-engine with the inference service's pinned dependencies:
    python -B -m dlp.audit_release <approved artifact SHA-256>
"""
import argparse
from collections import Counter
from itertools import combinations
import json
import os
from pathlib import Path
import re
import unicodedata

from . import dlp_service


ROOT = Path(__file__).resolve().parent


def load_split(name):
    path = ROOT / "data" / f"dlp_{name}.jsonl"
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def normalized(text):
    text = unicodedata.normalize("NFKC", text).casefold()
    return " ".join(re.findall(r"\w+", text))


def spans(items):
    return {(item["start"], item["end"]) for item in items}


def verify_synthetic_spans(inference_api):
    suffixes = {
        "email": ("Contact: ", "qa@example.invalid"),
        "credential": ("Synthetic token: ", "sk-TrustGateSyntheticFixture00123"),
        "financial": ("Payment test card: ", "4111111111111111"),
    }
    for name, (context, value) in suffixes.items():
        prefix = "\U0001f552 " + context
        risk, findings = inference_api._infer_dlp(prefix + value)
        if risk < 90 or spans(findings) != {(len(prefix), len(prefix) + len(value))}:
            raise AssertionError(f"Unexpected DLP risk or code-point span for {name}")
    return len(suffixes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sha256")
    args = parser.parse_args()
    os.environ.update(
        SERVICE_ROLE="dlp",
        MODEL_VERSION="dlp-release-v1",
        MODEL_ARTIFACT_PATH=str(ROOT / "models" / "dlp_model.joblib"),
        MODEL_ARTIFACT_SHA256=args.sha256,
        MODEL_API_KEY="local-audit-only-no-service-listener",
        MODEL_API_KEY_FILE="",
    )
    import inference_api

    inference_api._load_artifact()
    if not inference_api.STATE["ready"]:
        raise SystemExit("DLP artifact did not load with the supplied pin")

    splits = {name: load_split(name) for name in ("train", "val", "test")}
    unique = {name: {normalized(row["text"]) for row in rows} for name, rows in splits.items()}
    counts = Counter()
    correct = Counter()
    confusion = Counter()
    metrics = Counter()
    brier = 0.0
    classifier = dlp_service._state["model"]
    safe_index = list(classifier.classes_).index("SAFE")
    p_safe_by_row = classifier.predict_proba([row["text"] for row in splits["test"]])[:, safe_index]
    for row, p_safe in zip(splits["test"], p_safe_by_row, strict=True):
        result = dlp_service.predict(row["text"])
        # Use the raw classifier output for calibration and the API output for enforcement.
        actual = row["label"]
        predicted = result["ml_label"]
        counts[actual] += 1
        correct[actual] += actual == predicted
        confusion[f"{actual}->{predicted}"] += 1
        brier += (float(p_safe) - (actual == "SAFE")) ** 2

        risk, findings, disposition = inference_api._assess_dlp(row["text"])
        returned = spans(findings)
        expected = spans(row["spans"])
        metrics["annotated_spans"] += len(expected)
        metrics["exact_api_span_matches"] += len(expected & returned)
        metrics["extra_api_spans"] += len(returned - expected)
        metrics["whole_input_findings"] += (0, len(row["text"])) in returned
        if actual == "SAFE":
            metrics["benign_chat_reviews"] += disposition == "review" or (not findings and risk >= 50)
            metrics["benign_chat_masks"] += bool(findings)
            metrics["benign_document_reviews"] += disposition == "review" or bool(findings) or risk >= 50
    total = len(splits["test"])
    sensitive_misses = sum(confusion[f"{label}->SAFE"] for label in counts if label != "SAFE")
    print(json.dumps({
        "version": inference_api.MODEL_VERSION,
        "sha256": args.sha256,
        "splits": {name: {"rows": len(rows), "unique_normalized": len(unique[name])}
                   for name, rows in splits.items()},
        "normalized_overlap": {f"{a}/{b}": len(unique[a] & unique[b])
                               for a, b in combinations(unique, 2)},
        "classifier_test": {
            "accuracy": sum(correct.values()) / total,
            "sensitivity_non_safe": 1 - sensitive_misses / (total - counts["SAFE"]),
            "specificity_safe": correct["SAFE"] / counts["SAFE"],
            "per_class_recall": {label: correct[label] / count for label, count in sorted(counts.items())},
            "safe_probability_brier": brier / total,
        },
        "api_test": dict(metrics),
        "synthetic_span_checks_passed": verify_synthetic_spans(inference_api),
    }, indent=2))


if __name__ == "__main__":
    main()
