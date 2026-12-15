# Dataset Card — TrustGate Behavioral Threat Detection (Task 14)

**Owner:** Member 02  
**Status:** Documented (Synthetic Telemetry Dataset — Labeled Explicitly Synthetic)

## 1. Provenance & Privacy Minimization
- **Source:** 100% **synthetic 5-minute account-activity window telemetry** generated offline by `ai-models/behavioral-threat-detection/src/behavioral_detection/data/collect.py`.
- **Privacy:** Zero real user emails, passwords, tokens, IP addresses, or message contents are collected or stored. Each synthetic session belongs to a pseudonymous `session_group_id`.

## 2. Label Policy & Contract Alignment
- Aligned strictly to `contracts/model-response.schema.json`:
  - `0` = Normal baseline activity (low/moderate request rates, occasional single typo login failure, normal document reads).
  - `1` = `BEHAVIORAL_ANOMALY` covering realistic enterprise threat profiles:
    - **Credential Stuffing / Brute Force:** high `failed_logins_5m` relative to `requests_5m`.
    - **Authorization Probing / Privilege Abuse:** elevated `denied_requests_5m` or high denial ratio.
    - **Bulk Data Exfiltration:** abnormal spike in `documents_accessed_5m` (including low-and-slow automated scraping).
    - **API Burst / Abuse:** extreme `requests_5m` coupled with failures/denials.

## 3. Window-Aware Split & Leakage Prevention
- Records are generated with `session_group_id` and `window_index` and split by `session_group_id` into `train` (`70%`), `validation` (`15%`), and `test` (`15%`) so correlated windows from the same synthetic actor/burst never span train and test.
- Imbalanced class distribution (~25% anomalous, ~75% normal) reflects realistic skew without trivial 50/50 leakage.

## 4. Limitations
- Synthetic distributions cannot replace production telemetry from real enterprise users over weeks of operation; threshold calibration and drift monitoring would be required before production deployment.
