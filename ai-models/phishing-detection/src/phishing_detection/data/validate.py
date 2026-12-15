"""Schema and record validation for phishing dataset pipelines."""

from __future__ import annotations

from typing import Iterable


def validate_record(record: dict[str, object], max_len: int = 1000) -> tuple[bool, str]:
    if not isinstance(record, dict):
        return False, "record must be a dict"
    text = record.get("text")
    if not isinstance(text, str) or not text.strip():
        return False, "text must be a non-empty string"
    if len(text) > max_len:
        return False, f"text exceeds max length {max_len}"
    label = record.get("label")
    if label not in (0, 1) or isinstance(label, bool):
        return False, "label must be integer 0 or 1"
    domain_group = record.get("domain_group")
    if not isinstance(domain_group, str) or not domain_group.strip():
        return False, "domain_group must be a non-empty string"
    return True, ""


def filter_valid_records(records: Iterable[dict[str, object]], max_len: int = 1000) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    valid: list[dict[str, object]] = []
    rejected: list[dict[str, object]] = []
    for rec in records:
        ok, reason = validate_record(rec, max_len=max_len)
        if ok:
            valid.append(rec)
        else:
            rejected.append({"record": rec, "reason": reason})
    return valid, rejected
