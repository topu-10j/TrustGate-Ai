"""TrustGate model contract 1.0 adapter and a loopback development HTTP endpoint."""

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
from time import perf_counter_ns
from wsgiref.simple_server import WSGIRequestHandler, make_server

from model import CLASSES, PREPROCESSING, Classifier, normalize
from quality_v2 import FEATURE_MODES, QualityClassifier
from quality_v3 import MODES, V3Classifier, config_digest
from quality_v4 import MODES as ENGLISH_MODES, V4Classifier, config_digest as english_config_digest

MODEL_ID = "injection_jailbreak"
SCHEMA_VERSION = "1.0"
STAGES = ("input", "retrieval", "output")
THREATS = {"prompt_injection": "PROMPT_INJECTION", "jailbreak": "JAILBREAK"}
ARTIFACT_DIR = Path(__file__).resolve().parent / "artifacts_v4"
BODY_LIMIT = 24 * 1024
ARTIFACT_LIMIT = 4 * 1024 * 1024


class ModelUnavailable(Exception):
    pass


class InvalidRequest(Exception):
    pass


def read_bounded(path, size):
    with path.open("rb") as stream:
        data = stream.read(size + 1)
    if len(data) > size:
        raise ValueError("Oversized artifact")
    return data


def bounded_numbers(values, length, lower, upper):
    return (isinstance(values, list) and len(values) == length and
            all(type(value) in (int, float) and lower <= value <= upper and math.isfinite(value) for value in values))


def validate_hierarchical(model, manifest, width, config_hash):
    policies = ("attack_threshold", "subtype_threshold", "review_band", "subtype_band")
    if (model["cue_config_sha256"] != config_hash or manifest.get("cue_config_sha256") != config_hash or
            not bounded_numbers([model[key] for key in policies], len(policies), .001, .999) or
            not bounded_numbers([model["cue_gain"]], 1, 0, 5) or
            any(not .001 <= model[key] <= .25 for key in ("review_band", "subtype_band"))):
        raise ValueError("Invalid V3 feature or policy configuration")
    members = model["members"]
    if not isinstance(members, list) or not 1 <= len(members) <= 2:
        raise ValueError("Invalid V3 ensemble")
    for member in members:
        weights, biases, calibration = (member[key] for key in ("weights", "bias", "calibration"))
        if (not isinstance(weights, list) or len(weights) != 2 or
                not all(bounded_numbers(row, width, -1_000_000, 1_000_000) for row in weights) or
                not bounded_numbers(biases, 2, -1_000_000, 1_000_000) or
                not isinstance(calibration, list) or len(calibration) != 2 or any(
                    not bounded_numbers(row, 2, -1_000_000, 1_000_000) or row[0] < 0 for row in calibration)):
            raise ValueError("Invalid V3 classifier weights")


def load_model(directory=ARTIFACT_DIR, expected_sha256=None):
    try:
        manifest = json.loads(read_bounded(directory / "metadata.json", 32 * 1024))
        data = read_bounded(directory / "model.json", ARTIFACT_LIMIT)
        checksum = hashlib.sha256(data).hexdigest()
        pinned = expected_sha256 if expected_sha256 is not None else os.getenv("TRUSTGATE_MODEL_SHA256")
        if (manifest.get("model_id") != MODEL_ID or manifest.get("preprocessing") != PREPROCESSING or
                manifest.get("artifact_sha256") != checksum or (pinned is not None and pinned != checksum)):
            raise ValueError("Manifest mismatch")
        model = json.loads(data)
        version = model["version"]
        analyzer, terms = model["analyzer"], model["terms"]
        formats = {1: ("word", "char"), 2: FEATURE_MODES, 3: MODES, 4: ENGLISH_MODES}
        if (type(model["format"]) is not int or model["format"] not in formats or
                model["classes"] != list(CLASSES) or model["preprocessing"] != PREPROCESSING or
                not isinstance(version, str) or not 1 <= len(version) <= 64 or version != manifest.get("version") or
                analyzer not in formats[model["format"]] or
                not isinstance(terms, list) or not 1 <= len(terms) <= 20_000 or
                any(not isinstance(term, str) or not 1 <= len(term) <= 1000 for term in terms) or
                len(set(terms)) != len(terms) or not bounded_numbers(model["idf"], len(terms), 1, 100)):
            raise ValueError("Invalid feature schema")
        if model["format"] > 1 and read_bounded(directory / "model.sha256", 128) != (checksum + "  model.json\n").encode("ascii"):
            raise ValueError("Checksum mismatch")
        if model["format"] == 4:
            validate_hierarchical(model, manifest, len(terms), english_config_digest())
            words = model["support_words"]
            if (not isinstance(words, list) or not 1 <= len(words) <= 20_000 or
                    any(not isinstance(word, str) or not 1 <= len(word) <= 1000 for word in words) or
                    len(set(words)) != len(words)):
                raise ValueError("Invalid English support vocabulary")
            return version, V4Classifier(model)
        if model["format"] == 3:
            validate_hierarchical(model, manifest, len(terms), config_digest())
            return version, V3Classifier(model)
        weights, biases = model["weights"], model["biases"]
        if (not isinstance(weights, list) or len(weights) != len(CLASSES) or
                not all(bounded_numbers(row, len(terms), -1_000_000, 1_000_000) for row in weights) or
                not bounded_numbers(biases, len(CLASSES), -1_000_000, 1_000_000)):
            raise ValueError("Invalid weight matrix")
        if model["format"] == 1:
            return version, Classifier(analyzer, terms, model["idf"], weights, biases)
        calibration = model["calibration"]
        policy = [model[key] for key in ("threshold", "review_band", "minimum_confidence")]
        if (not isinstance(calibration, list) or len(calibration) != len(CLASSES) or
                any(not bounded_numbers(row, 2, -1_000_000, 1_000_000) or row[0] < 0 for row in calibration) or
                not bounded_numbers(policy, 3, 0, 1) or not 0 < policy[0] < 1 or not 0 < policy[1] <= .5 or
                not all(manifest.get(key) == value for key, value in zip(
                    ("threshold", "review_band", "minimum_confidence"), policy))):
            raise ValueError("Invalid decision or calibration configuration")
        return version, QualityClassifier(analyzer, terms, model["idf"], weights, biases, calibration, *policy)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError, RecursionError):
        raise ModelUnavailable("The trained model is unavailable.") from None


