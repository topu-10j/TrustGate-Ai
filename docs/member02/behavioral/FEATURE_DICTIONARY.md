# Feature Dictionary — TrustGate Behavioral Threat Detection (Task 14 / 15)

## 1. Raw Contract Input Features (`contracts/model-request.schema.json`)
| Field | Type | Range | Meaning |
|---|---|---|---|
| `requests_5m` | integer | `>= 0` | Total authenticated/attempted requests in 5-minute window |
| `failed_logins_5m` | integer | `>= 0` | Failed login attempts in 5-minute window |
| `denied_requests_5m` | integer | `>= 0` | RBAC/policy denied requests in 5-minute window |
| `documents_accessed_5m` | integer | `>= 0` | Distinct/total documents accessed in 5-minute window |

## 2. Engineered Features (Identical in Training & Inference via `behavioral_detection.features.extract`)
| Feature | Formula | Rationale |
|---|---|---|
| `log_requests` | `log1p(requests_5m)` | Compresses heavy-tailed request bursts |
| `log_failed_logins` | `log1p(failed_logins_5m)` | Stabilizes brute-force spikes |
| `log_denied_requests` | `log1p(denied_requests_5m)` | Stabilizes authorization probing spikes |
| `log_docs_accessed` | `log1p(documents_accessed_5m)` | Stabilizes bulk exfiltration counts |
| `failed_login_ratio` | `failed_logins_5m / max(1, requests_5m + failed_logins_5m)` | Separates credential stuffing from legitimate high traffic |
| `denied_ratio` | `denied_requests_5m / max(1, requests_5m)` | Separates RBAC probing from normal heavy usage |
| `doc_access_ratio` | `documents_accessed_5m / max(1, requests_5m)` | Separates scraping/exfiltration from normal chat |
| `anomaly_pressure` | `(failed_logins_5m + 2 * denied_requests_5m + 1.5 * documents_accessed_5m) / max(1, requests_5m + 5)` | Combined multi-signal intensity |
| `zero_success_burst` | `1.0 if (failed_logins_5m >= 4 and documents_accessed_5m == 0) else 0.0` | Credential attack indicator |
| `exfil_without_auth_err` | `1.0 if (documents_accessed_5m >= 15 and denied_requests_5m == 0) else 0.0` | Insider bulk-read indicator |

All 10 features are standardized using training-split mean and standard deviation (`scaler_mean`, `scaler_std`).
