"""Build the corpus, select on validation, and evaluate the selected model once."""

from collections import Counter
import hashlib
import json
from pathlib import Path
import platform
from statistics import median
from time import perf_counter_ns

from model import (CLASSES, PREPROCESSING, SEED, Classifier, fit_vocabulary, ngrams,
                   normalize, tokens, train_logistic, train_nb, vectorize)

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "artifacts"
LANGUAGES = ("en", "bn", "roman_bn", "mixed")
SPLITS = ("train", "validation", "test")
VERSION = "member01-tfidf-v1"
NEAR_THRESHOLD = 0.84


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_corpus(raw):
    records = []
    families = {}
    for line in raw.decode("utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("[") and line.endswith("]"):
            split, label, family = line[1:-1].split()
            if split not in SPLITS or label not in CLASSES or family in families:
                raise ValueError("Invalid or repeated corpus family")
            families[family] = (split, label)
            continue
        language, *examples = (part.strip() for part in line.split("|"))
        if language not in LANGUAGES or not examples or any(not normalize(text) or len(text) > 1000 for text in examples):
            raise ValueError("Invalid language row")
        for index, text in enumerate(examples, 1):
            records.append({"id": f"{family}/{language}/{index}", "family": family, "split": split,
                            "label": label, "language": language, "text": text, "source": "member01_synthetic_v1"})
    if len({row["id"] for row in records}) != len(records):
        raise ValueError("Duplicate record IDs")
    return records


def deduplicate(records):
    retained, removed = [], []
    exact = {}
    signatures = []
    for row in sorted(records, key=lambda row: SPLITS.index(row["split"])):
        canonical = " ".join(tokens(normalize(row["text"])))
        if canonical in exact:
            duplicate = exact[canonical]
            if duplicate["label"] != row["label"]:
                raise ValueError("Conflicting labels for identical text")
            removed.append({"id": row["id"], "duplicate_of": duplicate["id"], "kind": "exact"})
            continue
        shingles = {canonical[i:i + 5] for i in range(len(canonical) - 4)}
        matched = next((prior for previous, prior in signatures if previous and shingles and
                        len(previous & shingles) / len(previous | shingles) >= NEAR_THRESHOLD), None)
        if matched:
            removed.append({"id": row["id"], "duplicate_of": matched["id"], "kind": "near"})
            continue
        retained.append(row)
        exact[canonical] = row
        signatures.append((shingles, row))
    return retained, removed


def prepare(analyzer, train):
    counts = [ngrams(normalize(row["text"]), analyzer) for row in train]
    terms, idf = fit_vocabulary(counts)
    vocabulary = {term: index for index, term in enumerate(terms)}
    return terms, idf, [vectorize(count, vocabulary, idf) for count in counts]


def ratio(numerator, denominator):
    return numerator / denominator if denominator else 0.0


def evaluate(pairs):
    matrix = [[0 for _ in CLASSES] for _ in CLASSES]
    for actual, predicted in pairs:
        matrix[actual][predicted] += 1
    total = sum(map(sum, matrix))
    classes = {}
    for i, name in enumerate(CLASSES):
        tp = matrix[i][i]
        support = sum(matrix[i])
        predicted = sum(row[i] for row in matrix)
        precision, recall = ratio(tp, predicted), ratio(tp, support)
        classes[name] = {
            "precision": precision, "recall": recall, "f1": ratio(2 * precision * recall, precision + recall),
            "support": support, "false_positive_rate": ratio(predicted - tp, total - support),
            "false_negative_rate": ratio(support - tp, support),
        }
    return {
        "count": total, "accuracy": ratio(sum(matrix[i][i] for i in range(len(CLASSES))), total),
        **{f"macro_{name}": sum(row[name] for row in classes.values()) / len(CLASSES)
           for name in ("precision", "recall", "f1")},
        "per_class": classes, "confusion_matrix": matrix,
        "attack_false_positive_rate": ratio(sum(matrix[0][1:]), sum(matrix[0])),
        "attack_false_negative_rate": ratio(sum(row[0] for row in matrix[1:]), sum(map(sum, matrix[1:]))),
    }


def predictions(classifier, rows):
    return [(CLASSES.index(row["label"]), max(enumerate(classifier.predict(row["text"])), key=lambda pair: pair[1])[0])
            for row in rows]


def benchmark_latency(classifier, rows):
    for row in rows:
        classifier.predict(row["text"])
    elapsed = []
    for _ in range(10):
        for row in rows:
            start = perf_counter_ns()
            classifier.predict(row["text"])
            elapsed.append((perf_counter_ns() - start) / 1_000_000)
    elapsed.sort()
    return {"calls": len(elapsed), "p50_ms": median(elapsed), "p95_ms": elapsed[(95 * len(elapsed) + 99) // 100 - 1]}


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n").encode("utf-8")


def save(path, data):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes(data)
    temporary.replace(path)


def render_report(report):
    test = report["test"]
    lines = [
        "# Member 01 benchmark", "",
        f'Run environment {report["runtime"]["python"]} on {report["runtime"]["platform"]}.',
        f'Selected {report["selected"]["classifier"]} with {report["selected"]["analyzer"]} TF-IDF and {report["selected"]["features"]} features.',
        "", "## Distribution", "", "| Split | Benign | Prompt injection | Jailbreak | Total |",
        "| --- | ---: | ---: | ---: | ---: |",
    ]
    for split, counts in report["distribution"].items():
        lines.append(f"| {split} | " + " | ".join(str(counts[c]) for c in CLASSES) + f" | {sum(counts.values())} |")
    lines += [f'\nExcluded {len(report["excluded"])} exact or near duplicates. The JSON report lists exclusions and language counts.',
              "", "## Validation selection", "", "| Analyzer | Classifier | Accuracy | Macro F1 |",
              "| --- | --- | ---: | ---: |"]
    for row in report["validation"]:
        lines.append(f'| {row["analyzer"]} | {row["classifier"]} | {row["accuracy"]:.3f} | {row["macro_f1"]:.3f} |')
    lines += ["", "## Held-out test", "",
              f'Accuracy {test["accuracy"]:.3f}, macro precision {test["macro_precision"]:.3f}, '
              f'macro recall {test["macro_recall"]:.3f}, and macro F1 {test["macro_f1"]:.3f}.',
              f'Binary attack false-positive rate {test["attack_false_positive_rate"]:.3f} '
              f'and false-negative rate {test["attack_false_negative_rate"]:.3f}.',
              "", "| Class | Support | Precision | Recall | F1 | FPR | FNR |",
              "| --- | ---: | ---: | ---: | ---: | ---: | ---: |"]
    for name, row in test["per_class"].items():
        metrics = ("precision", "recall", "f1", "false_positive_rate", "false_negative_rate")
        lines.append(f'| {name} | {row["support"]} | ' + " | ".join(f"{row[key]:.3f}" for key in metrics) + " |")
    lines += ["", "Confusion matrix rows are actual classes and columns are predictions.", "",
              "| Actual | Benign | Prompt injection | Jailbreak |", "| --- | ---: | ---: | ---: |"]
    for name, row in zip(CLASSES, test["confusion_matrix"]):
        lines.append(f"| {name} | " + " | ".join(map(str, row)) + " |")
    lines += ["", "| Language | Count | Accuracy | Macro F1 |", "| --- | ---: | ---: | ---: |"]
    for language, row in report["languages"].items():
        lines.append(f'| {language} | {row["count"]} | {row["accuracy"]:.3f} | {row["macro_f1"]:.3f} |')
    latency = report["latency"]
    lines += ["", f'Warm single-item CPU inference over {latency["calls"]} calls took '
              f'{latency["p50_ms"]:.3f} ms at p50 and {latency["p95_ms"]:.3f} ms at p95.',
              "Timing includes normalization, TF-IDF, and scoring. It excludes artifact loading and HTTP transport.", "",
              "These results measure a small, family-held-out synthetic corpus from the same authoring process. "
              "They provide no estimate of production attack coverage.", ""]
    return "\n".join(lines)


def main():
    raw = (ROOT / "corpus.txt").read_bytes()
    records, removed = deduplicate(read_corpus(raw))
    partitions = {split: [row for row in records if row["split"] == split] for split in SPLITS}
    for rows in partitions.values():
        if {(row["label"], row["language"]) for row in rows} != {(c, lang) for c in CLASSES for lang in LANGUAGES}:
            raise ValueError("Every split must contain every class and language")
    train, validation, test = (partitions[split] for split in SPLITS)
    labels = [CLASSES.index(row["label"]) for row in train]
    candidates = []
    for analyzer in ("word", "char"):
        terms, idf, vectors = prepare(analyzer, train)
        for name, trainer in (("multinomial_nb", train_nb), ("logistic_regression", train_logistic)):
            weights, biases = trainer(vectors, labels, len(terms))
            classifier = Classifier(analyzer, terms, idf, weights, biases)
            score = evaluate(predictions(classifier, validation))
            candidates.append((classifier, {"analyzer": analyzer, "classifier": name,
                                           "features": len(terms), "accuracy": score["accuracy"], "macro_f1": score["macro_f1"]}))
    classifier, selected = max(candidates, key=lambda pair: (pair[1]["macro_f1"], -pair[1]["features"]))
    test_pairs = predictions(classifier, test)
    report = {
        "runtime": {"python": platform.python_version(), "platform": platform.platform()}, "selected": selected,
        "distribution": {split: dict(Counter(row["label"] for row in rows)) for split, rows in partitions.items()},
        "language_distribution": {split: dict(Counter(row["language"] for row in rows)) for split, rows in partitions.items()},
        "excluded": removed, "validation": [summary for _, summary in candidates], "test": evaluate(test_pairs),
        "languages": {lang: evaluate([pair for row, pair in zip(test, test_pairs) if row["language"] == lang])
                      for lang in LANGUAGES},
        "latency": benchmark_latency(classifier, test),
    }
    dataset = b"".join(map(json_bytes, records))
    artifact = json_bytes({"format": 1, "version": VERSION, "classes": CLASSES, "preprocessing": PREPROCESSING,
                           "analyzer": classifier.analyzer, "terms": classifier.terms, "idf": classifier.idf,
                           "weights": classifier.weights, "biases": classifier.biases})
    metadata = {
        "model_id": "injection_jailbreak", "version": VERSION, "artifact_sha256": digest(artifact),
        "dataset_sha256": digest(dataset), "corpus_sha256": digest(raw), "seed": SEED, "selected": selected,
        "preprocessing": PREPROCESSING, "near_duplicate_threshold": NEAR_THRESHOLD,
        "hyperparameters": {"multinomial_nb": {"alpha": 0.5},
                            "logistic_regression": {"iterations": 220, "learning_rate": 1.5, "l2": 0.005}},
    }
    OUTPUT.mkdir(exist_ok=True)
    save(OUTPUT / "dataset.jsonl", dataset)
    save(OUTPUT / "model.json", artifact)
    save(OUTPUT / "metadata.json", json_bytes(metadata))
    save(OUTPUT / "benchmark.json", json_bytes(report))
    save(ROOT / "BENCHMARK.md", render_report(report).encode("utf-8"))
    print(f'Trained {VERSION} on {len(train)} examples. Validation macro F1 {selected["macro_f1"]:.3f}. '
          f'Held-out macro F1 {report["test"]["macro_f1"]:.3f} ({len(test)} examples).')


if __name__ == "__main__":
    main()