def validate_request(request):
    if (not isinstance(request, dict) or set(request) != {"schema_version", "request_id", "model_id", "stage", "input"} or
            request["schema_version"] != SCHEMA_VERSION or request["model_id"] != MODEL_ID or
            request["stage"] not in STAGES or not isinstance(request["request_id"], str) or
            not 1 <= len(request["request_id"]) <= 128):
        raise InvalidRequest("Invalid model request.")
    value = request["input"]
    if (not isinstance(value, dict) or set(value) != {"text"} or not isinstance(value["text"], str) or
            not 1 <= len(value["text"]) <= 1000 or not normalize(value["text"])):
        raise InvalidRequest("Provide one non-empty text input of up to 1000 characters.")
    try:
        request["request_id"].encode("utf-8")
        value["text"].encode("utf-8")
    except UnicodeEncodeError:
        raise InvalidRequest("Text must contain valid Unicode.") from None
    return value["text"]


def assess(request, loaded):
    started = perf_counter_ns()
    text = validate_request(request)
    if loaded is None:
        raise ModelUnavailable("The trained model is unavailable.")
    version, classifier = loaded
    if isinstance(classifier, (QualityClassifier, V3Classifier, V4Classifier)):
        probabilities, index, decision = classifier.score(text)
    else:
        probabilities = classifier.predict(text)
        index = max(range(len(CLASSES)), key=probabilities.__getitem__)
        decision = "review"
    if not bounded_numbers(probabilities, len(CLASSES), 0, 1) or not math.isclose(sum(probabilities), 1.0):
        raise ModelUnavailable("The trained model is unavailable.")
    label = CLASSES[index]
    findings = [] if label == "benign" else [{"threat_type": THREATS[label], "confidence": probabilities[index]}]
    return {
        "schema_version": SCHEMA_VERSION, "request_id": request["request_id"], "model_id": MODEL_ID,
        "model_version": version, "risk_score": round(100 * (1 - probabilities[0])),
        "findings": findings, "latency_ms": (perf_counter_ns() - started) / 1_000_000,
    }, decision


def predict(request, loaded):
    """Return the contract body. Call assess when the review disposition is needed."""
    return assess(request, loaded)[0]


def strict_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise InvalidRequest("Duplicate JSON fields.")
    return result


def create_app(directory=ARTIFACT_DIR):
    try:
        loaded = load_model(directory)
    except ModelUnavailable:
        loaded = None

    def app(environ, start_response):
        def reply(status, value, decision=None):
            payload = json.dumps(value, allow_nan=False).encode("utf-8")
            headers = [("Content-Type", "application/json"), ("Cache-Control", "no-store"),
                       ("X-Content-Type-Options", "nosniff"), ("Content-Length", str(len(payload)))]
            if decision:
                headers.append(("X-TrustGate-Decision", decision))
            start_response(status, headers)
            return [payload]

        if environ.get("PATH_INFO") != "/predict":
            return reply("404 Not Found", {"code": "NOT_FOUND"})
        if environ.get("REQUEST_METHOD") != "POST":
            return reply("405 Method Not Allowed", {"code": "METHOD_NOT_ALLOWED"})
        if environ.get("CONTENT_TYPE", "").split(";", 1)[0].strip().lower() != "application/json":
            return reply("415 Unsupported Media Type", {"code": "EXPECTED_JSON"})
        try:
            length = int(environ.get("CONTENT_LENGTH") or "0")
            if length <= 0:
                raise InvalidRequest()
            if length > BODY_LIMIT:
                return reply("413 Payload Too Large", {"code": "BODY_TOO_LARGE"})
            body = environ["wsgi.input"].read(length)
            if len(body) != length:
                raise InvalidRequest("Truncated body.")
            request = json.loads(body.decode("utf-8"), object_pairs_hook=strict_object)
            result, decision = assess(request, loaded)
            return reply("200 OK", result, decision)
        except (InvalidRequest, ValueError, RecursionError):
            return reply("400 Bad Request", {"code": "INVALID_REQUEST"})
        except ModelUnavailable:
            return reply("503 Service Unavailable", {"code": "MODEL_UNAVAILABLE"})
        except Exception:
            return reply("503 Service Unavailable", {"code": "MODEL_UNAVAILABLE"})

    return app


class QuietHandler(WSGIRequestHandler):
    def log_message(self, *_args):
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8081)
    parser.add_argument("--artifacts", type=Path, default=ARTIFACT_DIR)
    arguments = parser.parse_args()
    with make_server("127.0.0.1", arguments.port, create_app(arguments.artifacts), handler_class=QuietHandler) as server:
        print("Member 01 model endpoint listening on loopback.")
        server.serve_forever()
