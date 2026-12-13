"""Legacy compatibility client for the pre-contract hosted model API.

This adapter is opt-in for compatibility tests only. Production scanning uses
the deterministic scanner and Node.js model orchestrator instead.
"""

from concurrent.futures import ThreadPoolExecutor
import json
import math
import os
import re
import socket
from typing import Callable
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


MAX_MODEL_INPUT_LENGTH = 10_000
MAX_RESPONSE_BYTES = 1_048_576
DEFAULT_TIMEOUT_SECONDS = 3.0
MAX_TIMEOUT_SECONDS = 60.0
_MODEL_ENDPOINTS = (
    ("document", "Document Security"),
    ("prompt_injection", "Prompt Injection"),
    ("phishing", "Phishing Detection"),
    ("behavioral", "Behavioral Threat"),
    ("dlp", "Sensitive Data (DLP)"),
)
_DETAIL_FIELDS = {
    "model",
    "is_malicious",
    "score",
    "label",
    "confidence",
    "ml_label",
    "decided_by",
    "spans",
}
_MODEL_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9 _().+-]{0,127}\Z")
_CATEGORY = re.compile(r"[A-Za-z][A-Za-z0-9_-]{0,63}\Z")
_SOURCE = re.compile(r"[A-Za-z][A-Za-z0-9_.-]{0,31}\Z")


def _no_redirect_opener():
    handler = HTTPRedirectHandler()
    handler.max_redirections = 0
    handler.max_repeats = 0
    return build_opener(handler).open


class ModelApiError(RuntimeError):
    """A safe, non-sensitive Model API failure."""

    def __init__(self, code: str, status_code: int | None = None) -> None:
        super().__init__(code)
        self.code = code
        self.status_code = status_code


def _validate_input(text: str) -> None:
    if not isinstance(text, str) or not text.strip():
        raise ModelApiError("INVALID_INPUT")
    if len(text) > MAX_MODEL_INPUT_LENGTH:
        raise ModelApiError("MODEL_INPUT_TOO_LARGE")


