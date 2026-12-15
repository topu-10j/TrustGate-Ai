"""Normalization variants used only for heuristic threat-pattern matching."""

import base64
import binascii
import re
import unicodedata

_BASE64_TOKEN = re.compile(
    r"(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{20,}={0,2}(?![A-Za-z0-9+/=])"
)
_LEET_TRANSLATION = str.maketrans(
    {"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s"}
)


def normalize_for_detection(text: str) -> str:
    compatibility_normalized = unicodedata.normalize("NFKC", text)
    return "".join(
        character
        for character in compatibility_normalized
        if unicodedata.category(character) != "Cf"
    )


def spaced_phrase_pattern(phrase: str) -> re.Pattern[str]:
    """Compile a known phrase with optional whitespace between its letters."""
    compact = "".join(
        character for character in phrase if character.isascii() and character.isalpha()
    )
    return re.compile(
        r"(?<![A-Za-z])"
        + r"\s*".join(re.escape(character) for character in compact)
        + r"(?![A-Za-z])",
        re.IGNORECASE,
    )


def _decoded_base64_variant(text: str) -> str:
    def decode(match: re.Match[str]) -> str:
        token = match.group()
        if len(token) > 4096:
            return token
        padded = token + "=" * (-len(token) % 4)
        try:
            decoded = base64.b64decode(padded, validate=True).decode("utf-8")
        except (binascii.Error, UnicodeDecodeError, ValueError):
            return token
        if not decoded or not any(character.isalpha() for character in decoded):
            return token
        return decoded

    return _BASE64_TOKEN.sub(decode, text)


def detection_variants(text: str) -> tuple[str, ...]:
    """Return bounded text variants without exposing transformed text."""
    normalized = normalize_for_detection(text)
    variants = [
        text,
        normalized,
        normalized.translate(_LEET_TRANSLATION),
        _decoded_base64_variant(normalized),
    ]
    return tuple(dict.fromkeys(variants))
