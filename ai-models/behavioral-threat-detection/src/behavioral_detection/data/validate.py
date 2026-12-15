"""Validation of behavioral telemetry ranges and types."""

from __future__ import annotations

from typing import Iterable

REQUIRED_INT_FIELDS = (
    "requests_5m",
    "failed_logins_5m",
    "denied_requests_5m",
    "documents_accessed_5m",
)


def validate_record(record: dict[str, object]) -> tuple[bool, str]:
    if not isinstance(record, dict):
        return False, "record must be a dict"
    for field in REQUIRED_INT_FIELDS:
        val = record.get(field)
        if isinstance(val, bool) or not isinstance(val, int) or val < 0:
            return False, f"{field} must be a non-negative integer"
    if record.get("label") not in (0, 1) or isinstance(record.get("label"), bool):
        return False, "label must be 0 or 1"
    group = record.get("session_group_id")
    if not isinstance(group, str) or not group.strip():
        return False, "session_group_id must be non-empty string"
    return True, ""


def filter_valid_records(records: Iterable[dict[str, object]]) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    valid: list[dict[str, object]] = []
    rejected: list[dict[str, object]] = []
    for rec in records:
        ok, reason = validate_record(rec)
        if ok:
            valid.append(rec)
        else:
            rejected.append({"record": rec, "reason": reason})
    return valid, rejected
