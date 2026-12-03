import csv

import pytest

from dlp_dataset import DEFAULT_DATASET, load_dataset, split_dataset


def write_dataset(path, rows):
    with path.open("w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(["text", "label"])
        writer.writerows(rows)


def test_current_dataset_is_audited_without_exposing_example_text() -> None:
    audit = load_dataset(DEFAULT_DATASET)

    assert audit.row_count == 3
    assert len(audit.examples) == 3
    assert audit.class_counts == {1: 2, 0: 1}
    assert audit.duplicate_rows == ()

    with pytest.raises(ValueError, match="three unique examples per label"):
        split_dataset(audit)


def test_split_is_deterministic_and_each_label_appears_in_each_partition(tmp_path) -> None:
    path = tmp_path / "balanced.csv"
    write_dataset(
        path,
        [(f"sample {label}-{index}", label) for label in (0, 1) for index in range(3)],
    )
    audit = load_dataset(path)

    first = split_dataset(audit, seed=7)
    second = split_dataset(audit, seed=7)

    assert first == second
    for partition in (first.train, first.validation, first.test):
        assert {example.label for example in partition} == {0, 1}
    normalized_partitions = [
        {example.text.casefold() for example in partition}
        for partition in (first.train, first.validation, first.test)
    ]
    assert not normalized_partitions[0] & normalized_partitions[1]
    assert not normalized_partitions[0] & normalized_partitions[2]
    assert not normalized_partitions[1] & normalized_partitions[2]


def test_duplicate_text_is_reported_and_cannot_leak_across_splits(tmp_path) -> None:
    path = tmp_path / "duplicates.csv"
    write_dataset(
        path,
        [
            ("same example", 0),
            ("same   example", 0),
            ("negative two", 0),
            ("negative three", 0),
            ("positive one", 1),
            ("positive two", 1),
            ("positive three", 1),
        ],
    )
    audit = load_dataset(path)

    assert audit.duplicate_rows == (3,)
    with pytest.raises(ValueError, match="duplicate normalized text"):
        split_dataset(audit)


def test_conflicting_duplicate_labels_are_reported(tmp_path) -> None:
    path = tmp_path / "conflicting.csv"
    write_dataset(
        path,
        [
            ("same example", 0),
            ("same example", 1),
            ("negative two", 0),
            ("negative three", 0),
            ("positive two", 1),
            ("positive three", 1),
        ],
    )
    audit = load_dataset(path)

    assert audit.conflicting_duplicate_rows == (3,)
    with pytest.raises(ValueError, match="duplicate text with conflicting labels"):
        split_dataset(audit)


@pytest.mark.parametrize(
    ("rows", "message"),
    [
        ([("text", "2")], "invalid label"),
        ([("", "1")], "empty text"),
    ],
)
def test_dataset_rejects_empty_text_and_unknown_labels(tmp_path, rows, message) -> None:
    path = tmp_path / "invalid.csv"
    write_dataset(path, rows)

    with pytest.raises(ValueError, match=message):
        load_dataset(path)


def test_dataset_requires_expected_columns(tmp_path) -> None:
    path = tmp_path / "wrong-columns.csv"
    path.write_text("prompt,class\nhello,0\n", encoding="utf-8")

    with pytest.raises(ValueError, match="exactly text and label columns"):
        load_dataset(path)


def test_dataset_rejects_rows_with_extra_columns(tmp_path) -> None:
    path = tmp_path / "extra-cell.csv"
    path.write_text("text,label\nhello,0,unexpected\n", encoding="utf-8")

    with pytest.raises(ValueError, match="invalid shape"):
        load_dataset(path)


@pytest.mark.parametrize(
    "fractions",
    [
        (0.8, 0.2),
        (0.8, 0.2, 0.2),
        (0, 0.5, 0.5),
        (float("nan"), 0.5, 0.5),
        (True, 0, 0),
    ],
)
def test_split_rejects_invalid_fractions(tmp_path, fractions) -> None:
    path = tmp_path / "balanced.csv"
    write_dataset(
        path,
        [(f"sample {label}-{index}", label) for label in (0, 1) for index in range(3)],
    )
    audit = load_dataset(path)

    with pytest.raises(ValueError, match="fractions"):
        split_dataset(audit, fractions=fractions)
