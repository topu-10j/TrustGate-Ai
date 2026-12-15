# Model Card — TrustGate Behavioral Threat Detection (`behavioral-resmlp-1.0.0`)

- **Owner:** Member 02 (Tasks 14–17)
- **Model ID:** `behavioral`
- **Architecture:** Custom Residual MLP (`Input(10) -> Dense(32, ReLU) + Skip -> Dense(16, ReLU) -> Dense(1, Sigmoid)`) in NumPy (`ai-models/behavioral-threat-detection/src/behavioral_detection/models/architecture.py`).
- **Initialization & Training:** He/Xavier random initialization (`seed=42`), class-weighted BCE (`pos_weight=2.2`), Adam optimizer, zero pretrained weights.
- **Contract Constraints:** Consumes only `{requests_5m, failed_logins_5m, denied_requests_5m, documents_accessed_5m}` at `stage: "behavior"`; emits `BEHAVIORAL_ANOMALY` findings without `start`/`end` spans.
- **Limitations:** Trained on synthetic session-grouped activity telemetry; requires validation and threshold recalibration against live PostgreSQL production telemetry before production enforcement.
