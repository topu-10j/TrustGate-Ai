"""Explicit labeling policy verification for behavioral records."""

from __future__ import annotations


def audit_labels(records: list[dict[str, object]]) -> dict[str, int]:
    summary = {"normal": 0, "anomalous": 0}
    for rec in records:
        if int(rec["label"]) == 1:
            summary["anomalous"] += 1
        else:
            summary["normal"] += 1
    return summary
