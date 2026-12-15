# Feature Dictionary — TrustGate Phishing Detection (Task 10 / 11)

All features are computed **strictly offline** from `input.text` (`1..1000` chars) with zero network/DNS calls. Feature extraction is shared identically between training and inference via `phishing_detection.features.extract`.

## 1. Structural & URL Lexical Features (22 Continuous/Indicator Features)
| Index / Name | Type | Description |
|---|---|---|
| `text_len_norm` | float | `min(len(text), 1000) / 1000.0` |
| `url_count` | float | Count of HTTP/HTTPS or schemaless URL-like tokens (capped/scaled) |
| `has_url` | 0/1 | Whether any URL-like token was extracted |
| `max_url_len_norm` | float | Longest extracted URL length / 256 |
| `max_host_len_norm` | float | Longest hostname length / 128 |
| `max_subdomain_count` | float | Max dot-separated subdomain depth beyond base domain / 6 |
| `has_ip_literal` | 0/1 | IPv4 literal in hostname (e.g. `http://192.0.2.10/login`) |
| `has_non_https_url` | 0/1 | Presence of `http://` URL |
| `has_at_in_url` | 0/1 | Presence of `@` authority confusion in URL |
| `has_punycode` | 0/1 | Hostname contains `xn--` IDN homograph prefix |
| `hyphen_count_host` | float | Hyphens in hostname / 8 |
| `digit_ratio_host` | float | Fraction of digits in hostname |
| `special_char_ratio_url` | float | Ratio of `- _ ? = & % @` in URLs |
| `pct_encoding_count` | float | Count of `%XX` encodings / 10 |
| `suspicious_port` | 0/1 | Explicit non-standard port (`:8080`, `:8443`, `:8888`, etc.) |
| `path_depth` | float | Max `/` path segments / 10 |
| `query_param_count` | float | Query parameters count / 10 |
| `suspicious_tld` | 0/1 | Presence of high-abuse synthetic/flagged TLDs (`.tk`, `.xyz`, `.top`, `.click`, `.zip`, `.ru`, `.gq`) |
| `lookalike_token` | 0/1 | Brand-impersonation / hyphenated-brand patterns (`paypa1`, `micros0ft`, `secure-login`, `trustgate-verify`, etc.) |
| `urgency_lure_count` | float | Count of social-engineering urgency cues (`verify`, `suspended`, `urgent`, `confirm`, `password`, `expired`, `click here`, `account locked`) / 6 |
| `credential_lure_count` | float | Count of credential/payment lure cues (`login`, `signin`, `otp`, `banking`, `wallet`, `reset`, `invoice`, `ssn`) / 6 |
| `uppercase_ratio` | float | Fraction of uppercase ASCII characters in text |

## 2. Deterministic Signed Character-Trigram + Token Hashing Features (64 Dimensions)
- Fixed-seed (`murmur/blake2b` deterministic hash) 64-dimensional signed TF-hashed projection over character 3-grams of extracted URLs and lowercased word tokens (`l2`-normalized).
- Total input vector dimension: **86 features**, standardized using training-split mean/std (`scaler_mean`, `scaler_std` saved in model artifact).
