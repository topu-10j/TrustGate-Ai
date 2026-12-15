"""Feature schema definition for phishing detection (86 deterministic features)."""

STRUCTURAL_FEATURE_NAMES: tuple[str, ...] = (
    "text_len_norm",
    "url_count",
    "has_url",
    "max_url_len_norm",
    "max_host_len_norm",
    "max_subdomain_count",
    "has_ip_literal",
    "has_non_https_url",
    "has_at_in_url",
    "has_punycode",
    "hyphen_count_host",
    "digit_ratio_host",
    "special_char_ratio_url",
    "pct_encoding_count",
    "suspicious_port",
    "path_depth",
    "query_param_count",
    "suspicious_tld",
    "lookalike_token",
    "urgency_lure_count",
    "credential_lure_count",
    "uppercase_ratio",
)

HASH_DIM = 64
TOTAL_FEATURE_DIM = len(STRUCTURAL_FEATURE_NAMES) + HASH_DIM
