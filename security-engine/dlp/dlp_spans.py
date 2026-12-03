"""DLP span detection: regex + validation, combined with the ML label."""
import json
import re
from pathlib import Path

LEX = json.loads((Path(__file__).parent / "data" / "lexicon.json").read_text(encoding="utf-8"))


def _alt(words):
    return "|".join(re.escape(w) for w in words)


PASSWORD_RX = re.compile(
    r"(?i)(?:%s)\s*(?:%s)?\s*([^\s,;]{6,})" % (_alt(LEX["password_words"]), _alt(LEX["password_links"])))
NID_CONTEXT = re.compile(r"(?i)\b(?:%s)\b" % _alt(LEX["nid_words"]))

# (type, regex, group). Earlier entries win when spans overlap.
PATTERNS = [
    ("API_KEY", re.compile(r"\b(?:sk|pk|ghp|AKIA)[-_A-Za-z0-9]{16,}\b"), 0),
    ("EMAIL", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"), 0),
    ("PHONE", re.compile(r"(?<!\d)(?:\+?88)?01[3-9]\d{8}(?!\d)"), 0),
    ("CARD", re.compile(r"(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)"), 0),
    ("PASSWORD", PASSWORD_RX, 1),
    ("NID", re.compile(r"(?<!\d)(?:\d{10}|\d{13}|\d{17})(?!\d)"), 0),
]
SPAN_TO_LABEL = {"CARD": "FINANCIAL", "API_KEY": "CREDENTIAL", "PASSWORD": "CREDENTIAL",
                 "PHONE": "PII", "EMAIL": "PII", "NID": "PII"}


def _luhn(number):
    digits = [int(c) for c in number if c.isdigit()]
    total = 0
    for i, x in enumerate(reversed(digits)):
        y = x * 2 if i % 2 == 1 else x
        total += y - 9 if y > 9 else y
    return len(digits) >= 13 and total % 10 == 0


def detect_spans(text):
    found = []
    for span_type, rx, group in PATTERNS:
        for m in rx.finditer(text):
            start, end = m.span(group)
            if span_type == "CARD" and not _luhn(m.group()):
                continue
            if span_type == "NID" and not NID_CONTEXT.search(text[max(0, start - 40):start + 10]):
                continue  # bare digits alone are not treated as an NID
            if any(not (end <= f["start"] or start >= f["end"]) for f in found):
                continue  # overlaps a higher-priority span
            found.append({"start": start, "end": end, "type": span_type, "source": "regex"})
    return sorted(found, key=lambda s: s["start"])


def analyze(text, model):
    """Hybrid: ML label plus regex spans. Regex can only escalate a SAFE verdict."""
    proba = model.predict_proba([text])[0]
    best = proba.argmax()
    label, confidence = model.classes_[best], float(proba[best])
    spans = detect_spans(text)
    if spans and label == "SAFE":
        label, confidence = SPAN_TO_LABEL[spans[0]["type"]], max(confidence, 0.9)
    return {"label": label, "confidence": round(confidence, 4), "spans": spans}


def redact(text, spans):
    for s in sorted(spans, key=lambda x: -x["start"]):
        text = text[:s["start"]] + "[" + s["type"] + "]" + text[s["end"]:]
    return text
