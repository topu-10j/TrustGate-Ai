"""Focused DLP API regressions; runnable with stdlib unittest in the model image."""
import asyncio
import json
import os
import unittest
from unittest.mock import patch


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
    from dlp.dlp_spans import analyze, detect_spans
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


class DlpInferenceApiTests(unittest.TestCase):
    def predict(self, text, label, confidence, spans, stage="input"):
        body = json.dumps({
            "schema_version": "1.0", "request_id": "synthetic-dlp-test",
            "model_id": "dlp", "stage": stage, "input": {"text": text},
        }).encode()
        inference_api.STATE["ready"] = True
        with patch.object(dlp_service, "predict", return_value={
            "label": label, "confidence": confidence, "spans": spans,
        }):
            return asyncio.run(asyncio.wait_for(inference_api.predict(Request(body)), timeout=5))

    def test_unlocalized_harmless_input_and_output_do_not_get_masked(self):
        for stage, text, confidence in (
            ("input", "What is the project deadline?", 0.34),
            ("output", "The project deadline is Friday.", 0.28),
        ):
            with self.subTest(stage=stage):
                response = self.predict(text, "CREDENTIAL", confidence, [], stage)
                body = json.loads(response.body)
                self.assertEqual(response.status_code, 200)
                self.assertNotIn("x-trustgate-decision", response.headers)
                self.assertEqual(body["findings"], [])
                self.assertLess(body["risk_score"], 50)

    def test_high_risk_unlocalized_prediction_remains_review(self):
        response = self.predict("Synthetic ordinary sentence.", "CREDENTIAL", 0.97, [], "output")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["x-trustgate-decision"], "review")
        self.assertEqual(json.loads(response.body)["findings"], [])

    def test_synthetic_credential_and_financial_spans_remain_exact(self):
        cases = (
            ("Synthetic token: sk-ExampleFixture0000000000000000", "sk-ExampleFixture0000000000000000", "CREDENTIAL"),
            ("Synthetic card: 4111111111111111", "4111111111111111", "FINANCIAL"),
        )
        for text, value, label in cases:
            with self.subTest(label=label):
                start = text.index(value)
                response = self.predict(text, label, 0.4, [{"start": start, "end": start + len(value)}])
                findings = json.loads(response.body)["findings"]
                self.assertEqual([(f["start"], f["end"]) for f in findings], [(start, start + len(value))])

    def test_multiple_spans_are_not_expanded(self):
        text = "Synthetic email qa@example.invalid and token sk-ExampleFixture0000000000000000"
        values = ("qa@example.invalid", "sk-ExampleFixture0000000000000000")
        spans = [{"start": text.index(v), "end": text.index(v) + len(v)} for v in values]
        response = self.predict(text, "CREDENTIAL", 0.4, spans)
        findings = json.loads(response.body)["findings"]
        self.assertEqual([(f["start"], f["end"]) for f in findings], [(s["start"], s["end"]) for s in spans])

    def test_too_many_spans_fail_closed(self):
        text = "x" * 200
        spans = [{"start": i, "end": i + 1} for i in range(129)]
        response = self.predict(text, "CREDENTIAL", 0.4, spans)
        self.assertEqual(response.status_code, 503)
        self.assertEqual(json.loads(response.body), {"code": "MODEL_UNAVAILABLE"})

    def test_nfkc_credentials_map_back_to_original_unicode_offsets(self):
        text = "Synthetic token: ｓｋ－ExampleFixture0000000000000000"
        value = "ｓｋ－ExampleFixture0000000000000000"
        start = text.index(value)
        findings = detect_spans(text)
        self.assertEqual([(f["start"], f["end"], f["type"]) for f in findings],
                         [(start, start + len(value), "API_KEY")])

    def test_multiple_findings_preserve_each_exact_span(self):
        values = ("qa@example.invalid", "4111111111111111", "01" + "7" + "12345678")
        text = "Email " + values[0] + "; card " + values[1] + "; phone " + values[2]
        findings = detect_spans(text)
        actual = [(f["start"], f["end"], f["type"]) for f in findings]
        expected = [(text.index(values[0]), text.index(values[0]) + len(values[0]), "EMAIL"),
                    (text.index(values[1]), text.index(values[1]) + len(values[1]), "CARD"),
                    (text.index(values[2]), text.index(values[2]) + len(values[2]), "PHONE")]
        self.assertEqual(actual, expected)

    def test_overlapping_password_and_api_key_return_only_value_span(self):
        value = "sk-ExampleFixture0000000000000000"
        text = "password: " + value
        findings = detect_spans(text)
        self.assertEqual([(f["start"], f["end"], f["type"]) for f in findings],
                         [(text.index(value), text.index(value) + len(value), "API_KEY")])

    def test_malformed_non_text_input_is_rejected(self):
        with self.assertRaises(TypeError):
            detect_spans(None)

    def test_common_provider_key_shapes_are_detected_exactly(self):
        values = (
            "AKIA1234567890ABCD12",
            "AIzaSyExampleFixture0000000000000000000",
            "github_pat_ExampleFixture0000000000000000",
        )
        for value in values:
            with self.subTest(shape=value[:4]):
                text = "Synthetic credential: " + value
                findings = detect_spans(text)
                self.assertEqual([(f["start"], f["end"]) for f in findings],
                                 [(text.index(value), text.index(value) + len(value))])

    def test_phone_context_detects_international_number_without_expanding(self):
        value = "+1 (202) 555-0143"
        text = "Synthetic phone: " + value + "."
        findings = detect_spans(text)
        self.assertEqual([(f["start"], f["end"], f["type"]) for f in findings],
                         [(text.index(value), text.index(value) + len(value), "PHONE")])

    def test_generic_identifier_is_not_treated_as_national_id(self):
        text = "Build id 1234567890"
        self.assertEqual(detect_spans(text), [])

    def test_financial_account_and_valid_iban_have_exact_spans(self):
        cases = (
            ("Synthetic account number: 12345678901234", "12345678901234", "ACCOUNT"),
            ("Synthetic bank account no. 12345678901234", "12345678901234", "ACCOUNT"),
            ("Synthetic IBAN: DE89 3704 0044 0532 0130 00", "DE89 3704 0044 0532 0130 00", "IBAN"),
        )
        for text, value, kind in cases:
            with self.subTest(kind=kind):
                self.assertEqual(detect_spans(text), [{
                    "start": text.index(value), "end": text.index(value) + len(value),
                    "type": kind, "source": "regex",
                }])

    def test_invalid_iban_and_unlabelled_account_like_number_are_clear(self):
        self.assertEqual(detect_spans("Synthetic IBAN: DE89 3704 0044 0532 0130 01"), [])
        self.assertEqual(detect_spans("Build reference 12345678901234"), [])

    def test_phone_shaped_project_reference_is_not_masked(self):
        self.assertEqual(detect_spans("Project code 01712345678 is a warehouse reference."), [])

    def test_nid_context_before_and_after_unicode_normalized_value(self):
        value = "１２３４５６７８９０"
        for text in (f"NID {value}", f"{value} National ID"):
            with self.subTest(text=text):
                start = text.index(value)
                self.assertEqual(detect_spans(text), [{
                    "start": start, "end": start + len(value), "type": "NID", "source": "regex",
                }])

    def test_exact_span_category_overrides_conflicting_classifier_label(self):
        class Model:
            classes_ = ["CREDENTIAL", "FINANCIAL", "PII", "SAFE"]

            def predict_proba(self, _texts):
                return [[0.05, 0.05, 0.10, 0.80]]

        value = "4111111111111111"
        text = "Synthetic card: " + value
        result = analyze(text, Model())
        self.assertEqual(result["label"], "FINANCIAL")
        self.assertEqual(result["ml_label"], "SAFE")
        self.assertEqual(result["decided_by"], "regex_override")
        self.assertEqual(result["confidence"], 1.0)
        self.assertEqual(result["spans"], [{"start": text.index(value),
                                           "end": text.index(value) + len(value),
                                           "type": "CARD", "source": "regex"}])


if __name__ == "__main__":
    unittest.main()
