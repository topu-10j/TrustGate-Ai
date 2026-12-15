"""Score the frozen synthetic holdout with the approved deterministic scanner."""
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
import csv
import json
import re
import subprocess
import sys
import unicodedata

DIRECTORY = Path(__file__).resolve().parent
ROOT = DIRECTORY.parents[2]
EXPECTED_DIGEST = "9cd59ef70c6c583ceefbc41dba9f6a74012625173c4ee2b3201fdb259a824efb"


def normalized(value):
    value = unicodedata.normalize("NFKC", value).casefold()
    return " ".join("".join(" " if unicodedata.category(c)[0] in "PS" else c for c in value).split())


def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from strings(item)


def dataset_values(path):
    with path.open(encoding="utf-8-sig", newline="") as data:
        if path.suffix == ".jsonl":
            for line in data:
                if line.strip():
                    yield from strings(json.loads(line))
        elif path.suffix == ".csv":
            for row in csv.reader(data):
                yield from row
        else:
            for line in data:
                yield line.strip()
                yield from (part.strip() for part in re.split(r"[\t|]", line))


def overlap(rows):
    tracked = subprocess.check_output(
        ["git", "ls-files", "-z", "security-engine", "ai-models"], cwd=ROOT
    ).decode().split("\0")
    inputs = {normalized(row["text"]): row["id"] for row in rows}
    files = [
        Path(name) for name in tracked
        if Path(name).suffix in {".jsonl", ".csv"}
        or (name.startswith("security-engine/member01_model/") and Path(name).suffix == ".txt"
            and not Path(name).name.startswith(("LICENSE", "requirements")))
    ]
    matches = defaultdict(set)
    for path in files:
        for value in dataset_values(ROOT / path):
            if matched := inputs.get(normalized(value)):
                matches[matched].add(path.as_posix())
    return [path.as_posix() for path in files], {key: sorted(value) for key, value in sorted(matches.items())}


def divide(numerator, denominator):
    return round(numerator / denominator, 6) if denominator else None


def summary(rows):
    counts = Counter(row["outcome"] for row in rows)
    tp, tn, fp, fn = (counts[key] for key in ("tp", "tn", "fp", "fn"))
    return dict(tp=tp, tn=tn, fp=fp, fn=fn, accuracy=divide(tp + tn, len(rows)),
                precision=divide(tp, tp + fp), recall=divide(tp, tp + fn),
                f1=divide(2 * tp, 2 * tp + fp + fn), fpr=divide(fp, fp + tn),
                fnr=divide(fn, fn + tp),
                decisions=dict(Counter(row["decision"] for row in rows)),
                masking_pass=sum(row["maskingPass"] for row in rows),
                positives_with_sensitive_finding=sum(row["sensitiveFinding"] and row["outcome"] in ("tp", "fn") for row in rows))


def main():
    frozen = (DIRECTORY / "holdout.jsonl").read_bytes()
    digest = sha256(frozen).hexdigest()
    if digest != EXPECTED_DIGEST:
        raise ValueError("Frozen dataset checksum mismatch")
    rows = [json.loads(line) for line in frozen.decode("utf-8").splitlines()]
    if len({row["id"] for row in rows}) != len(rows):
        raise ValueError("Duplicate row ID")
    unique = {}
    duplicate_ids = []
    for row in rows:
        key = normalized(row["text"])
        if key in unique:
            duplicate_ids.append(row["id"])
        else:
            unique[key] = row
    files, overlaps = overlap(unique.values())
    sys.path.insert(0, str(ROOT / "security-engine"))
    from security.prompt_scanner import scan_prompt

    results = []
    for row in unique.values():
        if row["id"] in overlaps:
            continue
        original = row["text"]
        result = scan_prompt(original)
        threats = sorted({threat["type"] for threat in result["threats"]})
        masked = result["masked_prompt"]
        if row["expectedSensitive"]:
            prefix, suffix = original.split(row["expectedMask"])
            replacement_end = len(masked) - len(suffix)
            masking = (row["expectedMask"] not in masked and masked.startswith(prefix)
                       and masked.endswith(suffix) and replacement_end > len(prefix))
            outcome = "tp" if threats else "fn"
        else:
            masking = masked == original
            outcome = "fp" if threats else "tn"
        results.append(dict(id=row["id"], language=row["language"], category=row["category"],
                            outcome=outcome, decision=result["decision"], threats=threats,
                            maskingPass=masking, sensitiveFinding=any(
                                threat in {"API_KEY", "PASSWORD", "EMAIL", "PHONE", "OTHER_SENSITIVE_DATA"} for threat in threats)))
    output = dict(sha256=digest, frozenRows=len(rows), scoredRows=len(results),
                  duplicateIds=duplicate_ids, overlaps=overlaps, comparedFiles=files,
                  overall=summary(results),
                  byLanguage={name: summary([row for row in results if row["language"] == name])
                              for name in sorted({row["language"] for row in results})},
                  byCategory={name: summary([row for row in results if row["category"] == name])
                              for name in sorted({row["category"] for row in results})},
                  cases=results)
    (DIRECTORY / "results.json").write_text(json.dumps(output, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
