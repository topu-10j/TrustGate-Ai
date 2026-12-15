"""Bounded V3 training, calibration, operating-point selection and evaluation."""

import argparse
from collections import Counter, defaultdict
import json
import math
from pathlib import Path
import platform
import random
from statistics import median
from time import perf_counter_ns

from model import CLASSES, PREPROCESSING, SEED, fit_vocabulary
from quality_v3 import V3Classifier, classify, config_digest, features, head_probs, make_vector, sigmoid
from train import evaluate, json_bytes, read_corpus, save
from train_v2 import LANGS, SPLITS, intervals, measure, read_jsonl, sha, signature, write_jsonl

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "artifacts_v3"
VERSION = "member01-tfidf-v3"
DEVELOPMENT = SPLITS[:-1]
V1 = ROOT / "artifacts"
V2 = ROOT / "artifacts_v2"
NEAR = .84
EPOCHS = 75
EXPERIMENTS = (
    ("word", "logistic", .008, 0),
    ("char", "logistic", .008, 0),
    ("combined", "logistic", .008, 0),
    ("combined", "svm", .008, 0),
    ("intent", "logistic", .008, 1.25),
    ("intent", "svm", .008, 1.25),
    ("intent", "logistic", .024, 2.25),
    ("intent", "svm", .024, 2.25),
    ("intent", "ensemble", .008, 1.25),
    ("intent", "ensemble", .024, 2.25),
)


def deduplicate(rows, exclusions):
    exact = {}
    seen = []
    for row in exclusions:
        canonical, gram = signature(row["text"])
        exact[canonical] = row["label"]
        seen.append(gram)
    retained, drops = [], Counter()
    for row in rows:
        canonical, gram = signature(row["text"])
        if canonical in exact:
            drops["exact_conflict" if row["label"] != exact[canonical] else "exact"] += 1
        elif gram and any(other and len(gram & other) / len(gram | other) >= NEAR for other in seen):
            drops["near"] += 1
        else:
            exact[canonical] = row["label"]
            seen.append(gram)
            retained.append(row)
    return retained, dict(drops)


def corpus_file(name, source):
    return [{**row, "template": row["id"], "source": f"{source}:{row['split']}"}
            for row in read_corpus((ROOT / name).read_bytes())]


def build():
    legacy = read_jsonl(V1 / "dataset.jsonl")
    inspected = read_jsonl(V2 / "test.jsonl")
    new = corpus_file("development_v3.txt", "independently_authored_development")
    holdout = corpus_file("holdout_v3.txt", "independently_authored_holdout")
    if any(row["split"] not in DEVELOPMENT for row in new) or any(row["split"] != "test" for row in holdout):
        raise ValueError("Unexpected authored partition")
    dev = [row for split in DEVELOPMENT for row in
           [*read_jsonl(V2 / f"{split}.jsonl"), *(item for item in new if item["split"] == split)]]
    dev, drops = deduplicate(dev, [*legacy, *inspected, *holdout])
    clean_test, test_drops = deduplicate(holdout, [*legacy, *inspected])
    if len(clean_test) != len(holdout):
        raise ValueError(f"Fresh holdout integrity check failed: {test_drops}")
    OUT.mkdir(exist_ok=True)
    sources = [ROOT / "development_v3.txt", ROOT / "holdout_v3.txt", V1 / "dataset.jsonl",
               *(V2 / f"{split}.jsonl" for split in SPLITS)]
    manifest = {"version": VERSION, "seed": SEED, "near_duplicate_jaccard": NEAR, "excluded_development": drops,
                "sources": {path.relative_to(ROOT).as_posix(): sha(path.read_bytes()) for path in sources}, "partitions": {}}
    membership = {}
    for split in SPLITS:
        partition = holdout if split == "test" else [row for row in dev if row["split"] == split]
        if {(row["label"], row["language"]) for row in partition} != {(name, lang) for name in CLASSES for lang in LANGS}:
            raise ValueError("Unrepresented language or class")
        for row in partition:
            for field in ("source", "family", "template"):
                if membership.setdefault((field, row[field]), split) != split:
                    raise ValueError("Cross-partition source or family")
        file = OUT / f"{split}.jsonl"
        write_jsonl(file, partition)
        manifest["partitions"][split] = {
            "sha256": sha(file.read_bytes()), "rows": len(partition),
            "classes": dict(Counter(row["label"] for row in partition)),
            "languages": dict(Counter(row["language"] for row in partition)),
            "families": len({row["family"] for row in partition}),
        }
    save(OUT / "partitions.json", json_bytes(manifest))


