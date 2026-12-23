"""Offline synthetic comparison. Run with the pinned inference dependencies.

From security-engine: python -B -m dlp.experiment <baseline SHA-256>
"""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix, log_loss
from sklearn.pipeline import make_pipeline

from . import dlp_service
from .audit_release import normalized


ROOT = Path(__file__).parent
FIXTURE = ROOT / "data" / "enterprise_synthetic_v1.psv"
FIXTURE_SHA256 = "c8ce4f3bebc698682c69ef880c13022a4d7b152f68b74e6e15845e968ac88a27"
SPLITS = ("train", "calibration", "validation", "test")
STAGES = ("input", "retrieval", "output", "document")
LABELS = ("CONFIDENTIAL", "CREDENTIAL", "FINANCIAL", "PII", "SAFE")


def dataset():
    raw = FIXTURE.read_bytes()
    if hashlib.sha256(raw).hexdigest() != FIXTURE_SHA256:
        raise ValueError("Frozen benchmark digest mismatch")
    result = {split: [] for split in SPLITS}
    groups, seen, entities = {}, set(), {}
    for line_id, line in enumerate(raw.decode("utf-8").splitlines(), 1):
        if line.startswith("#"):
            continue
        split, lineage, stage, label, action, marked = line.split("|", 5)
        if groups.setdefault(lineage, split) != split:
            raise ValueError("Lineage occurs in multiple splits")
        text, spans, cursor = "", [], 0
        for match in re.finditer(r"\[\[(.+?)\]\]", marked):
            text += marked[cursor:match.start()]
            start = len(text)
            entity = match[1]
            if entities.setdefault(normalized(entity), split) != split:
                raise ValueError("Sensitive entity occurs in multiple splits")
            text += entity
            spans.append((start, len(text)))
            cursor = match.end()
        text += marked[cursor:]
        key = normalized(text)
        expected = "CLEAR" if label == "SAFE" else "REVIEW" if stage == "document" else "MASK"
        if (not key or key in seen or stage not in STAGES or label not in LABELS
                or bool(spans) == (label == "SAFE") or action != expected or "[[" in text or "]]" in text):
            raise ValueError(f"Invalid benchmark row {line_id}")
        seen.add(key)
        result[split].append(dict(
            case_id=line_id, text=text, stage=stage, label=label, action=action, spans=spans,
            synthetic=True, source_id=f"{lineage}-{stage}", group_id=lineage, document_lineage=lineage,
            language=("mixed" if re.search(r"[A-Za-z]", text) else "bn") if re.search(r"[\u0980-\u09ff]", text) else "en",
            label_confidence="contextual" if label == "CONFIDENTIAL" else "high",
        ))
    if any(set(labels(rows)) != set(LABELS) for rows in result.values()):
        raise ValueError("Each split must contain every class")
    return result


def labels(rows):
    return [row["label"] for row in rows]


def texts(rows):
    return [row["text"] for row in rows]


def temper(proba, temperature):
    logits = np.log(np.maximum(proba, 1e-15)) / temperature
    weights = np.exp(logits - logits.max(axis=1, keepdims=True))
    return weights / weights.sum(axis=1, keepdims=True)


class Temperature:
    def __init__(self, fitted, calibration):
        self.fitted = fitted
        self.classes_ = fitted.classes_
        probabilities = fitted.predict_proba(texts(calibration))
        self.temperature = min((.35, .5, .7, 1., 1.5, 2., 3.),
                               key=lambda t: log_loss(labels(calibration), temper(probabilities, t), labels=LABELS))

    def predict_proba(self, values):
        return temper(self.fitted.predict_proba(values), self.temperature)


