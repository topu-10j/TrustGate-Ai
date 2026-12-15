"""Validate, audit, and deterministically split the local DLP CSV dataset."""

import argparse
import csv
import json
import math
import random
import unicodedata
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence


DEFAULT_DATASET = Path(__file__).parent / "datasets" / "dlp_dataset.csv"


@dataclass(frozen=True)
class Example:
    text: str
    label: int


@dataclass(frozen=True)
class DatasetAudit:
    examples: tuple[Example, ...]
    row_count: int
    duplicate_rows: tuple[int, ...]
    conflicting_duplicate_rows: tuple[int, ...]

    @property
    def class_counts(self) -> dict[int, int]:
        return dict(Counter(example.label for example in self.examples))


@dataclass(frozen=True)
class DatasetSplit:
    train: tuple[Example, ...]
    validation: tuple[Example, ...]
    test: tuple[Example, ...]


def load_dataset(path: Path = DEFAULT_DATASET) -> DatasetAudit:
    examples: list[Example] = []
    seen: dict[str, int] = {}
    duplicate_rows: list[int] = []
    conflicting_rows: list[int] = []
    row_count = 0

    with path.open(encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        if reader.fieldnames != ["text", "label"]:
            raise ValueError("dataset must contain exactly text and label columns")

        for line_number, row in enumerate(reader, start=2):
            row_count += 1
            if None in row or row.get("text") is None or row.get("label") is None:
                raise ValueError(f"dataset row {line_number} has an invalid shape")
            text = (row.get("text") or "").strip()
            label_value = (row.get("label") or "").strip()
            if not text:
                raise ValueError(f"dataset row {line_number} has empty text")
            if label_value not in {"0", "1"}:
                raise ValueError(f"dataset row {line_number} has an invalid label")

            label = int(label_value)
            normalized = " ".join(
                unicodedata.normalize("NFKC", text).casefold().split()
            )
            previous_label = seen.get(normalized)
            if previous_label is not None:
                duplicate_rows.append(line_number)
                if previous_label != label:
                    conflicting_rows.append(line_number)
                continue

            seen[normalized] = label
            examples.append(Example(text=text, label=label))

    return DatasetAudit(
        examples=tuple(examples),
        row_count=row_count,
        duplicate_rows=tuple(duplicate_rows),
        conflicting_duplicate_rows=tuple(conflicting_rows),
    )


def _allocate_class_counts(
    size: int, fractions: tuple[float, float, float]
) -> tuple[int, int, int]:
    remaining = size - 3
    exact = [remaining * fraction for fraction in fractions]
    additional = [int(value) for value in exact]
    remainder = remaining - sum(additional)
    order = sorted(
        range(len(fractions)),
        key=lambda index: (-(exact[index] - additional[index]), index),
    )
    for index in order[:remainder]:
        additional[index] += 1
    return tuple(value + 1 for value in additional)


def split_dataset(
    audit: DatasetAudit,
    *,
    seed: int = 0,
    fractions: Sequence[float] = (0.6, 0.2, 0.2),
) -> DatasetSplit:
    if len(fractions) != 3 or any(
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not math.isfinite(value)
        or value <= 0
        for value in fractions
    ):
        raise ValueError("fractions must contain three positive values")
    fractions = tuple(float(value) for value in fractions)
    if not math.isclose(sum(fractions), 1.0, rel_tol=0.0, abs_tol=1e-9):
        raise ValueError("fractions must sum to 1")
    if audit.conflicting_duplicate_rows:
        raise ValueError("duplicate text with conflicting labels must be resolved")
    if audit.duplicate_rows:
        raise ValueError("duplicate normalized text must be resolved before splitting")

    counts = audit.class_counts
    if set(counts) != {0, 1} or any(counts[label] < 3 for label in (0, 1)):
        raise ValueError(
            "at least three unique examples per label are required to place "
            "each label in train, validation, and test"
        )

    rng = random.Random(seed)
    parts: list[list[Example]] = [[], [], []]
    for label in (0, 1):
        examples = [item for item in audit.examples if item.label == label]
        rng.shuffle(examples)
        sizes = _allocate_class_counts(len(examples), tuple(fractions))
        first = sizes[0]
        second = first + sizes[1]
        parts[0].extend(examples[:first])
        parts[1].extend(examples[first:second])
        parts[2].extend(examples[second:])

    return DatasetSplit(
        train=tuple(parts[0]),
        validation=tuple(parts[1]),
        test=tuple(parts[2]),
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    args = parser.parse_args()

    try:
        audit = load_dataset(args.dataset)
    except (OSError, ValueError) as error:
        print(json.dumps({"error": str(error)}))
        return 2

    class_counts = {str(label): count for label, count in sorted(audit.class_counts.items())}
    split_ready = not audit.duplicate_rows and all(
        audit.class_counts.get(label, 0) >= 3 for label in (0, 1)
    ) and set(audit.class_counts) == {0, 1}
    summary = {
        "rows": audit.row_count,
        "unique_examples": len(audit.examples),
        "class_counts": class_counts,
        "duplicate_rows": len(audit.duplicate_rows),
        "conflicting_duplicate_rows": len(audit.conflicting_duplicate_rows),
        "train_validation_test_split_ready": split_ready,
    }
    if not split_ready:
        summary["limitation"] = (
            "Need at least three unique examples per label and no duplicate "
            "normalized text before stratified holdout splitting."
        )
    print(json.dumps(summary, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