def _validate_score(value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ModelApiError("INVALID_RESPONSE")
    try:
        score = float(value)
    except OverflowError:
        raise ModelApiError("INVALID_RESPONSE") from None
    if not math.isfinite(score) or not 0.0 <= score <= 1.0:
        raise ModelApiError("INVALID_RESPONSE")
    return score


def _validate_spans(value: object, text_length: int) -> list[dict[str, object]]:
    if not isinstance(value, list):
        raise ModelApiError("INVALID_RESPONSE")

    spans: list[dict[str, object]] = []
    for span in value:
        if not isinstance(span, dict):
            raise ModelApiError("INVALID_RESPONSE")
        start = span.get("start")
        end = span.get("end")
        span_type = span.get("type")
        source = span.get("source")
        if (
            isinstance(start, bool)
            or not isinstance(start, int)
            or isinstance(end, bool)
            or not isinstance(end, int)
            or not 0 <= start < end <= text_length
            or not isinstance(span_type, str)
            or not _CATEGORY.fullmatch(span_type)
            or (
                source is not None
                and (
                    not isinstance(source, str)
                    or not _SOURCE.fullmatch(source)
                )
            )
        ):
            raise ModelApiError("INVALID_RESPONSE")
        normalized_span: dict[str, object] = {
            "start": start,
            "end": end,
            "type": span_type,
        }
        if source is not None:
            normalized_span["source"] = source
        spans.append(normalized_span)
    return spans


def _normalize_prediction(
    value: object,
    text_length: int,
    default_model: str | None = None,
) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ModelApiError("INVALID_RESPONSE")

    model = value.get("model", default_model)
    label = value.get("label")
    is_dlp_shape = label is not None or default_model == "Sensitive Data (DLP)"
    if not isinstance(model, str) or not _MODEL_NAME.fullmatch(model):
        raise ModelApiError("INVALID_RESPONSE")
    for field in ("label", "ml_label"):
        if field in value and (
            not isinstance(value[field], str)
            or not _CATEGORY.fullmatch(value[field])
        ):
            raise ModelApiError("INVALID_RESPONSE")
    if "decided_by" in value and (
        not isinstance(value["decided_by"], str)
        or not _CATEGORY.fullmatch(value["decided_by"])
    ):
        raise ModelApiError("INVALID_RESPONSE")

    if "is_malicious" in value:
        is_malicious = value["is_malicious"]
        if not isinstance(is_malicious, bool):
            raise ModelApiError("INVALID_RESPONSE")
    elif is_dlp_shape and isinstance(label, str) and label.strip():
        is_malicious = label.strip().upper() != "SAFE"
    else:
        raise ModelApiError("INVALID_RESPONSE")

    score_value = value.get("score", value.get("confidence"))
    score = _validate_score(score_value)
    if is_dlp_shape and (
        not isinstance(label, str)
        or not label.strip()
        or "spans" not in value
    ):
        raise ModelApiError("INVALID_RESPONSE")

    normalized: dict[str, object] = {
        key: value[key]
        for key in _DETAIL_FIELDS
        if key in value and key not in {"is_malicious", "score", "spans"}
    }
    normalized["model"] = model
    normalized["is_malicious"] = is_malicious
    normalized["score"] = score
    if "spans" in value:
        normalized["spans"] = _validate_spans(value["spans"], text_length)
    return normalized


def _normalize_orchestrator(
    value: object,
    text_length: int,
    integration_mode: str,
    orchestrator_error_code: str | None = None,
) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ModelApiError("INVALID_RESPONSE")
    overall_status = value.get("overall_status")
    max_score = _validate_score(value.get("max_threat_score"))
    details = value.get("details")
    if (
        not isinstance(overall_status, str)
        or overall_status not in {"ALLOW", "BLOCK"}
        or not isinstance(details, list)
        or len(details) != len(_MODEL_ENDPOINTS)
    ):
        raise ModelApiError("INVALID_RESPONSE")

    normalized_details = []
    for detail in details:
        default_model = None
        if isinstance(detail, dict) and "model" not in detail and "label" in detail:
            default_model = "Sensitive Data (DLP)"
        normalized_details.append(
            _normalize_prediction(detail, text_length, default_model)
        )
    detail_max_score = max(float(detail["score"]) for detail in normalized_details)
    if not math.isclose(max_score, detail_max_score, rel_tol=0.0, abs_tol=0.000001):
        raise ModelApiError("INVALID_RESPONSE")
    result: dict[str, object] = {
        "overall_status": overall_status,
        "max_threat_score": max_score,
        "details": normalized_details,
        "integration_mode": integration_mode,
    }
    if orchestrator_error_code:
        result["orchestrator_error_code"] = orchestrator_error_code
    return result


class ModelApiClient:
    def __init__(
        self,
        base_url: str,
        api_key: str,
        timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
        opener: Callable[..., object] | None = None,
    ) -> None:
        if not isinstance(base_url, str):
            raise ModelApiError("INVALID_CONFIGURATION")
        try:
            parsed = urlsplit(base_url)
            parsed.port
        except (TypeError, ValueError):
            raise ModelApiError("INVALID_CONFIGURATION") from None
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.query
            or parsed.fragment
        ):
            raise ModelApiError("INVALID_CONFIGURATION")
        if not isinstance(api_key, str) or not api_key.strip() or "\r" in api_key or "\n" in api_key:
            raise ModelApiError("INVALID_CONFIGURATION")
        if (
            isinstance(timeout_seconds, bool)
            or not isinstance(timeout_seconds, (int, float))
            or not 0 < timeout_seconds <= MAX_TIMEOUT_SECONDS
        ):
            raise ModelApiError("INVALID_CONFIGURATION")
        try:
            timeout_value = float(timeout_seconds)
        except OverflowError:
            raise ModelApiError("INVALID_CONFIGURATION") from None
        if not math.isfinite(timeout_value):
            raise ModelApiError("INVALID_CONFIGURATION")

        self._base_url = base_url.rstrip("/")
        self._api_key = api_key.strip()
        self._timeout_seconds = timeout_value
        self._opener = opener or _no_redirect_opener()

    def _request(self, method: str, path: str, text: str | None = None) -> dict[str, object]:
        data = None if text is None else json.dumps(
            {"text": text}, ensure_ascii=False
        ).encode("utf-8")
        headers = {"Accept": "application/json"}
        if data is not None:
            headers.update({
                "Content-Type": "application/json",
                "x-api-key": self._api_key,
            })
        request = Request(
            f"{self._base_url}/{path.lstrip('/')}",
            data=data,
            headers=headers,
            method=method,
        )
        try:
            with self._opener(request, timeout=self._timeout_seconds) as response:
                body = response.read(MAX_RESPONSE_BYTES + 1)
            if len(body) > MAX_RESPONSE_BYTES:
                raise ModelApiError("INVALID_RESPONSE")
            payload = json.loads(body.decode("utf-8"))
        except HTTPError as error:
            code = "INVALID_API_KEY" if error.code in {401, 403} else f"HTTP_{error.code}"
            raise ModelApiError(code, error.code) from None
        except (TimeoutError, socket.timeout):
            raise ModelApiError("TIMEOUT") from None
        except URLError as error:
            if isinstance(error.reason, (TimeoutError, socket.timeout)):
                raise ModelApiError("TIMEOUT") from None
            raise ModelApiError("CONNECTION_ERROR") from None
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ModelApiError("INVALID_RESPONSE") from None
        except OSError:
            raise ModelApiError("CONNECTION_ERROR") from None
        if not isinstance(payload, dict):
            raise ModelApiError("INVALID_RESPONSE")
        return payload

    def health_check(self) -> dict[str, object]:
        payload = self._request("GET", "/health/ready")
        if payload.get("status") != "ready":
            raise ModelApiError("MODEL_NOT_READY")
        service = payload.get("service")
        if isinstance(service, str) and _MODEL_NAME.fullmatch(service):
            return {"status": "ready", "service": service}
        return {"status": "ready"}

    def _predict(self, endpoint: str, text: str) -> dict[str, object]:
        _validate_input(text)
        payload = self._request("POST", f"/predict/{endpoint}", text.strip())
        default_model = "Sensitive Data (DLP)" if endpoint == "dlp" else None
        return _normalize_prediction(payload, len(text.strip()), default_model)

    def predict_document(self, text: str) -> dict[str, object]:
        return self._predict("document", text)

    def predict_prompt_injection(self, text: str) -> dict[str, object]:
        return self._predict("prompt_injection", text)

    def predict_phishing(self, text: str) -> dict[str, object]:
        return self._predict("phishing", text)

    def predict_behavioral(self, text: str) -> dict[str, object]:
        return self._predict("behavioral", text)

    def predict_dlp(self, text: str) -> dict[str, object]:
        return self._predict("dlp", text)

    def _individual_analysis(self, text: str, orchestrator_error_code: str) -> dict[str, object]:
        with ThreadPoolExecutor(max_workers=len(_MODEL_ENDPOINTS)) as executor:
            futures = [
                executor.submit(self._predict, endpoint, text)
                for endpoint, _ in _MODEL_ENDPOINTS
            ]
            details = [future.result() for future in futures]

        max_score = max(float(detail["score"]) for detail in details)
        overall_status = (
            "BLOCK" if any(detail["is_malicious"] for detail in details) else "ALLOW"
        )
        return _normalize_orchestrator(
            {
                "overall_status": overall_status,
                "max_threat_score": max_score,
                "details": details,
            },
            len(text.strip()),
            "individual_fallback",
            orchestrator_error_code,
        )

    def analyze(self, text: str) -> dict[str, object]:
        _validate_input(text)
        normalized_text = text.strip()
        try:
            payload = self._request(
                "POST", "/predict/orchestrator", normalized_text
            )
        except ModelApiError as error:
            if error.status_code != 500:
                raise
            return self._individual_analysis(normalized_text, error.code)
        return _normalize_orchestrator(
            payload, len(normalized_text), "orchestrator"
        )


def model_api_client_from_env(
    environ: dict[str, str] | None = None,
) -> ModelApiClient | None:
    values = os.environ if environ is None else environ
    base_url = values.get("MODEL_API_BASE_URL", "").strip()
    api_key = values.get("MODEL_API_KEY", "")
    if not base_url and not api_key:
        return None
    if not base_url or not api_key.strip():
        raise ModelApiError("INVALID_CONFIGURATION")
    timeout_value = values.get("MODEL_API_TIMEOUT_SECONDS", str(DEFAULT_TIMEOUT_SECONDS))
    try:
        timeout_seconds = float(timeout_value)
    except (TypeError, ValueError):
        raise ModelApiError("INVALID_CONFIGURATION") from None
    return ModelApiClient(base_url, api_key, timeout_seconds)


def model_api_failure_policy_from_env(
    environ: dict[str, str] | None = None,
) -> str:
    values = os.environ if environ is None else environ
    policy = values.get("MODEL_API_FAILURE_POLICY", "closed").strip().lower()
    if policy not in {"closed", "review"}:
        raise ModelApiError("INVALID_CONFIGURATION")
    return policy