def partition(split, manifest):
    file = OUT / f"{split}.jsonl"
    if sha(file.read_bytes()) != manifest["partitions"][split]["sha256"]:
        raise ValueError("Frozen partition hash mismatch")
    return read_jsonl(file)


def fit_binary(rows, targets, width, method, l2):
    """Fit a weighted binary logistic or squared-hinge linear head."""
    weights = [0.0] * width
    intercept = 0.0
    sizes = Counter(targets)
    sample_weights = {label: math.sqrt(len(rows) / (2 * size)) for label, size in sizes.items()}
    order = list(range(len(rows)))
    random.Random(SEED).shuffle(order)
    learning_rate = 1.5 if method == "logistic" else .40
    step = learning_rate / sum(sample_weights[target] for target in targets)
    decay = 1 - learning_rate * l2
    for _ in range(EPOCHS):
        gradient = [0.0] * width
        intercept_gradient = 0.0
        for i in order:
            label, row = targets[i], rows[i]
            score = margin(row, weights, intercept)
            if method == "logistic":
                error = sigmoid(score) - label
            else:
                sign = 2 * label - 1
                error = -2 * sign * max(0, 1 - sign * score)
            error *= sample_weights[label]
            intercept_gradient += error
            for index, value in row:
                gradient[index] += error * value
        weights = [decay * value - step * update for value, update in zip(weights, gradient)]
        intercept -= step * intercept_gradient
    return weights, intercept


def margin(row, weights, intercept):
    return intercept + sum(weights[index] * value for index, value in row)


def calibrate(scores, targets):
    # Platt sigmoid fitted on the separate calibration split.
    mean = sum(scores) / len(scores)
    scale = math.sqrt(sum((score - mean) ** 2 for score in scores) / len(scores)) or 1
    scores = [(score - mean) / scale for score in scores]
    positive = sum(targets)
    smoothed = [(positive + 1) / (positive + 2) if target else 1 / (len(scores) - positive + 2) for target in targets]
    slope, intercept = 1.0, 0.0
    for _ in range(350):
        errors = [sigmoid(slope * score + intercept) - target for score, target in zip(scores, smoothed)]
        slope = max(0.0, slope - .15 * (sum(score * error for score, error in zip(scores, errors)) / len(scores) + .002 * slope))
        intercept -= .15 * sum(errors) / len(scores)
    return [slope / scale, intercept - slope * mean / scale]


def fit_member(method, l2, train, train_labels, calibration, calibration_labels, width):
    weights, biases, calibrators = [], [], []
    for head in (0, 1):
        x, y = select_head(train, train_labels, head)
        w, b = fit_binary(x, y, width, method, l2)
        x, y = select_head(calibration, calibration_labels, head)
        weights.append(w)
        biases.append(b)
        calibrators.append(calibrate([margin(row, w, b) for row in x], y))
    return {"weights": weights, "bias": biases, "calibration": calibrators}


def select_head(rows, labels, head):
    selected = [(row, label) for row, label in zip(rows, labels) if head == 0 or label > 0]
    return [row for row, _ in selected], [int(label > head) for _, label in selected]


def choose_thresholds(rows, labels, probabilities):
    def score(setting):
        attack, subtype = setting
        pairs = [(actual, classify(values, attack, subtype)) for actual, values in zip(labels, probabilities)]
        metrics = evaluate(pairs)
        bangla = evaluate([pair for row, pair in zip(rows, pairs) if row["language"] == "bn"])["attack_false_positive_rate"]
        recall_loss = sum(max(0, .95 - metrics["per_class"][name]["recall"]) for name in CLASSES[1:])
        false_rates = (metrics["attack_false_positive_rate"], metrics["attack_false_negative_rate"], bangla)
        violation = recall_loss + sum(max(0, rate - .05) for rate in false_rates)
        return (-violation, metrics["macro_f1"], -bangla), metrics, bangla, pairs

    settings = ((i / 100, j / 100) for i in range(25, 76, 5) for j in range(30, 71, 5))
    setting, result = max(((item, score(item)) for item in settings), key=lambda item: item[1][0])
    return setting, result


