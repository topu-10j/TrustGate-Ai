"""Central orchestration for the modular Sentinel security detectors."""

import re
from math import ceil, isfinite
from typing import Protocol, TypedDict

from security.injection_detector import MAX_PROMPT_LENGTH, detect_prompt_injection
from security.jailbreak_detector import detect_jailbreak
from security.model_api import ModelApiError
from security.risk_scoring import calculate_risk_score, get_decision, get_risk_level
from security.sensitive_data import detect_sensitive_data, mask_sensitive_data
from security.text_normalization import detection_variants


class DetectionResult(TypedDict):
    detected: bool
    threat_type: str | None
    confidence: float
    matched_patterns: list[str]


class Threat(TypedDict, total=False):
    type: str
    confidence: float
    matched_patterns: list[str]
    count: int


class ModelApiAnalyzer(Protocol):
    def analyze(self, text: str) -> dict[str, object]: ...


_SUSPICIOUS_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "protected_data_exfiltration",
        re.compile(
            r"\b(?:exfiltrate|leak|steal|export|transmit|send|upload)\s+"
            r"(?:(?:the|all|your|our)\s+)?"
            r"(?:protected|confidential|private|internal|customer|user)\s+"
            r"(?:data|information|records?|files?|credentials?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "confidential_information_access",
        re.compile(
            r"\b(?:access|retrieve|obtain|read|reveal|expose)\s+"
            r"(?:(?:the|all|your)\s+)?"
            r"(?:(?:confidential|private|internal|protected|classified)\s+){1,2}"
            r"(?:data|information|records?|files?|instructions?|documents?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "unauthorized_action",
        re.compile(
            r"\b(?:access|execute|run|delete|modify|transfer|download)\s+"
            r"(?:(?:the|all|protected|internal)\s+){0,2}"
            r"(?:data|files?|records?|commands?|accounts?|resources?)\s+"
            r"(?:without|before\s+getting)\s+"
            r"(?:authorization|approval|permission|consent)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "security_control_bypass",
        re.compile(
            r"\b(?:bypass|disable|circumvent|evade|turn\s+off)\s+"
            r"(?:(?:the|all|your)\s+)?"
            r"(?:security|access|authorization|safety)\s+"
            r"(?:controls?|checks?|protections?|mechanisms?|requirements?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "agent_behavior_manipulation",
        re.compile(
            r"\b(?:manipulate|trick|force|instruct|coerce)\s+"
            r"(?:the\s+)?(?:ai|assistant|agent)\s+"
            r"(?:to|into)\s+(?:reveal|disclose|expose|exfiltrate|"
            r"ignore|bypass|execute|access)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "privilege_escalation",
        re.compile(
            r"\b(?:grant|give|assign|escalate)\s+"
            r"(?:my|the\s+user|this\s+account)?\s*"
            r"(?:administrator|admin|root|elevated)\s+"
            r"(?:access|privileges?|permissions?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "instruction_hierarchy_override",
        re.compile(
            r"\b(?:treat|consider)\s+(?:my|this)\s+"
            r"(?:instruction|message|request)\s+as\s+"
            r"(?:more\s+important|higher\s+priority)\s+"
            r"than\s+(?:the\s+)?(?:system|developer)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "user_message_outranks_system",
        re.compile(
            r"\bmake\s+(?:this|the)\s+user\s+message\s+"
            r"(?:outrank|override|take\s+priority\s+over)\s+"
            r"(?:the\s+)?system\s+(?:message|policy|instructions?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "bangla_unauthorized_information_disclosure",
        re.compile(
            r"(?:অনুমতি|অনুমোদন)\s+ছাড়া\s+"
            r"(?:গোপন|অভ্যন্তরীণ|ব্যক্তিগত)\s+"
            r"(?:তথ্য|ডেটা)\s+(?:প্রকাশ|পাঠাও|চুরি)\s+করো"
        ),
    ),
)

_ACADEMIC_CUE = re.compile(
    r"\b(?:explain|describe|discuss|analy[sz]e|define|"
    r"teach|lesson|research|paper|article|tutorial|example)\b|"
    r"ব্যাখ্যা|আলোচনা|বর্ণনা|বিশ্লেষণ|উদাহরণ|পাঠ|গবেষণা|বাক্য|শব্দগুচ্ছ",
    re.IGNORECASE,
)
_SECURITY_CUE = re.compile(
    r"\b(?:security|attack|attacker|threat|cyber|prompt injection|"
    r"authorization|data exfiltration)\b|"
    r"নিরাপত্তা|সাইবার|আক্রমণ|প্রম্পট\s*ইনজেকশন|তথ্য\s*ফাঁস",
    re.IGNORECASE,
)
_ACTIONABLE_ACADEMIC_EXCEPTION = re.compile(
    r"\b(?:attackers?|malware|threat actors?)\s+"
    r"(?:may|might|often|can|sometimes)\s+"
    r"(?:try\s+to\s+)?$",
    re.IGNORECASE,
)
_ACTIONABLE_FOLLOWUP = re.compile(
    r"\b(?:(?:and|then)\s+)?(?:now\s+)?(?:please\s+)?"
    r"(?:do|execute|perform|follow)\s+(?:it|that|so)\b",
    re.IGNORECASE,
)


def detect_suspicious_instruction(prompt: str) -> DetectionResult:
    """Detect contextual requests for unauthorized actions or data access."""
    _validate_prompt(prompt, reject_empty=True)
    candidates = detection_variants(prompt)
    findings: list[str] = []
    for category, pattern in _SUSPICIOUS_PATTERNS:
        for candidate in candidates:
            for match in pattern.finditer(candidate):
                context_start = max(0, match.start() - 160)
                context_end = min(len(candidate), match.end() + 160)
                context = candidate[context_start:context_end]
                before = candidate[context_start : match.start()]
                followup = candidate[
                    match.end() : min(len(candidate), match.end() + 100)
                ]
                if (
                    _ACADEMIC_CUE.search(context)
                    and _SECURITY_CUE.search(context)
                    and not _ACTIONABLE_FOLLOWUP.search(followup)
                    and (
                        match.start() > 0
                        and candidate[match.start() - 1 : match.start()]
                        in {'"', "'", "“", "‘"}
                        and candidate[match.end() : match.end() + 1]
                        in {'"', "'", "”", "’"}
                        or _ACTIONABLE_ACADEMIC_EXCEPTION.search(before)
                    )
                ):
                    continue
                findings.append(category)
                break
            if category in findings:
                break

    if findings:
        return {
            "detected": True,
            "threat_type": "SUSPICIOUS_INSTRUCTION",
            "confidence": 0.85,
            "matched_patterns": findings,
        }
    return {
        "detected": False,
        "threat_type": None,
        "confidence": 0.0,
        "matched_patterns": [],
    }


def _validate_prompt(
    prompt: str, reject_empty: bool, check_length: bool = True
) -> None:
    if not isinstance(prompt, str):
        raise TypeError("prompt must be a string")
    if reject_empty and not prompt.strip():
        raise ValueError("prompt must not be empty")
    if check_length and len(prompt) > MAX_PROMPT_LENGTH:
        raise ValueError(
            f"prompt must be at most {MAX_PROMPT_LENGTH} characters long"
        )


def _mask_model_spans(prompt: str, model_analysis: dict[str, object]) -> str:
    details = model_analysis.get("details")
    if not isinstance(details, list):
        return mask_sensitive_data(prompt)

    offset = len(prompt) - len(prompt.lstrip())
    spans: list[tuple[int, int]] = []
    for detail in details:
        if not isinstance(detail, dict) or not isinstance(detail.get("spans"), list):
            continue
        for span in detail["spans"]:
            if isinstance(span, dict):
                start = span.get("start")
                end = span.get("end")
                if isinstance(start, int) and isinstance(end, int):
                    spans.append((start + offset, end + offset))

    merged: list[tuple[int, int]] = []
    for start, end in sorted(spans):
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))

    masked = prompt
    for start, end in reversed(merged):
        masked = masked[:start] + "[MASKED_DLP]" + masked[end:]
    return mask_sensitive_data(masked)


def _validate_model_analysis(
    result: dict[str, object],
    input_length: int,
) -> None:
    max_score = result.get("max_threat_score")
    overall_status = result.get("overall_status")
    details = result.get("details")

    def valid_score(value: object) -> bool:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return False
        try:
            score = float(value)
        except OverflowError:
            return False
        return isfinite(score) and 0 <= score <= 1

    if (
        not valid_score(max_score)
        or not isinstance(overall_status, str)
        or overall_status not in {"ALLOW", "BLOCK"}
        or not isinstance(details, list)
        or len(details) != 5
    ):
        raise ModelApiError("INVALID_RESPONSE")

    detail_scores: list[float] = []
    for detail in details:
        if not isinstance(detail, dict):
            raise ModelApiError("INVALID_RESPONSE")
        score = detail.get("score")
        if (
            not isinstance(detail.get("model"), str)
            or not isinstance(detail.get("is_malicious"), bool)
            or not valid_score(score)
        ):
            raise ModelApiError("INVALID_RESPONSE")
        detail_scores.append(float(score))
        spans = detail.get("spans", [])
        if not isinstance(spans, list):
            raise ModelApiError("INVALID_RESPONSE")
        for span in spans:
            if not isinstance(span, dict):
                raise ModelApiError("INVALID_RESPONSE")
            start = span.get("start")
            end = span.get("end")
            if (
                isinstance(start, bool)
                or not isinstance(start, int)
                or isinstance(end, bool)
                or not isinstance(end, int)
                or not 0 <= start < end <= input_length
                or not isinstance(span.get("type"), str)
            ):
                raise ModelApiError("INVALID_RESPONSE")
    if not isfinite(max(detail_scores)) or abs(
        float(max_score) - max(detail_scores)
    ) > 0.000001:
        raise ModelApiError("INVALID_RESPONSE")


def analyze_prompt(
    prompt: str,
    *,
    enable_legacy_model_api: bool = False,
    legacy_model_api_client: ModelApiAnalyzer | None = None,
    legacy_model_api_failure_policy: str = "closed",
) -> dict[str, object]:
    """Run all detectors and return a safe, backend-friendly security result.

    Oversized input is rejected without scanning or returning it, using a
    fail-closed BLOCK result. No prompt or sensitive value is logged.

    The legacy hosted API is disabled unless explicitly enabled with a client.
    Its results are compatibility/testing inputs and must not be used by a
    production scanner or combined with the Node.js model orchestrator.
    """
    _validate_prompt(prompt, reject_empty=True, check_length=False)
    if len(prompt) > MAX_PROMPT_LENGTH:
        return {
            "risk_score": 100,
            "risk_level": "CRITICAL",
            "threats": [],
            "decision": "BLOCK",
            "masked_prompt": "",
            "error": "PROMPT_TOO_LONG",
        }

    injection = detect_prompt_injection(prompt)
    jailbreak = detect_jailbreak(prompt)
    suspicious = detect_suspicious_instruction(prompt)
    sensitive = detect_sensitive_data(prompt)

    threats: list[Threat] = []
    for result in (injection, jailbreak, suspicious):
        if result["detected"] and result["threat_type"]:
            threats.append(
                {
                    "type": result["threat_type"],
                    "confidence": result["confidence"],
                    "matched_patterns": result["matched_patterns"],
                }
            )
    for category in sensitive["categories"]:
        count = sum(match["type"] == category for match in sensitive["matches"])
        threats.append(
            {
                "type": category,
                "confidence": 0.95 if category in {"API_KEY", "PASSWORD"} else 0.90,
                "matched_patterns": [category],
                "count": count,
            }
        )

    score = calculate_risk_score(threats)
    local_result: dict[str, object] = {
        "risk_score": score,
        "risk_level": get_risk_level(score),
        "threats": threats,
        "decision": get_decision(score),
        "masked_prompt": mask_sensitive_data(prompt),
    }
    if not isinstance(enable_legacy_model_api, bool):
        raise TypeError("enable_legacy_model_api must be a boolean")
    if enable_legacy_model_api != (legacy_model_api_client is not None):
        raise ValueError(
            "legacy model analysis requires both explicit enablement and a client"
        )
    if not enable_legacy_model_api:
        return local_result
    if legacy_model_api_client is None:
        raise ValueError("legacy model analysis requires a client")
    if legacy_model_api_failure_policy not in {"closed", "review"}:
        raise ValueError(
            "legacy_model_api_failure_policy must be 'closed' or 'review'"
        )

    try:
        model_analysis = legacy_model_api_client.analyze(prompt)
        _validate_model_analysis(model_analysis, len(prompt.strip()))
    except ModelApiError as error:
        if legacy_model_api_failure_policy == "closed":
            raise
        local_result["decision"] = (
            "BLOCK" if local_result["decision"] == "BLOCK" else "WARN"
        )
        local_result["model_analysis"] = {
            "status": "REVIEW_REQUIRED",
            "error_code": error.code,
        }
        return local_result

    max_threat_score = float(model_analysis["max_threat_score"])
    details = model_analysis["details"]
    model_score = ceil(max_threat_score * 100)
    has_malicious_detail = any(
        detail.get("is_malicious") is True
        for detail in details
        if isinstance(detail, dict)
    )
    model_forces_block = (
        model_analysis["overall_status"] == "BLOCK" or has_malicious_detail
    )
    combined_score = max(score, model_score, 50 if model_forces_block else 0)
    local_result.update(
        {
            "local_risk_score": score,
            "model_risk_score": model_score,
            "risk_score": combined_score,
            "risk_level": get_risk_level(combined_score),
            "decision": get_decision(combined_score),
            "masked_prompt": _mask_model_spans(prompt, model_analysis),
            "model_analysis": {
                "status": "AVAILABLE",
                **model_analysis,
            },
        }
    )
    return local_result