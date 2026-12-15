"""Deduplication and consistency cleaning for behavioral windows."""

from __future__ import annotations


def clean_and_deduplicate(records: list[dict[str, object]]) -> tuple[list[dict[str, object]], int]:
    seen: set[tuple[str, int, int, int, int, int]] = set()
    cleaned: list[dict[str, object]] = []
    duplicates = 0
    for rec in records:
        key = (
            str(rec["session_group_id"]),
            int(rec["requests_5m"]),
            int(rec["failed_logins_5m"]),
            int(rec["denied_requests_5m"]),
            int(rec["documents_accessed_5m"]),
            int(rec["label"]),
        )
        if key in seen:
            duplicates += 1
            continue
        seen.add(key)
        cleaned.append(dict(rec))
    return cleaned, duplicates