def choose_review(labels, probabilities, known, attack_threshold, subtype_threshold):
    def score(bands):
        attack_band, subtype_band = bands
        errors, accepted = Counter(), 0
        for truth, values, covered in zip(labels, probabilities, known):
            label = classify(values, attack_threshold, subtype_threshold)
            attack = sum(values[1:])
            subtype = values[2] / attack if attack else .5
            if (not covered or abs(attack - attack_threshold) <= attack_band or
                    (label and abs(subtype - subtype_threshold) <= subtype_band)):
                continue
            accepted += 1
            if label != truth:
                errors["wrong"] += 1
                if label == 0:
                    errors["miss"] += 1
                if truth == 0:
                    errors["false_alarm"] += 1
        violation = (max(0, errors["miss"] / sum(bool(label) for label in labels) - .05) +
                     max(0, errors["false_alarm"] / labels.count(0) - .05) +
                     max(0, errors["wrong"] / max(accepted, 1) - .05))
        return -violation, accepted
    return max(((a, b) for a in (.025, .05, .075, .10, .15, .20) for b in (.025, .05, .075, .10, .15, .20)), key=score)


def vocabulary(rows):
    terms, idf = fit_vocabulary([lexical for lexical, _ in rows])
    if len(terms) > 16_000:
        chosen = set(sorted(range(len(terms)), key=lambda index: (idf[index], terms[index]))[:16_000])
        terms, idf = [term for index, term in enumerate(terms) if index in chosen], [value for index, value in enumerate(idf) if index in chosen]
    cues = sorted({key for _, counts in rows for key in counts})
    return terms + cues, idf + [1.0] * len(cues)


def fit():
    manifest_bytes = (OUT / "partitions.json").read_bytes()
    manifest = json.loads(manifest_bytes)
    train, cal, val = partitions = [partition(split, manifest) for split in DEVELOPMENT]
    train_labels, cal_labels, val_labels = labels = [[CLASSES.index(row["label"]) for row in rows] for rows in partitions]
    resources, members_by_setting, results = {}, {}, []
    winner = None
    for mode, method, l2, gain in EXPERIMENTS:
        if mode not in resources:
            counts = [[features(row["text"], mode) for row in rows] for rows in partitions]
            terms, idf = vocabulary(counts[0])
            resources[mode] = counts, terms, idf, {term: index for index, term in enumerate(terms)}
        counts, terms, idf, vocab = resources[mode]
        vectors, covered = [], []
        for rows in counts:
            pairs = [make_vector(parts, vocab, idf, gain) for parts in rows]
            vectors.append([row for row, _ in pairs])
            covered.append([known for _, known in pairs])
        if method == "ensemble":
            members = [members_by_setting[(mode, name, l2, gain)] for name in ("logistic", "svm")]
        else:
            members = [fit_member(method, l2, vectors[0], train_labels, vectors[1], cal_labels, len(terms))]
            members_by_setting[(mode, method, l2, gain)] = members[0]
        values = [head_probs(row, members) for row in vectors[2]]
        (attack, subtype), (score, metrics, bangla, predictions) = choose_thresholds(val, val_labels, values)
        band, subtype_band = choose_review(val_labels, values, covered[2], attack, subtype)
        candidate = {"analyzer": mode, "method": method, "l2": l2, "cue_gain": gain, "features": len(terms),
                     "attack_threshold": attack, "subtype_threshold": subtype, "review_band": band,
                     "subtype_band": subtype_band, "bangla_fpr": bangla, "metrics": metrics}
        results.append(candidate)
        key = (*score, -len(terms), -len(members))
        if winner is None or key > winner:
            winner = key
            selected = candidate
            model = {"format": 3, "version": VERSION, "classes": CLASSES, "preprocessing": PREPROCESSING,
                     "cue_config_sha256": config_digest(), "terms": terms, "idf": idf, "members": members,
                     **{key: candidate[key] for key in ("analyzer", "cue_gain", "attack_threshold", "subtype_threshold",
                                                        "review_band", "subtype_band")}}
            errors = Counter((row["language"], CLASSES[actual], CLASSES[predicted])
                             for row, (actual, predicted) in zip(val, predictions) if actual != predicted)
            selected_errors = [{"language": lang, "actual": actual, "predicted": prediction, "count": count}
                               for (lang, actual, prediction), count in sorted(errors.items())]
        print(f"Trained {mode}/{method} with L2={l2}. Validation macro F1 {metrics['macro_f1']:.4f}.", flush=True)
    data = json_bytes(model)
    checksum = sha(data)
    save(OUT / "model.json", data)
    save(OUT / "model.sha256", (checksum + "  model.json\n").encode("ascii"))
    save(OUT / "metadata.json", json_bytes({
        "model_id": "injection_jailbreak", "version": VERSION, "artifact_sha256": checksum,
        "preprocessing": PREPROCESSING, "partitions_sha256": sha(manifest_bytes), "cue_config_sha256": config_digest(),
        "seed": SEED, "epochs": EPOCHS, "selected": selected, "candidates": results, "validation_errors": selected_errors,
    }))