def evaluate(model, rows, infer):
    # This process runs no listener. Only this offline audit changes the in-memory model.
    dlp_service._state["model"] = model
    probabilities = model.predict_proba(texts(rows))
    matrix = confusion_matrix(labels(rows), np.array(LABELS)[probabilities.argmax(axis=1)], labels=LABELS)
    counts, by_stage, errors = Counter(), {stage: Counter() for stage in STAGES}, []
    for row in rows:
        risk, findings = infer(row["text"])
        stage = row["stage"]
        actual = {(f["start"], f["end"]) for f in findings}
        expected = set(row["spans"])
        action = ("REVIEW" if (stage == "document" and actual) or (not actual and risk >= 50)
                  else "MASK" if actual else "CLEAR")
        protected = action == "REVIEW" or all(any(a <= s and e <= b for a, b in actual) for s, e in expected)
        metrics = Counter(rows=1, benign=not expected, benign_clear=not expected and action == "CLEAR",
                          sensitive=bool(expected), sensitive_protected=bool(expected) and protected,
                          exact=len(expected & actual), annotated=len(expected), returned=len(actual),
                          whole=(0, len(row["text"])) in actual)
        counts.update(metrics)
        by_stage[stage].update(metrics)
        if action != row["action"] or actual != expected:
            errors.append([row["case_id"], row["group_id"], stage, row["label"], row["action"],
                           action, risk, len(expected & actual), len(expected), len(actual)])
    return dict(counts=dict(counts), stages=by_stage, confusion_labels=LABELS, confusion=matrix.tolist(),
                recalls={label: float(matrix[i, i] / matrix[i].sum()) for i, label in enumerate(LABELS)},
                safe_brier=float(np.mean((probabilities[:, LABELS.index("SAFE")] -
                                          (np.array(labels(rows)) == "SAFE")) ** 2)),
                log_loss=log_loss(labels(rows), probabilities, labels=LABELS), errors=errors)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline_sha256")
    parser.add_argument("--dataset-only", action="store_true", help="Emit normalized synthetic rows without fitting a model")
    args = parser.parse_args()
    splits = dataset()
    if args.dataset_only:
        print(json.dumps(splits, indent=2, ensure_ascii=True))
        return
    os.environ.update(SERVICE_ROLE="dlp", MODEL_VERSION="dlp-release-v1", MODEL_ARTIFACT_SHA256=args.baseline_sha256,
                      MODEL_ARTIFACT_PATH=str(ROOT / "models" / "dlp_model.joblib"),
                      MODEL_API_KEY="synthetic-offline-experiment-no-listener", MODEL_API_KEY_FILE="")
    import inference_api

    inference_api._load_artifact()
    if not inference_api.STATE["ready"]:
        raise SystemExit("Approved baseline could not be loaded")
    baseline = dlp_service._state["model"]
    train = splits["train"]
    candidates = {}
    for name, analyzer, ngrams in [("char", "char_wb", (2, 5)), ("word", "word", (1, 2))]:
        model = make_pipeline(TfidfVectorizer(analyzer=analyzer, ngram_range=ngrams, sublinear_tf=True),
                              LogisticRegression(class_weight="balanced", C=4, max_iter=2000, random_state=0))
        model.fit(texts(train), labels(train))
        candidates[name] = model
        candidates[f"{name}_temperature"] = Temperature(model, splits["calibration"])
    infer = inference_api._infer_dlp
    validation = {name: evaluate(model, splits["validation"], infer)
                  for name, model in {"baseline": baseline, **candidates}.items()}

    def selection(name):
        stat = validation[name]["counts"]
        return (stat["sensitive"] - stat["sensitive_protected"], -stat["benign_clear"],
                stat["whole"], validation[name]["log_loss"], name)

    selected = min(candidates, key=selection)
    print(json.dumps(dict(
        fixture_sha256=FIXTURE_SHA256, baseline_sha256=args.baseline_sha256,
        split_classes={split: Counter(labels(rows)) for split, rows in splits.items()},
        temperatures={name: model.temperature for name, model in candidates.items() if isinstance(model, Temperature)},
        selection_order="minimize missed protection, maximize benign clears, minimize whole masks, minimize log loss",
        selected=selected, validation=validation,
        final={name: evaluate(model, splits["test"], infer)
               for name, model in [("baseline", baseline), (selected, candidates[selected])]},
    ), indent=2))


if __name__ == "__main__":
    main()
