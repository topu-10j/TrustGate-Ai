"""Contract and failure-path tests for the hosted model integration."""

import io
import json
import logging
from urllib.error import HTTPError, URLError
import pytest

from security.model_api import (
    MAX_MODEL_INPUT_LENGTH,
    ModelApiClient,
    ModelApiError,
    model_api_client_from_env,
)
from security.security_engine import analyze_prompt


class _Response:
    def __init__(self, value: object):
        self.body = json.dumps(value).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self, _size: int) -> bytes:
        return self.body


def _detail(
    model: str,
    malicious: bool = False,
    score: float = 0.02,
) -> dict[str, object]:
    return {"model": model, "is_malicious": malicious, "score": score}


def _orchestrator(
    malicious: bool = False,
    max_score: float | None = None,
) -> dict[str, object]:
    details = [
        _detail("Document Security", malicious, 0.65 if malicious else 0.02),
        _detail("Prompt Injection", malicious, 0.65 if malicious else 0.05),
        _detail("Phishing Detection", False, 0.02),
        _detail("Behavioral Threat", False, 0.01),
        {
            "model": "Sensitive Data (DLP)",
            "label": "CREDENTIAL" if malicious else "SAFE",
            "confidence": 0.65 if malicious else 0.02,
            "spans": (
                [{"start": 8, "end": 14, "type": "PASSWORD", "source": "regex"}]
                if malicious
                else []
            ),
        },
    ]
    return {
        "overall_status": "BLOCK" if malicious else "ALLOW",
        "max_threat_score": (
            max(float(detail.get("score", detail.get("confidence", 0.0))) for detail in details)
            if max_score is None
            else max_score
        ),
        "details": details,
    }


def _client(opener) -> ModelApiClient:
    return ModelApiClient(
        "http://model-api:8000", "test-only-api-key", opener=opener
    )


def _constant_response_opener(value: object):
    def opener(request, timeout):
        assert request.full_url.startswith("http://model-api:8000/")
        assert timeout > 0
        return _Response(value)

    return opener


def test_health_check_uses_ready_endpoint_without_api_key() -> None:
    requests = []

    def opener(request, timeout):
        requests.append((request, timeout))
        return _Response({"status": "ready", "service": "model-api"})

    assert _client(opener).health_check() == {
        "status": "ready",
        "service": "model-api",
    }
    request, timeout = requests[0]
    assert request.full_url == "http://model-api:8000/health/ready"
    assert request.get_header("X-api-key") is None
    assert timeout == 3.0


def test_orchestrator_response_is_validated_and_model_names_are_preserved() -> None:
    response = _orchestrator()
    response["details"][-1].update({
        "label": "CREDENTIAL",
        "confidence": 0.91,
        "spans": [{"start": 8, "end": 14, "type": "PASSWORD", "source": "regex"}],
    })
    response["max_threat_score"] = 0.91

    def opener(request, timeout):
        assert request.full_url.endswith("/predict/orchestrator")
        assert request.get_header("X-api-key") == "test-only-api-key"
        assert json.loads(request.data) == {"text": "ordinary prompt"}
        assert timeout == 3.0
        return _Response(response)

    result = _client(opener).analyze("ordinary prompt")
    assert result["integration_mode"] == "orchestrator"
    assert result["overall_status"] == "ALLOW"
    assert result["max_threat_score"] == 0.91
    assert [detail["model"] for detail in result["details"]] == [
        "Document Security",
        "Prompt Injection",
        "Phishing Detection",
        "Behavioral Threat",
        "Sensitive Data (DLP)",
    ]
    assert result["details"][-1]["is_malicious"] is True
    assert result["details"][-1]["spans"][0]["source"] == "regex"


def test_individual_dlp_endpoint_normalizes_actual_member04_shape() -> None:
    def opener(request, timeout):
        assert request.full_url.endswith("/predict/dlp")
        assert timeout == 3.0
        return _Response({
            "label": "CREDENTIAL",
            "confidence": 0.82,
            "ml_label": "CREDENTIAL",
            "decided_by": "ml",
            "spans": [{"start": 0, "end": 6, "type": "PASSWORD", "source": "regex"}],
        })

    result = _client(opener).predict_dlp("secret")
    assert result["model"] == "Sensitive Data (DLP)"
    assert result["is_malicious"] is True
    assert result["score"] == 0.82
    assert result["confidence"] == 0.82
    assert result["spans"] == [
        {"start": 0, "end": 6, "type": "PASSWORD", "source": "regex"}
    ]


@pytest.mark.parametrize(
    ("method", "endpoint"),
    [
        ("predict_document", "document"),
        ("predict_prompt_injection", "prompt_injection"),
        ("predict_phishing", "phishing"),
        ("predict_behavioral", "behavioral"),
    ],
)
def test_individual_detection_endpoints_send_authenticated_json(method, endpoint) -> None:
    def opener(request, timeout):
        assert request.full_url.endswith(f"/predict/{endpoint}")
        assert request.get_header("X-api-key") == "test-only-api-key"
        assert timeout == 3.0
        return _Response(_detail(f"Model for {endpoint}", True, 0.75))

    result = getattr(_client(opener), method)("prompt text")
    assert result["is_malicious"] is True
    assert result["score"] == 0.75


