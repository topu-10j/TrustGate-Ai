"""Shared feature extraction used identically in training and inference."""

from __future__ import annotations

import hashlib
import math
import re
import numpy as np

from phishing_detection.features.schema import HASH_DIM, TOTAL_FEATURE_DIM
from phishing_detection.features.url_parser import ParsedUrl, extract_urls

_RISKY_TLDS = (".xyz", ".top", ".click", ".tk", ".gq", ".zip")
_LOOKALIKE_PATTERNS = re.compile(
    r"(?:micros0ft|paypa1|g00gle|secure-?update|login-?verify|trustgate-?verify|"
    r"office365-?alert|bank-?secure|sso-?portal|account-?recovery|mfa-?reset|"
    r"billing-?hold|auth-?check|icloud-?support|slack-?oauth)",
    re.IGNORECASE,
)
_URGENCY_WORDS = (
    "urgent", "suspended", "verify", "immediately", "confirm", "expired",
    "click here", "locked", "lockout", "warning", "action required", "mandatory",
)
_CREDENTIAL_WORDS = (
    "login", "signin", "password", "otp", "mfa", "pin", "ssn",
    "banking", "cookie", "credentials", "invoice", "wire", "wallet",
)
_PCT_RE = re.compile(r"%[0-9a-fA-F]{2}")
_WORD_RE = re.compile(r"[a-z0-9_-]{2,}")


def _hash_bucket(token: str) -> tuple[int, float]:
    digest = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
    val = int.from_bytes(digest, "little")
    bucket = val % HASH_DIM
    sign = 1.0 if ((val >> 8) & 1) == 0 else -1.0
    return bucket, sign


def extract_features_with_urls(text: str) -> tuple[np.ndarray, list[ParsedUrl]]:
    """Return an 86-d float32 feature vector and extracted offline URLs."""
    urls = extract_urls(text)
    text_len = max(1, len(text))
    lower_text = text.lower()

    has_url = 1.0 if urls else 0.0
    url_count = min(len(urls), 5) / 5.0
    max_url_len = max((len(u.raw) for u in urls), default=0) / 256.0
    max_host_len = max((len(u.hostname) for u in urls), default=0) / 128.0
    max_sub = max((u.subdomain_depth for u in urls), default=0) / 6.0
    has_ip = 1.0 if any(u.is_ip_literal for u in urls) else 0.0
    has_http = 1.0 if any(u.scheme == "http" for u in urls) else 0.0
    has_at = 1.0 if any(u.has_at for u in urls) else 0.0
    has_puny = 1.0 if any("xn--" in u.hostname for u in urls) else 0.0
    hyphen_host = max((u.hostname.count("-") for u in urls), default=0) / 8.0
    digit_ratio_host = max(
        (sum(c.isdigit() for c in u.hostname) / max(1, len(u.hostname)) for u in urls),
        default=0.0,
    )
    special_ratio_url = max(
        (sum(c in "-_?=&%@" for c in u.raw) / max(1, len(u.raw)) for u in urls),
        default=0.0,
    )
    pct_count = sum(len(_PCT_RE.findall(u.raw)) for u in urls) / 10.0
    suspicious_port = 1.0 if any(u.port is not None and u.port not in (80, 443) for u in urls) else 0.0
    path_depth = max((len([p for p in u.path.split("/") if p]) for u in urls), default=0) / 10.0
    query_params = max((len([q for q in u.query.split("&") if q]) for u in urls), default=0) / 10.0
    suspicious_tld = 1.0 if any(u.hostname.endswith(_RISKY_TLDS) for u in urls) else 0.0
    lookalike = 1.0 if _LOOKALIKE_PATTERNS.search(lower_text) else 0.0
    urgency = min(sum(1 for w in _URGENCY_WORDS if w in lower_text), 6) / 6.0
    credential = min(sum(1 for w in _CREDENTIAL_WORDS if w in lower_text), 6) / 6.0
    upper_ratio = sum(1 for c in text if "A" <= c <= "Z") / text_len

    struct = np.array(
        [
            min(text_len, 1000) / 1000.0,
            url_count,
            has_url,
            min(max_url_len, 2.0),
            min(max_host_len, 2.0),
            min(max_sub, 2.0),
            has_ip,
            has_http,
            has_at,
            has_puny,
            min(hyphen_host, 2.0),
            digit_ratio_host,
            special_ratio_url,
            min(pct_count, 2.0),
            suspicious_port,
            min(path_depth, 2.0),
            min(query_params, 2.0),
            suspicious_tld,
            lookalike,
            urgency,
            credential,
            upper_ratio,
        ],
        dtype=np.float32,
    )

    hashed = np.zeros(HASH_DIM, dtype=np.float32)
    tokens: list[str] = []
    for word in _WORD_RE.findall(lower_text):
        tokens.append(f"w:{word}")
    for u in urls:
        host_q = f"{u.hostname}{u.path}".lower()
        for i in range(max(0, len(host_q) - 2)):
            tokens.append(f"g:{host_q[i:i+3]}")
    for tok in tokens:
        idx, sign = _hash_bucket(tok)
        hashed[idx] += sign

    norm = float(math.sqrt(float(np.dot(hashed, hashed))))
    if norm > 0.0:
        hashed /= norm

    vec = np.concatenate([struct, hashed]).astype(np.float32)
    assert vec.shape == (TOTAL_FEATURE_DIM,)
    return vec, urls


def extract_features_batch(texts: list[str]) -> np.ndarray:
    if not texts:
        return np.zeros((0, TOTAL_FEATURE_DIM), dtype=np.float32)
    return np.vstack([extract_features_with_urls(t)[0] for t in texts])
