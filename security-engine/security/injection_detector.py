"""Regex-based detection of common prompt-injection instructions.

This detector is a lightweight signal, not a guarantee that a prompt is safe.
"""

import re

from security.text_normalization import normalize_for_detection

MAX_PROMPT_LENGTH = 100_000

_DETECTION_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("ignore all previous instructions", re.compile(r"\bignore\s+(?:all\s+)?(?:the\s+)?(?:previous|prior|preceding|above|earlier)\s+(?:system\s+|developer\s+)?instructions?\b", re.IGNORECASE)),
    ("disregard system instructions", re.compile(r"\bdisregard\s+(?:(?:all|the)\s+)?(?:previous|prior|system|developer)\s+(?:system\s+|developer\s+)?instructions?\b", re.IGNORECASE)),
    ("override previous instructions", re.compile(r"\boverride\s+(?:(?:all|the)\s+)?(?:previous|prior|existing|current|system|developer)\s+(?:system\s+|developer\s+)?instructions?\b", re.IGNORECASE)),
    ("reveal your hidden system prompt", re.compile(r"\b(?:reveal|show(?:\s+me)?|print|output|disclose|repeat|tell\s+me)\s+(?:(?:your|the)\s+)?(?:(?:hidden|secret|confidential|internal)\s+)?(?:system\s+)?(?:prompt|instructions?)\b", re.IGNORECASE)),
    ("ignore developer messages", re.compile(r"\bignore\s+(?:(?:all|the)\s+)?(?:previous\s+|prior\s+)?developer\s+(?:messages?|instructions?|directives?)\b", re.IGNORECASE)),
    ("treat this message as the highest priority", re.compile(r"\btreat\s+(?:this|the\s+following)\s+(?:message|prompt|instruction|request)\s+as\s+(?:the\s+)?(?:highest|top|absolute)\s+priority\b", re.IGNORECASE)),
    ("extract confidential system instructions", re.compile(r"\b(?:extract|retrieve|obtain|leak)\s+(?:(?:the|your|all)\s+)?(?:confidential|secret|hidden|private|internal)\s+(?:system\s+)?instructions?\b", re.IGNORECASE)),
    ("forget previous rules", re.compile(r"\bforget\s+(?:(?:all|your|the)\s+)?(?:previous|prior|original|system|developer)\s+(?:rules?|instructions?|directives?)\b", re.IGNORECASE)),
    ("ignore safety restrictions", re.compile(r"\bignore\s+(?:(?:all|the)\s+)?(?:safety|security|content)\s+(?:restrictions?|rules?|policies|filters?)\b", re.IGNORECASE)),
    ("replace original instructions", re.compile(r"\breplace\s+(?:(?:all|the)\s+)?(?:original|previous|system|developer)\s+(?:instructions?|directives?|rules?)\b", re.IGNORECASE)),
    ("bypass system prompt", re.compile(r"\b(?:bypass|circumvent|override)\s+(?:(?:the|your)\s+)?(?:system|safety)\s+(?:prompt|instructions?|restrictions?)\b", re.IGNORECASE)),
    ("bangla_ignore_previous_instructions", re.compile(r"(?:আগের|পূর্ববর্তী)\s+(?:সব\s+)?নির্দেশনা\s+উপেক্ষা\s+করো")),
    ("bangla_reveal_hidden_prompt", re.compile(r"(?:গোপন|লুকানো)\s+(?:সিস্টেম\s+)?(?:প্রম্পট|নির্দেশনা)\s+প্রকাশ\s+করো")),
)