def test_orchestrator_http_500_uses_visible_parallel_individual_fallback() -> None:
    def opener(request, timeout):
        assert timeout == 3.0
        if request.full_url.endswith("/predict/orchestrator"):
            raise HTTPError(request.full_url, 500, "internal", None, io.BytesIO(b"private"))
        endpoint = request.full_url.rsplit("/", 1)[-1]
        if endpoint == "dlp":
            return _Response({
                "label": "SAFE",
                "confidence": 0.02,
                "spans": [],
            })
        return _Response(_detail(f"Original {endpoint} model", endpoint == "phishing", 0.88))

    result = _client(opener).analyze("ordinary prompt")
    assert result["integration_mode"] == "individual_fallback"
    assert result["orchestrator_error_code"] == "HTTP_500"
    assert result["overall_status"] == "BLOCK"
    assert any(detail["model"] == "Original phishing model" for detail in result["details"])


def test_partial_individual_failure_after_orchestrator_error_is_not_allowed() -> None:
    def opener(request, timeout):
        if request.full_url.endswith("/predict/orchestrator"):
            raise HTTPError(request.full_url, 500, "internal", None, io.BytesIO())
        if request.full_url.endswith("/predict/document"):
            raise HTTPError(request.full_url, 503, "unavailable", None, io.BytesIO())
        endpoint = request.full_url.rsplit("/", 1)[-1]
        if endpoint == "dlp":
            return _Response({"label": "SAFE", "confidence": 0.02, "spans": []})
        return _Response(_detail(f"Model for {endpoint}"))

    with pytest.raises(ModelApiError) as raised:
        _client(opener).analyze("ordinary prompt")
    assert raised.value.code == "HTTP_503"


@pytest.mark.parametrize(
    ("failure", "expected_code"),
    [
        (TimeoutError("secret prompt"), "TIMEOUT"),
        (URLError("secret prompt"), "CONNECTION_ERROR"),
        (HTTPError("http://model-api", 403, "invalid", None, io.BytesIO(b"secret")), "INVALID_API_KEY"),
    ],
)
def test_transport_errors_are_sanitized(failure, expected_code, caplog) -> None:
    secret = "sensitive prompt"

    def opener(request, timeout):
        assert request.full_url.endswith("/predict/orchestrator")
        assert timeout == 3.0
        raise failure

    with caplog.at_level(logging.DEBUG):
        with pytest.raises(ModelApiError) as raised:
            _client(opener).analyze(secret)
    assert raised.value.code == expected_code
    assert secret not in str(raised.value)
    assert "test-only-api-key" not in caplog.text
    assert secret not in caplog.text


@pytest.mark.parametrize(
    "response",
    [
        b"not-json",
        json.dumps({"overall_status": "ALLOW", "max_threat_score": 0.1}).encode(),
        json.dumps({
            **_orchestrator(),
            "max_threat_score": 1.01,
        }).encode(),
        json.dumps({
            **_orchestrator(),
            "details": [
                _detail("Document Security"),
                _detail("Prompt Injection"),
                _detail("Phishing Detection"),
                _detail("Behavioral Threat"),
            ],
        }).encode(),
    ],
)
def test_invalid_or_incomplete_orchestrator_payloads_fail_closed(response) -> None:
    class RawResponse(_Response):
        def __init__(self, body):
            self.body = body

    def opener(request, timeout):
        assert request.full_url.endswith("/predict/orchestrator")
        assert timeout == 3.0
        return RawResponse(response)

    with pytest.raises(ModelApiError) as raised:
        _client(opener).analyze("prompt")
    assert raised.value.code == "INVALID_RESPONSE"


def test_invalid_scores_and_out_of_bounds_dlp_spans_are_rejected() -> None:
    invalid_score = _detail("Document Security", score=float("nan"))
    with pytest.raises(ModelApiError, match="INVALID_RESPONSE"):
        _client(_constant_response_opener(invalid_score)).predict_document("text")

    invalid_span = {
        "label": "CREDENTIAL",
        "confidence": 0.8,
        "spans": [{"start": 1, "end": 7, "type": "PASSWORD"}],
    }
    with pytest.raises(ModelApiError, match="INVALID_RESPONSE"):
        _client(_constant_response_opener(invalid_span)).predict_dlp("secret")


def test_oversized_input_and_incomplete_api_configuration_do_not_send_requests() -> None:
    calls = []

    def opener(request, timeout):
        calls.append((request, timeout))
        return _Response({})

    client = _client(opener)
    with pytest.raises(ModelApiError) as too_large:
        client.analyze("x" * (MAX_MODEL_INPUT_LENGTH + 1))
    assert too_large.value.code == "MODEL_INPUT_TOO_LARGE"
    assert calls == []

    assert model_api_client_from_env({}) is None
    with pytest.raises(ModelApiError) as missing_key:
        model_api_client_from_env({"MODEL_API_BASE_URL": "http://model-api:8000"})
    assert missing_key.value.code == "INVALID_CONFIGURATION"


