"""Unicode normalization used only for heuristic threat-pattern matching."""

import unicodedata


def normalize_for_detection(text: str) -> str:
    compatibility_normalized = unicodedata.normalize("NFKC", text)
    return "".join(
        character
        for character in compatibility_normalized
        if unicodedata.category(character) != "Cf"
    )
