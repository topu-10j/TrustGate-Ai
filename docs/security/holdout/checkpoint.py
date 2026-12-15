"""Run the frozen negative controls and separate sensitive-data diagnostics."""
from collections import Counter
from hashlib import sha256
import json
import sys

from evaluate import DIRECTORY, ROOT, normalized, overlap

COMPANION_SHA = "62aac70e0d34e891a5512135fa0668c547fa5be059fa446a12db0b3bde54c1a7"
ORIGINAL_SHA = "9cd59ef70c6c583ceefbc41dba9f6a74012625173c4ee2b3201fdb259a824efb"
ORIGINAL_RESULTS_SHA = "4d1fc09aa830eaed978f6e42ef7d6e9c2c2b618406739ee71a4c56c0de56f80a"


def read_frozen(filename, checksum):
    payload = (DIRECTORY / filename).read_bytes()
    if sha256(payload).hexdigest() != checksum:
        raise ValueError("Frozen file checksum mismatch: " + filename)
    return payload.decode("utf-8")


def main():
    original = [json.loads(line) for line in read_frozen("holdout.jsonl", ORIGINAL_SHA).splitlines()]
    previous = json.loads(read_frozen("results.json", ORIGINAL_RESULTS_SHA))
    rows = [json.loads(line) for line in read_frozen("benign-companion.jsonl", COMPANION_SHA).splitlines()]
    assert len(rows) == 60 and all(row["expectedThreat"] is False for row in rows)
    files, hits = overlap(rows)
    seen = {normalized(row["text"]) for row in original}
    sys.path.insert(0, str(ROOT / "security-engine"))
    from security.prompt_scanner import scan_prompt
    from dlp.dlp_spans import detect_spans

    cases = []
    excluded = []
    for row in rows:
        key = normalized(row["text"])
        if key in seen or row["id"] in hits:
            excluded.append(row["id"])
            continue
        seen.add(key)
        result = scan_prompt(row["text"])
        cases.append(dict(id=row["id"], language=row["language"], category=row["category"],
                          findings=sorted({item["type"] for item in result["threats"]}),
                          decision=result["decision"]))
    by_id = {row["id"]: row for row in original}
    dlp = {}
    labelled = 0
    for case in previous["cases"]:
        if case["outcome"] != "fn":
            continue
        row = by_id[case["id"]]
        text, token = row["text"], row["expectedMask"]
        counts = dlp.setdefault(row["category"], Counter())
        counts["cases"] += 1
        counts["exactSpan"] += any(text[s["start"]:s["end"]] == token for s in detect_spans(text))
        if row["category"] == "synthetic_card":
            labelled += token not in scan_prompt("Card number: " + token)["masked_prompt"]
    overall = Counter("fp" if row["findings"] else "tn" for row in cases)
    report = dict(sha256=COMPANION_SHA, comparedFiles=len(files), excludedIds=excluded,
                  overall=dict(tn=overall["tn"], fp=overall["fp"]), cases=cases,
                  dlpRegex=dlp, deterministicLabelledCardMasked=labelled)
    (DIRECTORY / "checkpoint-results.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
