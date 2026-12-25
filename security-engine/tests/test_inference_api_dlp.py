import asyncio
import json
import os

import pytest


_test_env = {
    "SERVICE_ROLE": "dlp",
    "MODEL_VERSION": "dlp-test-v1",
    "MODEL_ARTIFACT_PATH": "unused-test-artifact",
    "MODEL_ARTIFACT_SHA256": "0" * 64,
    "MODEL_API_KEY": "synthetic-test-key-0000000000000000",
    "MODEL_API_KEY_FILE": "",
}
_previous_env = {key: os.environ.get(key) for key in _test_env}
os.environ.update(_test_env)
try:
    import inference_api
    from dlp import dlp_service
finally:
    for _key, _value in _previous_env.items():
        if _value is None:
            os.environ.pop(_key, None)
        else:
            os.environ[_key] = _value


class Request:
    def __init__(self, body):
        self.headers = {
            "content-type": "application/json",
            "x-api-key": inference_api.API_KEY.decode("ascii"),
            "content-length": str(len(body)),
        }
        self.body = body

    async def stream(self):
        yield self.body


def call_prediction(monkeypatch, *, text, label, confidence, spans, stage="input"):
    monkeypatch.setattr(
        dlp_service,
        "predict",
        lambda _text: {"label": label, "confidence": confidence, "spans": spans},
    )
    inference_api.STATE["ready"] = True
    body = json.dumps({
        "schema_version": "1.0",
        "request_id": "synthetic-dlp-test",
        "model_id": "dlp",
        "stage": stage,
        "input": {"text": text},
    }).encode()
    return asyncio.run(inference_api.predict(Request(body)))


@pytest.mark.parametrize("stage", ["input", "output"])
@pytest.mark.parametrize(("confidence", "expected_disposition"), [(0.31, None), (0.97, "review")])
def test_unlocalized_non_safe_prediction_uses_existing_review_threshold(monkeypatch, stage, confidence, expected_disposition):
    text = "Synthetic harmless content for a DLP regression check."
    response = call_prediction(
        monkeypatch,
        text=text,
        label="CREDENTIAL",
        confidence=confidence,
        spans=[],
        stage=stage,
    )

    body = json.loads(response.body)
    assert response.status_code == 200
    assert response.headers.get("x-trustgate-decision") == expected_disposition
    assert body["risk_score"] == round(confidence * 100)
    assert body["findings"] == []


@pytest.mark.parametrize(
    ("label", "text", "sensitive_value"),
    [
        ("CREDENTIAL", "Synthetic token: sk-ExampleFixture0000000000000000", "sk-ExampleFixture0000000000000000"),
        ("FINANCIAL", "Synthetic card: 4111111111111111", "4111111111111111"),
    ],
)
def test_localized_sensitive_span_is_preserved_exactly(monkeypatch, label, text, sensitive_value):
    start = text.index(sensitive_value)
    end = start + len(sensitive_value)
    response = call_prediction(
        monkeypatch,
        text=text,
        label=label,
        confidence=0.4,
        spans=[{"start": start, "end": end}],
    )

    body = json.loads(response.body)
    assert "x-trustgate-decision" not in response.headers
    assert [(finding["start"], finding["end"]) for finding in body["findings"]] == [(start, end)]


def test_multiple_localized_spans_are_kept_without_expansion(monkeypatch):
    text = "Synthetic email qa@example.invalid and token sk-ExampleFixture0000000000000000"
    email = "qa@example.invalid"
    token = "sk-ExampleFixture0000000000000000"
    spans = [
        {"start": text.index(email), "end": text.index(email) + len(email)},
        {"start": text.index(token), "end": text.index(token) + len(token)},
    ]
    response = call_prediction(
        monkeypatch,
        text=text,
        label="CREDENTIAL",
        confidence=0.4,
        spans=spans,
    )

    body = json.loads(response.body)
    assert [(finding["start"], finding["end"]) for finding in body["findings"]] == [
        (item["start"], item["end"]) for item in spans
    ]


def test_excessive_localized_spans_fail_closed_instead_of_becoming_whole_text(monkeypatch):
    inference_api.STATE["ready"] = True
    monkeypatch.setattr(
        dlp_service,
        "predict",
        lambda text: {
            "label": "CREDENTIAL",
            "confidence": 0.4,
            "spans": [{"start": index, "end": index + 1} for index in range(129)],
        },
    )
    body = json.dumps({
        "schema_version": "1.0",
        "request_id": "synthetic-dlp-overflow-test",
        "model_id": "dlp",
        "stage": "input",
        "input": {"text": "x" * 200},
    }).encode()

    response = asyncio.run(inference_api.predict(Request(body)))

    assert response.status_code == 503
    assert json.loads(response.body) == {"code": "MODEL_UNAVAILABLE"}