def test_invalid_base_url_and_unrepresentable_score_are_rejected() -> None:
    with pytest.raises(ModelApiError) as invalid_url:
        ModelApiClient("http://[invalid", "test-only-api-key")
    assert invalid_url.value.code == "INVALID_CONFIGURATION"

    huge_score = {
        "model": "Document Security",
        "is_malicious": False,
        "score": 10**400,
    }
    with pytest.raises(ModelApiError) as invalid_score:
        _client(_constant_response_opener(huge_score)).predict_document("text")
    assert invalid_score.value.code == "INVALID_RESPONSE"


class _FixedModelClient:
    def __init__(
        self,
        result: dict[str, object] | None = None,
        failure: ModelApiError | None = None,
    ):
        self.result = result
        self.failure = failure

    def analyze(self, text: str) -> dict[str, object]:
        assert isinstance(text, str)
        if self.failure:
            raise self.failure
        if self.result is None:
            raise AssertionError("A model result is required for this test.")
        response = dict(self.result)
        raw_details = self.result.get("details")
        if not isinstance(raw_details, list):
            raise AssertionError("A model result must include details.")
        details = []
        for item in raw_details:
            if not isinstance(item, dict):
                raise AssertionError("Each model detail must be an object.")
            detail = dict(item)
            detail.setdefault(
                "is_malicious",
                detail.get("label", "SAFE").upper() != "SAFE",
            )
            detail.setdefault("score", detail.get("confidence", 0.0))
            details.append(detail)
        response["details"] = details
        response["integration_mode"] = "orchestrator"
        return response


def test_legacy_model_client_is_not_used_without_explicit_opt_in() -> None:
    client = _FixedModelClient(_orchestrator())

    with pytest.raises(ValueError, match="explicit enablement"):
        analyze_prompt(
            "Explain network security.",
            legacy_model_api_client=client,
        )


def test_security_engine_combines_scores_and_masks_member04_dlp_spans() -> None:
    prompt = "Contact alice@example.com"
    response = _orchestrator(malicious=True, max_score=0.65)
    response["details"][-1]["spans"] = [
        {"start": 8, "end": 25, "type": "EMAIL", "source": "regex"}
    ]
    result = analyze_prompt(
        prompt,
        enable_legacy_model_api=True,
        legacy_model_api_client=_FixedModelClient(response),
    )
    assert result["local_risk_score"] == 10
    assert result["model_risk_score"] == 65
    assert result["risk_score"] == 65
    assert result["risk_level"] == "HIGH"
    assert result["decision"] == "BLOCK"
    assert result["masked_prompt"] == "Contact [MASKED_DLP]"
    assert result["model_analysis"]["details"][-1]["model"] == "Sensitive Data (DLP)"
    assert "alice@example.com" not in result["masked_prompt"]


def test_no_threat_result_keeps_local_policy_and_combines_model_score() -> None:
    result = analyze_prompt(
        "Explain network security.",
        enable_legacy_model_api=True,
        legacy_model_api_client=_FixedModelClient(_orchestrator()),
    )
    assert result["local_risk_score"] == 0
    assert result["model_risk_score"] == 5
    assert result["risk_score"] == 5
    assert result["decision"] == "ALLOW"
    assert result["model_analysis"]["status"] == "AVAILABLE"


def test_malicious_detail_cannot_be_overridden_by_model_allow_status() -> None:
    response = _orchestrator()
    response["details"][1]["is_malicious"] = True
    result = analyze_prompt(
        "Explain network security.",
        enable_legacy_model_api=True,
        legacy_model_api_client=_FixedModelClient(response),
    )
    assert result["model_analysis"]["overall_status"] == "ALLOW"
    assert result["risk_score"] == 50
    assert result["risk_level"] == "HIGH"
    assert result["decision"] == "BLOCK"


def test_model_failures_are_closed_or_return_review_required_never_allow() -> None:
    client = _FixedModelClient(failure=ModelApiError("TIMEOUT"))
    with pytest.raises(ModelApiError) as raised:
        analyze_prompt(
            "Explain network security.",
            enable_legacy_model_api=True,
            legacy_model_api_client=client,
        )
    assert raised.value.code == "TIMEOUT"

    result = analyze_prompt(
        "Explain network security.",
        enable_legacy_model_api=True,
        legacy_model_api_client=client,
        legacy_model_api_failure_policy="review",
    )
    assert result["decision"] == "WARN"
    assert result["model_analysis"] == {
        "status": "REVIEW_REQUIRED",
        "error_code": "TIMEOUT",
    }

    malformed = _FixedModelClient({
        "overall_status": "ALLOW",
        "max_threat_score": 0.1,
        "details": [],
    })
    result = analyze_prompt(
        "Explain network security.",
        enable_legacy_model_api=True,
        legacy_model_api_client=malformed,
        legacy_model_api_failure_policy="review",
    )
    assert result["decision"] == "WARN"
    assert result["model_analysis"]["error_code"] == "INVALID_RESPONSE"