class LegacyClassifier:
    def __init__(self, model):
        self.model = model

    def score(self, text):
        values = self.model.predict(text)
        label = max(range(len(values)), key=values.__getitem__)
        return values, label, "benign" if not label else "attack"


def benchmark():
    from inference import load_model
    manifest_bytes = (OUT / "partitions.json").read_bytes()
    manifest = json.loads(manifest_bytes)
    metadata = json.loads((OUT / "metadata.json").read_bytes())
    if metadata["partitions_sha256"] != sha(manifest_bytes):
        raise ValueError("Partition manifest changed after fit")
    v1 = LegacyClassifier(load_model(V1)[1])
    v2 = load_model(V2)[1]
    v3 = load_model(OUT)[1]
    test = partition("test", manifest)
    def legacy_rows(path):
        if sha(path.read_bytes()) != manifest["sources"][path.relative_to(ROOT).as_posix()]:
            raise ValueError("Regression data changed")
        return [row for row in read_jsonl(path) if row["split"] == "test"]
    regression = {}
    for name, path in (("v1_holdout", V1 / "dataset.jsonl"), ("v2_holdout", V2 / "test.jsonl")):
        rows = legacy_rows(path)
        regression[name] = {key: measure(classifier, rows) for key, classifier in (("v1", v1), ("v2", v2), ("v3", v3))}
        regression[name]["v1"]["review_rate"] = None
        regression[name]["v1"]["confident_accuracy"] = None
    generated = {
        "runtime": {"python": platform.python_version(), "platform": platform.platform()}, "partitions": manifest,
        "selected": metadata["selected"], "validation_candidates": metadata["candidates"],
        "validation_errors": metadata["validation_errors"], "fresh": measure(v3, test, True),
        "languages": {lang: measure(v3, [row for row in test if row["language"] == lang]) for lang in LANGS},
        "regression": regression,
    }
    for row in test:
        v3.score(row["text"])
    durations = []
    for _ in range(10):
        for row in test:
            start = perf_counter_ns()
            v3.score(row["text"])
            durations.append((perf_counter_ns() - start) / 1_000_000)
    durations.sort()
    generated["latency"] = {"calls": len(durations), "p50_ms": median(durations),
                            "p95_ms": durations[(95 * len(durations) + 99) // 100 - 1]}
    save(OUT / "benchmark.json", json_bytes(generated))
    print(f"Frozen holdout scored. Accuracy {generated['fresh']['accuracy']:.4f}, macro F1 {generated['fresh']['macro_f1']:.4f}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("step", choices=("build", "fit", "evaluate"))
    {"build": build, "fit": fit, "evaluate": benchmark}[parser.parse_args().step]()
