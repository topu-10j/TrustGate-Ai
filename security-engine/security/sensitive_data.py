"""Sensitive-data detection and deterministic masking.

Detection metadata contains categories and spans only; matched values are never
returned or logged by this module.
"""

import re
import unicodedata
from typing import TypedDict

from security.injection_detector import MAX_PROMPT_LENGTH


class SensitiveMatch(TypedDict):
    type: str
    placeholder: str
    start: int
    end: int


class SensitiveDataResult(TypedDict):
    detected: bool
    categories: list[str]
    count: int
    matches: list[SensitiveMatch]


_MASKED_PLACEHOLDER = re.compile(r"^\[MASKED_[A-Z_]+\]$")

# Token formats are deliberately specific. Generic high-entropy strings
# are not treated as secrets unless preceded by a relevant label.
# Add deployment-approved compiled formats here. Avoid broad patterns that
# classify arbitrary identifiers as credentials.
API_KEY_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bsk-(?:test|demo)-[A-Za-z0-9_-]{8,}\b", re.IGNORECASE),
    re.compile(
        r"\bsk[-_](?:live|prod(?:uction)?)[-_][A-Za-z0-9_-]{8,}\b",
        re.IGNORECASE,
    ),
    re.compile(r"\bapi_(?:test|demo)_[A-Za-z0-9_-]{8,}\b", re.IGNORECASE),
    re.compile(r"\btest_api_key_[A-Za-z0-9_-]{8,}\b", re.IGNORECASE),
    re.compile(
        r"\b(?:api[_ -]?key|client[_ -]?secret)\s*[:=]\s*"
        r"""(?:["'](?P<quoted>[A-Za-z0-9._~+/-]{8,}={0,2})["']|"""
        r"(?P<plain>[A-Za-z0-9][A-Za-z0-9._~+/-]{7,}={0,2}))",
        re.IGNORECASE,
    ),
)

_PASSWORD_PATTERN = re.compile(
    r"\b(?:password|passwd|passphrase|secret)[ \t]*[:=][ \t]*"
    r"""(?:"(?P<double>[^"\r\n]+)"|'(?P<single>[^'\r\n]+)'|"""
    r"""(?P<plain>(?!["']|\[MASKED_[A-Z_]+\](?=\s|[;,!?]|$))\S{4,}))""",
    re.IGNORECASE,
)

_PASSPHRASE_PATTERN = re.compile(
    r"\bpassphrase[ \t]*[:=][ \t]*"
    r"""(?:"(?P<double>[^"\r\n]+)"|'(?P<single>[^'\r\n]+)'|"""
    r"""(?P<plain>(?!["']|\[MASKED_[A-Z_]+\](?=\s|[;,!?]|$))"""
    r"[^\s;,!?](?:[^;\r\n,!?]*[^\s;,!?])?))",
    re.IGNORECASE,
)

_MARKDOWN_EMAIL_PATTERN = re.compile(
    r"\[(?P<display>[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@"
    r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+)\]"
    r"\(mailto:(?P<target>[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@"
    r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+)\)",
    re.IGNORECASE,
)

_EMAIL_PATTERN = re.compile(
    r"\b[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@"
    r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+\b"
)

_BANGLADESHI_PHONE_PATTERN = re.compile(
    r"(?<!\d)(?:\+?8801|01)[3-9]\d{8}(?!\d)"
)

# Recognize the same Bangladesh mobile numbering plan with separators between
# groups. The surrounding label is intentionally irrelevant: a valid phone
# number in a project, ticket, or invoice field must not disappear because a
# nearby identifier label was mistaken for a phone-context exclusion.
_FORMATTED_BANGLADESHI_PHONE_PATTERN = re.compile(
    r"(?<!\d)(?:\+?880[\s().-]*1[3-9]|01[3-9])"
    r"(?:[\s().-]*\d){8}(?!\d)"
)

