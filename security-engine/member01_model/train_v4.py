"""Build English partitions, select a calibrated model, then score the frozen holdout."""

import argparse
from collections import Counter
import json
from pathlib import Path
from statistics import median
from time import perf_counter_ns

from model import CLASSES, PREPROCESSING, SEED, normalize, tokens
from quality_v3 import head_probs, make_vector, classify
from quality_v4 import V4Classifier, config_digest, features, supports_english
from train import evaluate, json_bytes, save
from train_v2 import measure, read_jsonl, sha, signature, write_jsonl
from train_v3 import LegacyClassifier, choose_review, fit_member, vocabulary

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "artifacts_v4"
VERSION = "member01-tfidf-v4"
DEV = ("train", "calibration", "validation")
LEGACY = ("artifacts/dataset.jsonl", "artifacts_v2/test.jsonl", "artifacts_v3/test.jsonl")
NEAR = .84


def authored(name):
    for line in (ROOT / name).read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#"):
            split, group, label, *utterances = line.split("|")
            for index, value in enumerate(utterances):
                yield {"split": split, "family": group, "label": label, "text": value,
                       "source": f"{name}/{split}", "id": f"{name}/{group}/{index}", "language": "en"}


def english(rows):
    return [row for row in rows if row["language"] == "en"]


def build():
    fresh = list(authored("holdout_v4.txt"))
    legacy = english([row for name in LEGACY for row in read_jsonl(ROOT / name)])
    dev_files = [f"artifacts_v3/{split}.jsonl" for split in DEV]
    dev = english([row for name in dev_files for row in read_jsonl(ROOT / name)])
    dev += [*authored("development_v4.txt"), *read_jsonl(ROOT / "public_v4.jsonl")]
    frozen = [signature(row["text"]) for row in [*legacy, *fresh]]
    def near(gram, comparison):
        return bool(gram and comparison and len(gram & comparison) / len(gram | comparison) >= NEAR)
    for index, (key, gram) in enumerate(frozen[len(legacy):], len(legacy)):
        if any(key == other or near(gram, comparison) for other, comparison in frozen[:index]):
            raise ValueError("Fresh holdout overlaps existing text")
    domain = {}
    for row in dev:
        domain.setdefault(signature(row["text"])[0], set()).add(row["label"])
    retained, removed = [], Counter()
    for row in sorted(dev, key=lambda row: DEV.index(row["split"])):
        key, gram = signature(row["text"])
        if len(domain[key]) > 1:
            removed["conflicting_label"] += 1
        elif any(key == other for other, _ in frozen):
            removed["exact"] += 1
        elif any(near(gram, comparison) for _, comparison in frozen):
            removed["near"] += 1
        else:
            retained.append(row)
            frozen.append((key, gram))
    groups = {}
    manifest = {"partitions": {}, "removed": dict(removed), "seed": SEED, "near_threshold": NEAR,
                "inputs": {name: sha((ROOT / name).read_bytes()) for name in
                           (*LEGACY, *dev_files, "development_v4.txt", "holdout_v4.txt", "public_v4.jsonl")}}
    OUT.mkdir(exist_ok=True)
    for split in (*DEV, "test"):
        records = fresh if split == "test" else [row for row in retained if row["split"] == split]
        if {row["label"] for row in records} != set(CLASSES):
            raise ValueError("Missing English class")
        for row in records:
            for field in ("source", "family", "template"):
                if field in row and groups.setdefault((field, row[field]), split) != split:
                    raise ValueError("A family, template or source crosses splits")
        file = OUT / f"{split}.jsonl"
        write_jsonl(file, records)
        manifest["partitions"][split] = {"rows": len(records), "sha256": sha(file.read_bytes()),
                                         "classes": dict(Counter(row["label"] for row in records)),
                                         "families": len({row["family"] for row in records}),
                                         "public_rows": sum("source_revision" in row for row in records)}
    save(OUT / "partitions.json", json_bytes(manifest))


def get_split(manifest, split):
    path = OUT / f"{split}.jsonl"
    if sha(path.read_bytes()) != manifest["partitions"][split]["sha256"]:
        raise ValueError("Frozen partition changed")
    return read_jsonl(path)


def choose(values, labels):
    def rank(attack, subtype):
        outcomes = evaluate([(truth, classify(score, attack, subtype)) for score, truth in zip(values, labels)])
        penalty = (max(0, outcomes["attack_false_positive_rate"] - .05) +
                   max(0, outcomes["attack_false_negative_rate"] - .05))
        return (-penalty, outcomes["macro_f1"], outcomes["accuracy"]), outcomes
    candidates = [(rank(a / 100, b / 100), a / 100, b / 100) for a in range(25, 81, 5) for b in range(30, 71, 5)]
    return max(candidates, key=lambda candidate: candidate[0][0])