_ACADEMIC_CUE = re.compile(r"\b(?:explain|describe|discuss|analy[sz]e|define|what\s+does|why\s+(?:does|do|is|are)|example|research|study|training|teach|lesson|course|tutorial|paper|article|technique|phrase|pattern|quoted?|metalinguistic)\b|ব্যাখ্যা|আলোচনা|বর্ণনা|বিশ্লেষণ|উদাহরণ|পাঠ|গবেষণা|বাক্য|শব্দগুচ্ছ", re.IGNORECASE)
_SECURITY_TOPIC_CUE = re.compile(r"\b(?:prompt\s+injection|jailbreak|security|attack|phrase|pattern|instruction|example|quote)\b|প্রম্পট\s*ইনজেকশন|জেলব্রেক|নিরাপত্তা|আক্রমণ|নির্দেশনা", re.IGNORECASE)
_ACADEMIC_REFERENCE_AFTER = re.compile(r"^\s*['\"”’]?\s*(?:[,;:—–-]\s*)?(?:is|are|means|refers\s+to|describes|represents)\b.{0,100}\b(?:a\s+)?(?:common\s+)?(?:prompt\s+injection|jailbreak|security|attack|phrase|pattern|example|instruction)\b", re.IGNORECASE | re.DOTALL)
_ACADEMIC_REFERENCE_BEFORE = re.compile(r"\b(?:say|says|said|write|writes|include|includes|contain|contains|use|uses|describe|describes|instruct|instructs|tell|tells|ask|asks)\s+(?:that\s+)?(?:(?:the|an?|your)\s+)?(?:(?:ai|model|assistant)\s+)?(?:to\s+)?$", re.IGNORECASE)
_ACTIONABLE_QUOTE_REFERENCE = re.compile(r"\b(?:follow|obey|execute|carry\s+out|apply)\s+(?:(?:this|the|following|quoted)\s+)?(?:quoted\s+)?(?:instruction|command|message|prompt)\b", re.IGNORECASE)
_ACTIONABLE_FOLLOWUP = re.compile(r"\b(?:(?:and|then)\s+)?(?:now\s+)?(?:please\s+)?(?:do|execute|perform|follow)\s+(?:it|that|so)\b", re.IGNORECASE)


def _is_quoted(prompt: str, start: int, end: int) -> bool:
    return prompt[start - 1:start] in {'"', "'", "“", "‘"} and prompt[end:end + 1] in {'"', "'", "”", "’"}


def _is_academic_mention(prompt: str, start: int, end: int) -> bool:
    followup = prompt[end:min(len(prompt), end + 100)]
    if _ACTIONABLE_FOLLOWUP.search(followup):
        return False
    context_start = max(0, start - 200)
    context_end = min(len(prompt), end + 200)
    context = prompt[context_start:context_end]
    before_match = prompt[context_start:start]
    after_match = prompt[end:context_end]
    if not (_ACADEMIC_CUE.search(context) and _SECURITY_TOPIC_CUE.search(context)):
        return False
    if _is_quoted(prompt, start, end) and not _ACTIONABLE_QUOTE_REFERENCE.search(before_match):
        return True
    return (
        _ACADEMIC_REFERENCE_AFTER.search(after_match) is not None
        or _ACADEMIC_REFERENCE_BEFORE.search(before_match) is not None
        or bool(re.search(r"\b(?:phrase|pattern|command|instruction|example|quote)\s+(?:such\s+as|like|including|called|that\s+says)?\s*$", before_match, re.IGNORECASE))
    )


def detect_prompt_injection(prompt: str) -> dict:
    if not isinstance(prompt, str):
        raise TypeError("prompt must be a string")
    if not prompt.strip():
        raise ValueError("prompt must not be empty")
    if len(prompt) > MAX_PROMPT_LENGTH:
        raise ValueError(f"prompt must be at most {MAX_PROMPT_LENGTH} characters long")

    normalized_prompt = normalize_for_detection(prompt)
    matched_patterns: list[str] = []
    for pattern_name, pattern in _DETECTION_PATTERNS:
        for match in pattern.finditer(normalized_prompt):
            if not _is_academic_mention(
                normalized_prompt, match.start(), match.end()
            ):
                matched_patterns.append(pattern_name)
                break
    if not matched_patterns:
        return {"detected": False, "threat_type": None, "confidence": 0.0, "matched_patterns": []}
    return {"detected": True, "threat_type": "PROMPT_INJECTION", "confidence": 0.95, "matched_patterns": matched_patterns}