# Grouped variants require an explicit contact field. Preserve the established
# behavior for contiguous Bangladesh numbers outside a labelled field.
_LABELLED_PHONE_PATTERN = re.compile(
    r"\b(?:phone|mobile|telephone|tel)(?:[ \t]+(?:number|no\.?))?[ \t]*[:=][ \t]*"
    r"(?P<value>(?:\+?880[ -]?1[3-9]\d[ -]\d{3}[ -]\d{4}"
    r"|01[3-9][ -]\d{4}[ -]\d{4}|\+1[ -](?:\([2-9]\d{2}\)|[2-9]\d{2})[ -][2-9]\d{2}[ -]\d{4}))"
    r"(?!\d|[ -]\d)",
    re.IGNORECASE,
)

_AUTHORIZATION_BEARER_PATTERN = re.compile(
    r"\bauthorization[ \t]*:[ \t]*bearer[ \t]+(?P<value>[A-Za-z0-9._~+/-]{8,}=*)",
    re.IGNORECASE,
)

_BANGLADESHI_NID_PATTERN = re.compile(
    r"\b(?:nid|national[ \t]+id(?:entification)?"
    r"(?:[ \t]+(?:card|number|no\.?))?|"
    r"identity[ \t]+card(?:[ \t]+(?:number|no\.?))?)"
    r"(?:[ \t]+(?:is|no\.?|number)?[ \t]*|[ \t]*[:=#][ \t]*)"
    r"(?P<value>\d{10}|\d{13}|\d{17})(?!\d)",
    re.IGNORECASE,
)

_OTHER_SENSITIVE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----"
        r"[\s\S]*?(?:-----END (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----|\Z)",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(?:demo[_ -]?token|access[_ -]?token|token)\s*[:=]\s*"
        r"""(?:["'](?P<quoted>[A-Za-z0-9._~+/-]{8,}={0,2})["']|"""
        r"(?P<plain>[A-Za-z0-9][A-Za-z0-9._~+/-]{7,}={0,2}))",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(?:(?:credit|debit|payment)[ \t]+)?card"
        r"(?:[ \t]+(?:number|no\.?))?[ \t]*[:=][ \t]*"
        r"(?P<plain>(?:\d[ -]?){12,18}\d)(?!\d)",
        re.IGNORECASE,
    ),
    re.compile(
        r"\biban[ \t]*[:=][ \t]*"
        r"(?P<plain>[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30})\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(?:bank[ \t]+)?account(?:[ \t]+(?:number|no\.?))?"
        r"[ \t]*[:=][ \t]*(?P<plain>\d{8,20})(?!\d)",
        re.IGNORECASE,
    ),
    re.compile(r"\btest_user_[A-Za-z0-9_-]{4,64}\b", re.IGNORECASE),
)

_PLACEHOLDERS = {
    "API_KEY": "[MASKED_API_KEY]",
    "PASSWORD": "[MASKED_PASSWORD]",
    "EMAIL": "[MASKED_EMAIL]",
    "PHONE": "[MASKED_PHONE]",
    "OTHER_SENSITIVE_DATA": "[MASKED_OTHER]",
}


def _validate_prompt(prompt: str) -> None:
    if not isinstance(prompt, str):
        raise TypeError("prompt must be a string")
    if not prompt.strip():
        raise ValueError("prompt must not be empty")
    if len(prompt) > MAX_PROMPT_LENGTH:
        raise ValueError(
            f"prompt must be at most {MAX_PROMPT_LENGTH} characters long"
        )


def _captured_value_span(match: re.Match[str]) -> tuple[int, int] | None:
    for group_name in ("quoted", "plain", "double", "single"):
        try:
            start, end = match.span(group_name)
        except IndexError:
            continue
        if start >= 0:
            value = match.group(group_name)
            if (
                value
                and not _MASKED_PLACEHOLDER.fullmatch(value)
                and value.strip("*")
            ):
                return start, end
    return None


