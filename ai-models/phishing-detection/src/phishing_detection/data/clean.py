"""Text normalization and deduplication for phishing dataset."""

from __future__ import annotations

import unicodedata


def normalize_text(text: str) -> str:
    cleaned = unicodedata.normalize("NFC", text).replace("\x00", "").replace("\r", " ")
    return " ".join(cleaned.split()).strip()


def clean_and_deduplicate(records: list[dict[str, object]]) -> tuple[list[dict[str, object]], int]:
    seen: set[str] = set()
    cleaned: list[dict[str, object]] = []
    duplicates = 0
    for rec in records:
        norm = normalize_text(str(rec["text"]))
        if not norm or len(norm) > 1000:
            continue
        key = norm.lower()
        if key in seen:
            duplicates += 1
            continue
        seen.add(key)
        updated = dict(rec)
        updated["text"] = norm
        cleaned.append(updated)
    return cleaned, duplicates
