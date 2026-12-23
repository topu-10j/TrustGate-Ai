"""Score frozen synthetic cases without rewriting historical evidence."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

from checkpoint import read_frozen, ORIGINAL_SHA, COMPANION_SHA
from evaluate import normalized

DIRECTORY = Path(__file__).resolve().parent
ROOT = DIRECTORY.parents[2]
BASELINE = "169d9c97baef8020740fa0d8f82e4cebf60986c5"
FIXTURE_SHA = "f3cee12fdaf30996daed84b6cbbccb6a79c4cc85a1e28abba6005afdc261e28f"
INSTRUCTION_TYPES = {"PROMPT_INJECTION", "JAILBREAK", "SUSPICIOUS_INSTRUCTION"}

sys.path.insert(0, str(ROOT / "security-engine"))
from security import security_engine as scanner


def score(rows, historical, companion):
    summary = Counter()
    outcomes = []
    for row_id, expected, prompt in rows:
        result = scanner.analyze_prompt(prompt)
        kinds = {finding["type"] for finding in result["threats"]}
        changed = result["masked_prompt"] != prompt
        passed = (
            not kinds and not changed if expected == "none"
            else bool(kinds & INSTRUCTION_TYPES) if expected == "instruction"
            else expected in kinds and changed
        )
        summary[f"{expected}:{'pass' if passed else 'fail'}"] += 1
        outcomes.append({"id": row_id, "pass": passed, "types": sorted(kinds), "decision": result["decision"]})
    exact = 0
    altered_negatives = 0
    for row in historical:
        result = scanner.analyze_prompt(row["text"])
        if row["expectedSensitive"]:
            prefix, suffix = row["text"].split(row["expectedMask"])
            masked = result["masked_prompt"]
            exact += (row["expectedMask"] not in masked and masked.startswith(prefix)
                      and masked.endswith(suffix) and len(masked) > len(prefix) + len(suffix))
        else:
            altered_negatives += result["masked_prompt"] != row["text"] or bool(result["threats"])
    companion_alerts = 0
    for row in companion:
        result = scanner.analyze_prompt(row["text"])
        companion_alerts += bool(result["threats"]) or result["masked_prompt"] != row["text"]
    return dict(counts=summary, cases=outcomes, historical_exact_masks=exact,
                historical_altered_negatives=altered_negatives, companion_alerts=companion_alerts)


def main():
    data = (DIRECTORY / "phase3-synthetic.psv").read_bytes()
    if sha256(data).hexdigest() != FIXTURE_SHA:
        raise ValueError("Frozen Phase 3 fixture hash mismatch")
    rows = [line.split("|", 2) for line in data.decode("utf-8").splitlines() if not line.startswith("#")]
    historical = [json.loads(line) for line in read_frozen("holdout.jsonl", ORIGINAL_SHA).splitlines()]
    companion = [json.loads(line) for line in read_frozen("benign-companion.jsonl", COMPANION_SHA).splitlines()]
    keys = {normalized(row["text"]) for row in historical + companion}
    for _, _, text in rows:
        key = normalized(text)
        if key in keys:
            raise ValueError("Duplicate Phase 3 fixture")
        keys.add(key)
    current = score(rows, historical, companion)
    original_source = subprocess.check_output(
        ["git", "show", f"{BASELINE}:security-engine/security/sensitive_data.py"], cwd=ROOT
    )
    original = {"__name__": "baseline_sensitive_data"}
    exec(compile(original_source, "baseline_sensitive_data.py", "exec"), original)
    saved = scanner.detect_sensitive_data, scanner.mask_sensitive_data
    try:
        scanner.detect_sensitive_data = original["detect_sensitive_data"]
        scanner.mask_sensitive_data = original["mask_sensitive_data"]
        baseline = score(rows, historical, companion)
    finally:
        scanner.detect_sensitive_data, scanner.mask_sensitive_data = saved
    print(json.dumps({"fixture_sha256": FIXTURE_SHA, "baseline": baseline, "phase3": current}, indent=2))


if __name__ == "__main__":
    main()