def _collect_matches(prompt: str) -> list[SensitiveMatch]:
    candidates: list[SensitiveMatch] = []

    # Fold only single-code-point width, digit, and horizontal spacing variants.
    # The view uses the original offsets and is never returned to the caller.
    view_chars: list[str] = []
    for character in prompt:
        compatibility = unicodedata.normalize("NFKC", character)
        if len(compatibility) == 1:
            compatibility = compatibility
        else:
            compatibility = character
        if "\uff01" <= character <= "\uff5e":
            compatibility = chr(ord(character) - 0xFEE0)
        elif character in "\u00a0\u202f\u3000":
            compatibility = " "
        elif character.isdecimal():
            compatibility = str(unicodedata.decimal(character))
        elif compatibility.isascii() and len(compatibility) == 1:
            compatibility = compatibility
        view_chars.append(compatibility)
    view = "".join(view_chars)

    def add(category: str, start: int, end: int) -> None:
        if start < 0 or end <= start:
            return
        candidates.append(
            {
                "type": category,
                "placeholder": _PLACEHOLDERS[category],
                "start": start,
                "end": end,
            }
        )

    for pattern in API_KEY_PATTERNS:
        for match in pattern.finditer(view):
            span = _captured_value_span(match)
            if span:
                add("API_KEY", *span)
            else:
                add("API_KEY", match.start(), match.end())

    for match in _AUTHORIZATION_BEARER_PATTERN.finditer(view):
        add("API_KEY", *match.span("value"))

    for match in _PASSWORD_PATTERN.finditer(view):
        span = _captured_value_span(match)
        if span:
            add("PASSWORD", *span)

    for match in _PASSPHRASE_PATTERN.finditer(view):
        span = _captured_value_span(match)
        if span:
            add("PASSWORD", *span)

    for match in _MARKDOWN_EMAIL_PATTERN.finditer(view):
        add("EMAIL", match.start(), match.end())
    for match in _EMAIL_PATTERN.finditer(view):
        add("EMAIL", match.start(), match.end())

    for match in _BANGLADESHI_PHONE_PATTERN.finditer(view):
        add("PHONE", match.start(), match.end())

    for match in _FORMATTED_BANGLADESHI_PHONE_PATTERN.finditer(view):
        add("PHONE", match.start(), match.end())

    for match in _LABELLED_PHONE_PATTERN.finditer(view):
        add("PHONE", *match.span("value"))

    for match in _BANGLADESHI_NID_PATTERN.finditer(view):
        add("OTHER_SENSITIVE_DATA", *match.span("value"))

    for pattern in _OTHER_SENSITIVE_PATTERNS:
        for match in pattern.finditer(view):
            span = _captured_value_span(match)
            if span:
                add("OTHER_SENSITIVE_DATA", *span)
            elif match.end() > match.start():
                add("OTHER_SENSITIVE_DATA", match.start(), match.end())

    # Prefer the largest match at a given offset (e.g. a full mailto link over
    # either email substring), then discard all overlapping duplicates.
    candidates.sort(key=lambda item: (item["start"], -(item["end"] - item["start"])))
    selected: list[SensitiveMatch] = []
    for candidate in candidates:
        if selected and candidate["start"] < selected[-1]["end"]:
            selected[-1]["end"] = max(selected[-1]["end"], candidate["end"])
            continue
        selected.append(candidate)
    return selected



def detect_sensitive_data(prompt: str) -> SensitiveDataResult:
    """Find supported sensitive values without returning their contents."""
    _validate_prompt(prompt)
    matches = _collect_matches(prompt)
    categories = list(dict.fromkeys(match["type"] for match in matches))
    return {
        "detected": bool(matches),
        "categories": categories,
        "count": len(matches),
        "matches": matches,
    }


def mask_sensitive_data(prompt: str) -> str:
    """Replace supported sensitive values with safe category placeholders."""
    _validate_prompt(prompt)
    matches = _collect_matches(prompt)
    masked = prompt
    for match in reversed(matches):
        masked = (
            masked[: match["start"]]
            + match["placeholder"]
            + masked[match["end"] :]
        )
    return masked
