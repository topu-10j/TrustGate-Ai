import json
import re
import unicodedata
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
IBAN_CONTEXT = re.compile(r"(?i)\biban\b")
ACCOUNT_RX = re.compile(
    r"(?i)\b(?:bank[ \t]+)?account[ \t]+(?:number\b|no\.?(?=[ \t:]))"
    r"[ \t]{0,8}[:=#]?[ \t]{0,8}(?P<number>\d{8,20})(?!\d)"
)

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

def _valid_iban(value):
    compact = re.sub(r"[ \t]", "", value).upper()
    if not re.fullmatch(r"[A-Z]{2}\d{2}[A-Z0-9]{11,30}", compact):
        return False
    rearranged = compact[4:] + compact[:4]
    remainder = 0
    for char in rearranged:
        digits = char if char.isdigit() else str(ord(char) - ord("A") + 10)
        for digit in digits:
            remainder = (remainder * 10 + int(digit)) % 97
    return remainder == 1

def _check_iban(m, text):
    return bool(re.search(r"(?i)\biban\b[ \t]*[:=]?[ \t]*$",
                          text[max(0, m.start() - 24):m.start()])) and _valid_iban(m.group())

def _check_nid(m, text):
    before = NID_CONTEXT.search(text[max(0, m.start() - 40):m.start()])
    after = re.match(r"(?i)\s*(?:nid|national[ \t]+id|id[ \t]+number|identity[ \t]+number)\b",
                     text[m.end():m.end() + 18])
    return bool(before or after)

def _check_phone(m, _text):
    digits = sum(char.isdigit() for char in m.group("number"))
    return 8 <= digits <= 15

def _check_bangladeshi_phone(m, text):
    context = text[max(0, m.start() - 36):m.start()]
    reference_field = re.search(
        r"(?i)\b(?:project|work|order|build|ticket|invoice|shipment)"
        r"[ \t]+(?:code|id|number|reference)[ \t]*[:=#-]?[ \t]*$",
        context,
    )
    return not reference_field

STOP_WORDS = {"required", "incorrect", "invalid", "expired", "wrong", "correct", "missing", "changed", "protected", "reset"}

def _check_password(m, text):
    # Combined condition to avoid unreachable code
    v = m.group("value")
    has_symbol = re.search(r"[^A-Za-z]", v) is not None
    is_not_stop = v.lower() not in STOP_WORDS
    return has_symbol or (bool(m.group("link")) and is_not_stop)

PATTERNS = [
    ("API_KEY", re.compile(
        r"(?i)(?<![A-Za-z0-9])(?:github_pat_[A-Za-z0-9_]{16,}|"
        r"(?:sk|pk|gh[pousr])[-_][A-Za-z0-9_-]{16,}|"
        r"akia[A-Z0-9]{16}|aiza[A-Za-z0-9_-]{20,}|"
        r"xox[baprs]-[A-Za-z0-9-]{10,}|"
        r"[A-Za-z0-9_-]{8,}\."
        r"[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})"
        r"(?![A-Za-z0-9_-])"), 0, None),
    ("EMAIL", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", re.I), 0, None),
    ("PHONE", re.compile(r"(?<!\d)(?:\+?88)?01[3-9]\d{8}(?!\d)"), 0, _check_bangladeshi_phone),
    ("PHONE", re.compile(
        r"(?i)\b(?:phone|mobile|telephone|tel|contact number)\b[ \t]{0,8}"
        r"(?:is[ \t]{0,8})?[:=]?[ \t]{0,8}"
        r"(?P<number>\+?\d[\d(). -]{6,}\d)"), "number", _check_phone),
    ("CARD", re.compile(r"(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)"), 0, _check_card),
    ("IBAN", re.compile(r"(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?:[ \t]?[A-Z0-9]){11,30}(?![A-Za-z0-9])", re.I), 0, _check_iban),
    ("ACCOUNT", ACCOUNT_RX, "number", None),
    ("PASSWORD", PASSWORD_RX, "value", _check_password),
    ("NID", re.compile(r"(?<!\d)(?:\d{10}|\d{13}|\d{17})(?!\d)"), 0, _check_nid),
]
SPAN_TO_LABEL = {"CARD": "FINANCIAL", "IBAN": "FINANCIAL", "ACCOUNT": "FINANCIAL", "API_KEY": "CREDENTIAL", "PASSWORD": "CREDENTIAL", "PHONE": "PII", "EMAIL": "PII", "NID": "PII"}

def _nfkc_with_source_offsets(text):
    """Normalize compatibility characters while retaining exact source offsets.

    Normalizing one source code point at a time keeps an explicit mapping even
    when NFKC expands a character (for example, full-width ASCII). Findings
    are always returned in offsets into the original Python string.
    """
    normalized = []
    source_offsets = []
    for source_index, char in enumerate(text):
        piece = unicodedata.normalize("NFKC", char)
        normalized.append(piece)
        source_offsets.extend([source_index] * len(piece))
    return "".join(normalized), source_offsets

def detect_spans(text):
    if not isinstance(text, str):
        raise TypeError("DLP input must be text")
    normalized, source_offsets = _nfkc_with_source_offsets(text)
    found = []
    for span_type, rx, group, check in PATTERNS:
        for m in rx.finditer(normalized):
            if check and not check(m, normalized): continue
            norm_start, norm_end = m.span(group)
            if norm_start >= norm_end or norm_end > len(source_offsets):
                continue
            start = source_offsets[norm_start]
            end = source_offsets[norm_end - 1] + 1
            if any(not (end <= f["start"] or start >= f["end"]) for f in found): continue
            found.append({"start": start, "end": end, "type": span_type, "source": "regex"})
    return sorted(found, key=lambda s: s["start"])

def analyze(text, model):
    proba = model.predict_proba([text])[0]
    scores = {str(c): float(p) for c, p in zip(model.classes_, proba)}
    ml_label = max(scores, key=scores.get)
    label, decided_by = ml_label, "ml"
    spans = detect_spans(text)
    
    if spans:
        label, decided_by = SPAN_TO_LABEL[spans[0]["type"]], "regex_override"
        
    # Ensure threat_score is ALWAYS returned
    threat = 1.0 if spans else round(1.0 - scores.get("SAFE", 0.0), 4)
    confidence = 1.0 if spans else scores.get(label, 0.0)
    
    return {
        "label": label, 
        "confidence": round(confidence, 4),
        "threat_score": threat, 
        "ml_label": ml_label, 
        "decided_by": decided_by, 
        "spans": spans
    }

def redact(text, spans):
    for s in sorted(spans, key=lambda x: -x["start"]):
        text = text[:s["start"]] + "[" + s["type"] + "]" + text[s["end"]:]
    return text
