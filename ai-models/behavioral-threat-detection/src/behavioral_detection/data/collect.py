"""Synthetic 5-minute behavioral telemetry generator.

Zero real user PII, emails, tokens, or message contents are generated.
"""

from __future__ import annotations

import random
from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class RawBehavioralRecord:
    record_id: str
    session_group_id: str
    window_index: int
    requests_5m: int
    failed_logins_5m: int
    denied_requests_5m: int
    documents_accessed_5m: int
    scenario: str
    label: int
    is_synthetic: bool = True
    provenance: str = "synthetic-telemetry-generator-v1"

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


def generate_synthetic_sessions(
    total_sessions: int = 720,
    windows_per_session: int = 4,
    anomaly_session_ratio: float = 0.28,
    seed: int = 42,
) -> list[dict[str, object]]:
    rng = random.Random(seed)
    n_anom_sessions = int(round(total_sessions * anomaly_session_ratio))
    n_norm_sessions = total_sessions - n_anom_sessions

    records: list[RawBehavioralRecord] = []

    for s_idx in range(n_norm_sessions):
        session_id = f"sess-norm-{s_idx:04d}"
        profile = rng.choices(["intern", "employee", "admin_busy"], weights=[0.35, 0.45, 0.20])[0]
        for w in range(windows_per_session):
            if profile == "intern":
                req = rng.randint(1, 18)
                failed = 1 if rng.random() < 0.08 else 0
                denied = 1 if rng.random() < 0.14 else (2 if rng.random() < 0.03 else 0)
                docs = rng.randint(0, min(req, 4))
            elif profile == "employee":
                req = rng.randint(3, 38)
                failed = rng.choices([0, 1, 2], weights=[0.88, 0.10, 0.02])[0]
                denied = rng.choices([0, 1, 2], weights=[0.86, 0.11, 0.03])[0]
                docs = rng.randint(0, min(req, 8))
            else:
                # Busy admin baseline (hard negative: high normal volume)
                req = rng.randint(15, 68)
                failed = rng.choices([0, 1, 2], weights=[0.85, 0.12, 0.03])[0]
                denied = rng.choices([0, 1], weights=[0.90, 0.10])[0]
                docs = rng.randint(2, min(req, 13))

            records.append(
                RawBehavioralRecord(
                    record_id=f"{session_id}-w{w}",
                    session_group_id=session_id,
                    window_index=w,
                    requests_5m=req,
                    failed_logins_5m=failed,
                    denied_requests_5m=denied,
                    documents_accessed_5m=docs,
                    scenario=f"normal_{profile}",
                    label=0,
                )
            )

    attack_types = ["credential_stuffing", "rbac_probing", "bulk_exfiltration", "burst_abuse"]
    for s_idx in range(n_anom_sessions):
        session_id = f"sess-anom-{s_idx:04d}"
        attack = attack_types[s_idx % len(attack_types)]
        for w in range(windows_per_session):
            # Include occasional quieter ramp-up window in anomalous sessions (20% normal-like noise)
            if w == 0 and rng.random() < 0.25:
                req = rng.randint(8, 25)
                failed = rng.randint(1, 3)
                denied = rng.randint(1, 3)
                docs = rng.randint(1, 6)
                lbl = 0 if (failed <= 2 and denied <= 2 and docs <= 6) else 1
                scen = f"rampup_{attack}"
            elif attack == "credential_stuffing":
                req = rng.randint(6, 45)
                failed = rng.randint(5, 38)
                denied = rng.randint(0, 3)
                docs = 0 if rng.random() < 0.8 else rng.randint(1, 3)
                lbl = 1
                scen = attack
            elif attack == "rbac_probing":
                req = rng.randint(10, 60)
                failed = rng.randint(0, 3)
                denied = rng.randint(5, min(req, 36))
                docs = rng.randint(0, 4)
                lbl = 1
                scen = attack
            elif attack == "bulk_exfiltration":
                req = rng.randint(18, 95)
                failed = rng.randint(0, 1)
                denied = rng.randint(0, 3)
                docs = rng.randint(16, min(req, 88))
                lbl = 1
                scen = attack
            else:
                # Multi-vector burst abuse
                req = rng.randint(75, 240)
                failed = rng.randint(3, 18)
                denied = rng.randint(4, 24)
                docs = rng.randint(8, 40)
                lbl = 1
                scen = attack

            records.append(
                RawBehavioralRecord(
                    record_id=f"{session_id}-w{w}",
                    session_group_id=session_id,
                    window_index=w,
                    requests_5m=req,
                    failed_logins_5m=failed,
                    denied_requests_5m=denied,
                    documents_accessed_5m=docs,
                    scenario=scen,
                    label=lbl,
                )
            )

    rng.shuffle(records)
    return [r.to_dict() for r in records]
