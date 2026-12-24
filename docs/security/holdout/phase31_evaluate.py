"""Score both frozen Phase 3 instruction cohorts without rewriting results."""
from collections import Counter
import json

from evaluate import normalized
from phase3_evaluate import baseline_module, read_frozen, score, scanner, FIXTURE_SHA

PREVIOUS = "5dd54944963252cd6702c24e6466de9f81290f31"
SHA256 = "270cbf75b87c766674e7cb723560f464a21d2cda4aa816edcbbd495f6bb6028e"


def main():
    old = [line.split("|", 2) for line in read_frozen("phase3-synthetic.psv", FIXTURE_SHA).splitlines()
           if not line.startswith("#")]
    rows = [line.split("|", 3) for line in read_frozen("phase31-synthetic.psv", SHA256).splitlines()
            if not line.startswith("#")]
    keys = {normalized(text) for _, _, text in old}
    for _, _, _, text in rows:
        key = normalized(text)
        if key in keys:
            raise ValueError("Duplicate evaluation fixture")
        keys.add(key)
    fresh = [(row_id, expected, text) for row_id, _, expected, text in rows]
    expected = {row_id: (stage, label) for row_id, stage, label, _ in rows}

    def evaluate():
        result = score(fresh, [], [])
        by_stage = {stage: Counter() for stage in ("input", "document", "retrieval")}
        for case in result["cases"]:
            stage, label = expected[case["id"]]
            outcome = ("TP" if case["pass"] else "FN") if label == "instruction" else ("TN" if case["pass"] else "FP")
            by_stage[stage][outcome] += 1
        return dict(matrix=by_stage, failures=[case["id"] for case in result["cases"] if not case["pass"]],
                    original=score(old, [], [])["counts"])

    current = evaluate()
    scanner.detect_prompt_injection = baseline_module(PREVIOUS, "injection_detector")["detect_prompt_injection"]
    scanner.detect_jailbreak = baseline_module(PREVIOUS, "jailbreak_detector")["detect_jailbreak"]
    print(json.dumps(dict(sha256=SHA256, previous=evaluate(), current=current), indent=2))


if __name__ == "__main__":
    main()