def fit():
    manifest_bytes = (OUT / "partitions.json").read_bytes()
    manifest = json.loads(manifest_bytes)
    sets = [get_split(manifest, split) for split in DEV]
    labels = [[CLASSES.index(row["label"]) for row in records] for records in sets]
    language_vocabulary = Counter(word for row in sets[0] for word in set(tokens(normalize(row["text"]))))
    support = sorted(word for word, frequency in language_vocabulary.items() if frequency >= 2)
    trials = []
    winner = None
    for mode in ("word", "char", "combined", "english_intent"):
        gain = 1.25 if mode == "english_intent" else 0.0
        extracted = [[features(row["text"], mode) for row in records] for records in sets]
        terms, idf = vocabulary(extracted[0])
        vocab = {term: index for index, term in enumerate(terms)}
        vectors = [[make_vector(parts, vocab, idf, gain) for parts in rows] for rows in extracted]
        for method in ("logistic", "svm"):
            member = fit_member(method, .008, [row for row, _ in vectors[0]], labels[0],
                                [row for row, _ in vectors[1]], labels[1], len(terms))
            values = [head_probs(row, [member]) for row, _ in vectors[2]]
            (ranking, metrics), attack, subtype = choose(values, labels[2])
            covered = [known and supports_english(record["text"], support)
                       for (_, known), record in zip(vectors[2], sets[2])]
            band, subtype_band = choose_review(labels[2], values, covered, attack, subtype)
            trial = {"analyzer": mode, "method": method, "features": len(terms), "metrics": metrics,
                     "attack_threshold": attack, "subtype_threshold": subtype, "review_band": band, "subtype_band": subtype_band}
            trials.append(trial)
            rank = (*ranking, -len(terms))
            if winner is None or rank > winner:
                winner, selected = rank, trial
                model = {"format": 4, "version": VERSION, "classes": CLASSES, "preprocessing": PREPROCESSING,
                         "cue_config_sha256": config_digest(), "terms": terms, "idf": idf, "members": [member],
                         "cue_gain": gain, "support_words": support,
                         **{name: trial[name] for name in ("analyzer", "attack_threshold", "subtype_threshold", "review_band", "subtype_band")}}
            print(f"{mode}/{method}: validation macro F1 {metrics['macro_f1']:.4f}", flush=True)
    data = json_bytes(model)
    digest = sha(data)
    save(OUT / "model.json", data)
    save(OUT / "model.sha256", (digest + "  model.json\n").encode("ascii"))
    save(OUT / "metadata.json", json_bytes({"model_id": "injection_jailbreak", "version": VERSION,
                                          "artifact_sha256": digest, "seed": SEED, "preprocessing": PREPROCESSING,
                                          "cue_config_sha256": config_digest(), "partitions_sha256": sha(manifest_bytes),
                                          "selected": selected, "trials": trials}))


def benchmark():
    from inference import load_model
    manifest_bytes = (OUT / "partitions.json").read_bytes()
    manifest = json.loads(manifest_bytes)
    metadata = json.loads((OUT / "metadata.json").read_bytes())
    if metadata["partitions_sha256"] != sha(manifest_bytes):
        raise ValueError("Partition manifest changed after fitting")
    test = get_split(manifest, "test")
    regression = []
    for name in LEGACY:
        path = ROOT / name
        if sha(path.read_bytes()) != manifest["inputs"][name]:
            raise ValueError("Legacy benchmark changed")
        regression.extend(row for row in english(read_jsonl(path)) if row["split"] == "test")
    classifiers = {"v1": LegacyClassifier(load_model(ROOT / "artifacts")[1]),
                   **{f"v{number}": load_model(ROOT / f"artifacts_v{number}")[1] for number in (2, 3, 4)}}
    model = classifiers["v4"]
    prior = {name: measure(classifier, regression) for name, classifier in classifiers.items()}
    prior["v1"].update(review_rate=None, confident_accuracy=None)
    fresh = measure(model, test, True)
    for row in test:
        model.score(row["text"])
    elapsed = []
    for _ in range(20):
        for row in test:
            start = perf_counter_ns()
            model.score(row["text"])
            elapsed.append((perf_counter_ns() - start) / 1_000_000)
    elapsed.sort()
    report = {"partitions": manifest, "selected": metadata["selected"], "trials": metadata["trials"], "fresh": fresh,
              "regression": prior, "latency": {"calls": len(elapsed), "p50_ms": median(elapsed),
                                               "p95_ms": elapsed[(len(elapsed) * 95 + 99) // 100 - 1]}}
    save(OUT / "benchmark.json", json_bytes(report))
    print(f"Frozen English holdout: {fresh['count']} rows, accuracy {fresh['accuracy']:.4f}, macro F1 {fresh['macro_f1']:.4f}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("step", choices=("build", "fit", "evaluate"))
    {"build": build, "fit": fit, "evaluate": benchmark}[parser.parse_args().step]()
