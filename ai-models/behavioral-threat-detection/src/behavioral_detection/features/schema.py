"""Feature schema for behavioral threat detection (10 engineered features)."""

RAW_FEATURE_NAMES: tuple[str, ...] = (
    "requests_5m",
    "failed_logins_5m",
    "denied_requests_5m",
    "documents_accessed_5m",
)

ENGINEERED_FEATURE_NAMES: tuple[str, ...] = (
    "log_requests",
    "log_failed_logins",
    "log_denied_requests",
    "log_docs_accessed",
    "failed_login_ratio",
    "denied_ratio",
    "doc_access_ratio",
    "anomaly_pressure",
    "zero_success_burst",
    "exfil_without_auth_err",
)

INPUT_DIM = len(ENGINEERED_FEATURE_NAMES)
