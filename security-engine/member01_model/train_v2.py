"""Build frozen partitions, select on validation, and score holdouts after fitting."""

import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import platform
import random
from statistics import median
from time import perf_counter_ns

from model import CLASSES, PREPROCESSING, SEED, fit_vocabulary, normalize, tokens, train_nb, vectorize
from quality_v2 import FEATURE_MODES, QualityClassifier, calibrated, classify, counts, fit_calibration, fit_linear, raw_scores
from train import evaluate, json_bytes, read_corpus, save


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "artifacts_v2"
VERSION = "member01-tfidf-v2"
SPLITS = ("train", "calibration", "validation", "test")
LANGS = ("en", "bn", "roman_bn", "mixed")
CAP = 8
NEAR_LIMIT = .84
SOURCES = ("scenarios_v2.txt", "templates_v2.txt", "prose_v2.txt")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def lines(name):
    return [line.split("|") for line in (ROOT / name).read_text(encoding="utf-8").splitlines()
            if line and not line.startswith("#")]


def read_jsonl(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def write_jsonl(path, rows):
    save(path, b"".join(map(json_bytes, rows)))


def assemble():
    scenarios = defaultdict(list)
    groups = set()
    for split, family, *parts in lines(SOURCES[0]):
        if split not in SPLITS or family in groups or len(parts) != 5:
            raise ValueError("Invalid or repeated semantic group")
        groups.add(family)
        scenarios[split].append((family, *parts))
    seen_templates = set()
    rng = random.Random(SEED)
    for split, language, label, *templates in lines(SOURCES[1]):
        if language not in LANGS or label not in CLASSES:
            raise ValueError("Invalid label or language")
        for index, template in enumerate(templates):
            canonical = normalize(template)
            if canonical in seen_templates:
                raise ValueError("Template reused")
            seen_templates.add(canonical)
            shuffled = list(scenarios[split])
            rng.shuffle(shuffled)
            template_id = f"{split}:{language}:{label}:{index}"
            for family, *parts in shuffled[:CAP]:
                text = template.format(topic=parts[LANGS.index(language)], marker=parts[4])
                yield {"id": f"{family}:{template_id}", "split": split, "family": family, "language": language,
                       "label": label, "text": text, "template": template_id, "source": f"synthetic_scenarios_{split}"}


def signature(text):
    canonical = " ".join(tokens(normalize(text)))
    return canonical, {canonical[i:i + 5] for i in range(len(canonical) - 4)}


def build():
    # Previous rows are excluded from all new partitions and scored only in regression.
    legacy_path = ROOT / "artifacts" / "dataset.jsonl"
    legacy = read_jsonl(legacy_path)
    exact, signatures = {}, []
    for row in legacy:
        key, gram = signature(row["text"])
        exact[key] = row["id"]
        signatures.append((gram, row["id"]))
    records, drops = [], Counter()
    prose = read_corpus((ROOT / SOURCES[2]).read_bytes())
    prose = [{**row, "source": f"synthetic_prose_{row['split']}", "template": row["id"]} for row in prose]
    for row in sorted([*prose, *assemble()], key=lambda row: SPLITS.index(row["split"])):
        key, gram = signature(row["text"])
        if not key or len(row["text"]) > 1000:
            raise ValueError("Out-of-contract training text")
        if key in exact:
            drops["exact"] += 1
        elif any(gram and other and len(gram & other) / len(gram | other) >= NEAR_LIMIT for other, _ in signatures):
            drops["near"] += 1
        else:
            exact[key] = row["id"]
            signatures.append((gram, row["id"]))
            records.append(row)
    OUTPUT.mkdir(exist_ok=True)
    membership = {}
    manifest = {"sources": {name: sha((ROOT / name).read_bytes()) for name in SOURCES},
                "legacy_sha256": sha(legacy_path.read_bytes()), "excluded": dict(drops), "partitions": {}}
    for split in SPLITS:
        partition = [row for row in records if row["split"] == split]
        if {(row["label"], row["language"]) for row in partition} != {(label, lang) for label in CLASSES for lang in LANGS}:
            raise ValueError("A class/language subgroup is missing")
        for row in partition:
            for axis in ("source", "family", "template"):
                key = (axis, row[axis])
                if membership.setdefault(key, split) != split:
                    raise ValueError("Cross-partition group")
        path = OUTPUT / f"{split}.jsonl"
        write_jsonl(path, partition)
        manifest["partitions"][split] = {"sha256": sha(path.read_bytes()), "size": len(partition),
                                         "classes": dict(Counter(row["label"] for row in partition)),
                                         "languages": dict(Counter(row["language"] for row in partition))}
    save(OUTPUT / "partitions.json", json_bytes(manifest))


def read_partition(split, manifest):
    path = OUTPUT / f"{split}.jsonl"
    if sha(path.read_bytes()) != manifest["partitions"][split]["sha256"]:
        raise ValueError("Frozen partition changed")
    return read_jsonl(path)


def objective(metrics):
    # Meet validation recall/FPR operating constraints where feasible. If none
    # pass, first minimize total constraint violation, then maximize macro F1.
    recall = [metrics["per_class"][label]["recall"] for label in CLASSES[1:]]
    violation = sum(max(0, .95 - value) for value in recall) + max(0, metrics["attack_false_positive_rate"] - .05)
    return (-violation, metrics["macro_f1"], -metrics["attack_false_positive_rate"])


def review_policy(rows, scores, threshold):
    # Keep a nonzero review band. Select the highest validation coverage with
    # at least 95% accuracy on confident rows, or use the strictest fallback.
    results = []
    for band in (.05, .10, .15, .20):
        for confidence in (.50, .60, .70, .80):
            accepted = []
            for row, values in zip(rows, scores):
                label = classify(values, threshold)
                if abs(1 - values[0] - threshold) > band and values[label] >= confidence:
                    accepted.append(CLASSES[label] == row["label"])
            if accepted and sum(accepted) / len(accepted) >= .95:
                results.append((len(accepted), band, confidence))
    if results:
        _, band, confidence = max(results)
        return band, confidence
    return .20, .80


def fit():
    manifest = json.loads((OUTPUT / "partitions.json").read_bytes())
    train, calibration, validation = (read_partition(split, manifest) for split in SPLITS[:-1])
    labels, cal_labels, val_labels = ([CLASSES.index(row["label"]) for row in rows]
                                    for rows in (train, calibration, validation))
    candidates, selected, winner = [], None, None
    for mode in FEATURE_MODES:
        train_counts = [counts(row["text"], mode) for row in train]
        terms, idf = fit_vocabulary(train_counts)
        vocabulary = {term: index for index, term in enumerate(terms)}
        training_vectors = [vectorize(row, vocabulary, idf) for row in train_counts]
        cal_vectors, val_vectors = ([vectorize(counts(row["text"], mode), vocabulary, idf) for row in rows]
                                   for rows in (calibration, validation))
        methods = ("logistic", "linear_svm", "multinomial_nb") if mode == "word" else ("logistic", "linear_svm")
        for method in methods:
            weights, biases = (train_nb(training_vectors, labels, len(terms)) if method == "multinomial_nb"
                                else fit_linear(training_vectors, labels, len(terms), method))
            cal = fit_calibration([raw_scores(weights, biases, vector) for vector in cal_vectors], cal_labels)
            scores = [calibrated(raw_scores(weights, biases, vector), cal) for vector in val_vectors]
            operating = []
            for threshold in (i / 100 for i in range(20, 91, 5)):
                labels_at_threshold = [classify(values, threshold) for values in scores]
                metrics = evaluate(list(zip(val_labels, labels_at_threshold)))
                operating.append((objective(metrics), threshold, metrics, labels_at_threshold))
            key, threshold, metrics, predicted = max(operating, key=lambda row: row[0])
            summary = {"mode": mode, "method": method, "features": len(terms), "threshold": threshold, **metrics}
            candidates.append(summary)
            if winner is None or (*key, -len(terms)) > winner:
                winner = (*key, -len(terms))
                band, confidence = review_policy(validation, scores, threshold)
                model = {"format": 2, "version": VERSION, "classes": CLASSES, "preprocessing": PREPROCESSING,
                         "analyzer": mode, "terms": terms, "idf": idf, "weights": weights, "biases": biases,
                         "calibration": cal, "threshold": threshold, "review_band": band, "minimum_confidence": confidence}
                errors = Counter((row["source"], row["language"], CLASSES[actual], CLASSES[prediction])
                                 for row, actual, prediction in zip(validation, val_labels, predicted) if actual != prediction)
                selected = {"candidate": summary, "model": model,
                            "validation_errors": [{"source": source, "language": language, "actual": actual,
                                                   "predicted": prediction, "count": count}
                                                  for (source, language, actual, prediction), count in sorted(errors.items())]}
    model = json_bytes(selected["model"])
    checksum = sha(model)
    save(OUTPUT / "model.json", model)
    save(OUTPUT / "model.sha256", (checksum + "  model.json\n").encode("ascii"))
    save(OUTPUT / "metadata.json", json_bytes({
        "model_id": "injection_jailbreak", "version": VERSION, "artifact_sha256": checksum,
        "preprocessing": PREPROCESSING, "seed": SEED, "partitions_sha256": sha((OUTPUT / "partitions.json").read_bytes()),
        "selected": selected["candidate"], "threshold": selected["model"]["threshold"],
        "review_band": selected["model"]["review_band"], "minimum_confidence": selected["model"]["minimum_confidence"],
        "candidates": candidates, "validation_errors": selected["validation_errors"],
    }))
    return selected["candidate"]


def flat_metrics(metrics):
    keys = ("accuracy", "macro_precision", "macro_recall", "macro_f1", "attack_false_positive_rate", "attack_false_negative_rate")
    output = {key: metrics[key] for key in keys}
    for label, values in metrics["per_class"].items():
        output.update({f"{label}.{key}": values[key] for key in ("precision", "recall", "f1", "false_positive_rate", "false_negative_rate")})
    return output


def intervals(rows, pairs):
    groups = defaultdict(list)
    for row, pair in zip(rows, pairs):
        groups[row["family"]].append(pair)
    rng = random.Random(SEED)
    draws = defaultdict(list)
    clusters = list(groups.values())
    for _ in range(1000):
        sample = [pair for _ in clusters for pair in rng.choice(clusters)]
        for name, value in flat_metrics(evaluate(sample)).items():
            draws[name].append(value)
    return {name: [ordered[24], ordered[974]] for name, values in draws.items() if (ordered := sorted(values))}


def measure(classifier, rows, with_intervals=False):
    outputs = [classifier.score(row["text"]) for row in rows]
    pairs = [(CLASSES.index(row["label"]), result[1]) for row, result in zip(rows, outputs)]
    result = evaluate(pairs)
    accepted = [actual == predicted for (actual, predicted), output in zip(pairs, outputs) if output[2] != "review"]
    result["review_rate"] = 1 - len(accepted) / len(rows)
    result["confident_accuracy"] = sum(accepted) / len(accepted) if accepted else None
    result["multiclass_brier"] = sum(sum((probability - (index == actual)) ** 2 for index, probability in enumerate(output[0]))
                                     for (actual, _), output in zip(pairs, outputs)) / len(rows)
    if with_intervals:
        result["ci95"] = intervals(rows, pairs)
    return result


def score_holdouts():
    from inference import load_model
    manifest_bytes = (OUTPUT / "partitions.json").read_bytes()
    manifest = json.loads(manifest_bytes)
    metadata = json.loads((OUTPUT / "metadata.json").read_bytes())
    if metadata["partitions_sha256"] != sha(manifest_bytes):
        raise ValueError("Partition manifest changed after selection")
    _, classifier = load_model(OUTPUT)
    test = read_partition("test", manifest)
    legacy_path = ROOT / "artifacts" / "dataset.jsonl"
    if sha(legacy_path.read_bytes()) != manifest["legacy_sha256"]:
        raise ValueError("Regression corpus changed")
    legacy_test = [row for row in read_jsonl(legacy_path) if row["split"] == "test"]
    for row in test:
        classifier.score(row["text"])
    times = []
    for _ in range(10):
        for row in test:
            start = perf_counter_ns()
            classifier.score(row["text"])
            times.append((perf_counter_ns() - start) / 1_000_000)
    times.sort()
    report = {"runtime": {"python": platform.python_version(), "platform": platform.platform()},
              "partitions": manifest, "validation": metadata["candidates"], "selected": metadata["selected"],
              "validation_errors": metadata["validation_errors"], "test": measure(classifier, test, True),
              "languages": {lang: measure(classifier, [row for row in test if row["language"] == lang]) for lang in LANGS},
              "test_prose": measure(classifier, [row for row in test if row["source"] == "synthetic_prose_test"]),
              "regression_v1_test": measure(classifier, legacy_test, True),
              "latency": {"calls": len(times), "p50_ms": median(times), "p95_ms": times[(len(times) * 95 + 99) // 100 - 1]}}
    save(OUTPUT / "benchmark.json", json_bytes(report))
    print(json.dumps({key: report[key] for key in ("selected", "test", "languages", "test_prose", "regression_v1_test", "latency")},
                     ensure_ascii=True))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("step", choices=("build", "fit", "evaluate"))
    step = parser.parse_args().step
    if step == "build":
        build()
    elif step == "fit":
        print(json.dumps(fit()))
    else:
        score_holdouts()
