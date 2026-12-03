import json
from pathlib import Path
from copy import deepcopy
from jsonschema import Draft202012Validator, ValidationError

ROOT = Path(__file__).resolve().parent

def load(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8-sig"))

REQUEST = load("model-request.schema.json")
RESPONSE = load("model-response.schema.json")

Draft202012Validator.check_schema(REQUEST)
Draft202012Validator.check_schema(RESPONSE)

request_validator = Draft202012Validator(REQUEST)
response_validator = Draft202012Validator(RESPONSE)

THREATS = {
    "injection_jailbreak": {"PROMPT_INJECTION", "JAILBREAK"},
    "phishing": {"PHISHING"},
    "behavioral": {"BEHAVIORAL_ANOMALY"},
    "dlp": {"SENSITIVE_DATA"},
    "document_rag": {"DOCUMENT_INJECTION", "RAG_POISONING"},
}

STAGES = {
    "injection_jailbreak": {"input", "retrieval", "output"},
    "phishing": {"input", "retrieval", "output", "document"},
    "behavioral": {"behavior"},
    "dlp": {"input", "retrieval", "output", "document"},
    "document_rag": {"retrieval", "document"},
}

def validate_request(request):
    request_validator.validate(request)
    if request["stage"] not in STAGES[request["model_id"]]:
        raise ValueError("Invalid model stage")

def validate_pair(request, response):
    validate_request(request)
    response_validator.validate(response)

    model = request["model_id"]

    for field in ("request_id", "model_id", "schema_version"):
        if request[field] != response[field]:
            raise ValueError("Response correlation mismatch")

    text = request["input"].get("text", "")

    for finding in response["findings"]:
        if finding["threat_type"] not in THREATS[model]:
            raise ValueError("Invalid model threat type")

        has_span = "start" in finding and "end" in finding

        if model == "dlp" and not has_span:
            raise ValueError("DLP finding requires a span")

        if model == "behavioral" and has_span:
            raise ValueError("Behavioral finding cannot have a span")

        if has_span:
            if not 0 <= finding["start"] < finding["end"] <= len(text):
                raise ValueError("Invalid finding span")

def fixture(model):
    request = {
        "schema_version": "1.0",
        "request_id": "test-request-001",
        "model_id": model,
        "stage": sorted(STAGES[model])[0],
        "input": {"text": "Synthetic test content"},
    }

    if model == "behavioral":
        request["input"] = {
            "features": {
                "requests_5m": 10,
                "failed_logins_5m": 0,
                "denied_requests_5m": 0,
                "documents_accessed_5m": 2,
            }
        }

    response = {
        "schema_version": "1.0",
        "request_id": request["request_id"],
        "model_id": model,
        "model_version": "fixture-v1",
        "risk_score": 0,
        "findings": [],
        "latency_ms": 10,
    }

    return request, response

def expect_rejected(name, request, response):
    try:
        validate_pair(request, response)
    except (ValidationError, ValueError):
        print("PASS:", name)
        return
    raise AssertionError("Invalid contract accepted: " + name)

if __name__ == "__main__":
    for model in THREATS:
        request, response = fixture(model)
        validate_pair(request, response)
        print("PASS:", model, "valid contract")

    request, response = fixture("dlp")
    response["findings"] = [{
        "threat_type": "SENSITIVE_DATA",
        "confidence": 0.95,
        "start": 0,
        "end": 9,
    }]
    validate_pair(request, response)
    print("PASS: valid DLP span")

    bad = deepcopy(response)
    bad["risk_score"] = 101
    expect_rejected("Invalid risk score", request, bad)

    bad = deepcopy(response)
    bad["request_id"] = "wrong-id"
    expect_rejected("Request ID mismatch", request, bad)

    bad = deepcopy(response)
    bad["findings"][0]["end"] = 9999
    expect_rejected("Out-of-range DLP span", request, bad)

    bad = deepcopy(response)
    del bad["findings"][0]["start"]
    del bad["findings"][0]["end"]
    expect_rejected("Missing DLP span", request, bad)

    bad = deepcopy(response)
    bad["findings"][0]["threat_type"] = "PHISHING"
    expect_rejected("Wrong model threat type", request, bad)

    bad = deepcopy(response)
    bad["raw_secret"] = "synthetic-only"
    expect_rejected("Unexpected sensitive field", request, bad)

    bad = deepcopy(request)
    bad["stage"] = "behavior"
    expect_rejected("Wrong model stage", bad, response)

    request, response = fixture("behavioral")
    request["input"]["text"] = "Unexpected text"
    expect_rejected("Behavioral text rejected", request, response)

    print("SUCCESS: 14/14 contract checks passed")
