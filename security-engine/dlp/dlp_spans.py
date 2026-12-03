import json
import re
from pathlib import Path

LEX = json.loads((Path(__file__).parent / "data" / "lexicon.json").read_text(encoding="utf-8"))

def _alt(words):
    parts = []
    for w in sorted(words, key=len, reverse=True):
        esc = re.escape(w)
        parts.append(r"\b%s\b" % esc if w.replace(" ", "").isalpha() else esc)
    return "|".join(parts)

# Single definition of PASSWORD_RX
PASSWORD_RX = re.compile(r"(?i)\b(?:%s)\b[ \t]{0,8}(?P<link>%s)?[ \t]{0,8}(?P<value>[^\s,;]{6,})" % (_alt(LEX["password_words"]), _alt(LEX["password_links"])))
NID_CONTEXT = re.compile(r"(?i)\b(?:%s)\b" % "|".join(re.escape(w) for w in LEX["nid_words"]))

def _luhn(number):
    digits = [int(c) for c in number if c.isdigit()]
    if not 13 <= len(digits) <= 19: return False
    total = 0
    for i, x in enumerate(reversed(digits)):
        y = x * 2 if i % 2 == 1 else x
        total += y - 9 if y > 9 else y
    return total % 10 == 0

def _check_card(m, text):
    return _luhn(m.group()) and not NID_CONTEXT.search(text[max(0, m.start() - 40):m.start()])

def _check_nid(m, text):
    return bool(NID_CONTEXT.search(text[max(0, m.start() - 40):m.start() + 10]))

STOP_WORDS = {"required", "incorrect", "invalid", "expired", "wrong", "correct", "missing", "changed", "protected", "reset"}

def _check_password(m, text):
    # Combined condition to avoid unreachable code
    v = m.group("value")
    has_symbol = re.search(r"[^A-Za-z]", v) is not None
    is_not_stop = v.lower() not in STOP_WORDS
    return has_symbol or (bool(m.group("link")) and is_not_stop)

PATTERNS = [
    ("API_KEY", re.compile(r"\b(?:sk|pk|ghp|AKIA)[-_A-Za-z0-9]{16,}\b"), 0, None),
    ("EMAIL", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"), 0, None),
    ("PHONE", re.compile(r"(?<!\d)(?:\+?88)?01[3-9]\d{8}(?!\d)"), 0, None),
    ("CARD", re.compile(r"(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)"), 0, _check_card),
    ("PASSWORD", PASSWORD_RX, "value", _check_password),
    ("NID", re.compile(r"(?<!\d)(?:\d{10}|\d{13}|\d{17})(?!\d)"), 0, _check_nid),
]
SPAN_TO_LABEL = {"CARD": "FINANCIAL", "API_KEY": "CREDENTIAL", "PASSWORD": "CREDENTIAL", "PHONE": "PII", "EMAIL": "PII", "NID": "PII"}

def detect_spans(text):
    found = []
    for span_type, rx, group, check in PATTERNS:
        for m in rx.finditer(text):
            if check and not check(m, text): continue
            start, end = m.span(group)
            if any(not (end <= f["start"] or start >= f["end"]) for f in found): continue
            found.append({"start": start, "end": end, "type": span_type, "source": "regex"})
    return sorted(found, key=lambda s: s["start"])

def analyze(text, model):
    proba = model.predict_proba([text])[0]
    scores = {str(c): float(p) for c, p in zip(model.classes_, proba)}
    ml_label = max(scores, key=scores.get)
    label, decided_by = ml_label, "ml"
    spans = detect_spans(text)
    
    if spans and ml_label == "SAFE":
        label, decided_by = SPAN_TO_LABEL[spans[0]["type"]], "regex_override"
        
    # Ensure threat_score is ALWAYS returned
    threat = 1.0 if spans else round(1.0 - scores.get("SAFE", 0.0), 4)
    
    return {
        "label": label, 
        "confidence": round(scores.get(label, 0.0), 4), 
        "threat_score": threat, 
        "ml_label": ml_label, 
        "decided_by": decided_by, 
        "spans": spans
    }

def redact(text, spans):
    for s in sorted(spans, key=lambda x: -x["start"]):
        text = text[:s["start"]] + "[" + s["type"] + "]" + text[s["end"]:]
    return text
