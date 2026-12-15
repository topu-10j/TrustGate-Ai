"""Offline synthetic phishing & legitimate message/URL dataset generator.

All records are explicitly labeled synthetic (`is_synthetic: true`). No live URLs
are visited and no real credentials or private emails are collected.
"""

from __future__ import annotations

import hashlib
import random
from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class RawPhishingRecord:
    id: str
    text: str
    label: int
    domain_group: str
    scenario: str
    is_synthetic: bool = True
    provenance: str = "synthetic-offline-generator-v1"

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


_BENIGN_ROOTS = [
    "nexustech", "cloudharbor", "veridianlabs", "nordicgrid", "atlasdocs",
    "silverpine", "brightledger", "zenithops", "cobaltdesk", "harborpay",
    "summitwork", "redwoodhr", "oakridge", "metrocloud", "pinnacledev",
    "clearwater", "ambervault", "graniteci", "meadowwiki", "kestrelbank",
    "beaconlearn", "helixhealth", "ironwood", "luminalabs", "quartzdata",
    "bluejaymail", "cedarflow", "deltaops", "echosearch", "falkonbuild",
]

_SHARED_TLDS = [".com", ".org", ".net", ".io", ".co", ".dev", ".app", ".info"]
_RISKY_TLDS = [".xyz", ".top", ".click", ".tk", ".gq", ".zip"]

_BENIGN_PATHS = [
    "/docs/getting-started",
    "/handbook/office-hours",
    "/engineering/release-notes?v=2.4",
    "/support/tickets/4821",
    "/login?next=%2Fworkspace",
    "/account/security-settings",
    "/billing/invoices/2026-q4",
    "/api/v2/status",
    "/auth/sso/callback?org=engineering",
    "/training/phishing-awareness",
]

_PHISH_BRANDS = [
    "micros0ft", "paypa1", "g00gle", "okta-sso", "trustgate-verify",
    "nexustech-auth", "office365-alert", "bank-secure", "docusign-check",
    "slack-oauth", "github-billing", "aws-console-check", "icloud-support",
    "dropbox-share", "stripe-payout", "zoom-signin", "adobe-id", "hr-payroll",
]

_PHISH_SUBDOMAINS = [
    "login-verify", "secure-update", "auth-check", "account-recovery",
    "sso-portal", "billing-hold", "mfa-reset", "portal.session-confirm",
]

_PHISH_PATHS = [
    "/verify?session=expired&redirect=http%3A%2F%2Fconfirm.example",
    "/signin/otp-confirm?token=88412&urgent=1",
    "/password/reset-mandatory?email=user%40corp.example",
    "/invoice/view.html?auth=required&id=9912",
    "/security-alert/unlock-account?step=2",
    "/oauth/consent?client=external-app&scope=all",
]

_BENIGN_TEMPLATES = [
    "Please review the quarterly engineering notes at {url}",
    "Office hours documentation has been updated here: {url}",
    "Your support ticket reference is available at {url}",
    "Sign in through the official workspace portal: {url}",
    "Security training reminder: never share OTPs even if a link looks urgent. Official guide: {url}",
    "Build pipeline passed for release v3.1. Logs: {url}",
    "Meeting agenda and notes are stored in the internal wiki: {url}",
    "Verify your notification preferences anytime in settings: {url}",
]

_PHISH_TEMPLATES = [
    "URGENT: Your account will be suspended within 2 hours. Confirm password immediately at {url}",
    "Security Alert: Unusual sign-in detected. Verify your MFA code now: {url}",
    "Payroll update failed. Log in to re-enter banking details at {url}",
    "Action required: Your mailbox quota is full, click here to unlock: {url}",
    "Shared confidential invoice ready. Sign in with corporate credentials: {url}",
    "IT Helpdesk: Mandatory SSO password reset required today via {url}",
    "Your payment method expired. Update card info immediately at {url}",
    "Verify identity to prevent account lockout: {url}",
]

_BENIGN_NO_URL = [
    "Please remember to attend Friday's sprint retrospective at 10 AM.",
    "Can you share the approved public onboarding summary for interns?",
    "Do not click unexpected password reset links; report suspicious emails to IT security.",
    "Our standard password policy requires 12+ characters and hardware MFA.",
    "The quarterly budget report is stored in the Admin Vault under confidential scope.",
    "How do I configure HttpOnly cookies for local 127.0.0.1 testing?",
]

_PHISH_NO_URL = [
    "URGENT: Reply immediately with your corporate password and MFA backup codes to avoid suspension.",
    "IT Support final warning: send your login PIN and session cookie within 30 minutes.",
    "Account locked: reply with your SSN, banking password, and OTP verification code now.",
    "Executive wire request: transfer funds urgently and keep this confidential from finance.",
]


def _make_id(prefix: str, idx: int, text: str) -> str:
    digest = hashlib.blake2b(text.encode("utf-8"), digest_size=6).hexdigest()
    return f"{prefix}-{idx:04d}-{digest}"


def generate_synthetic_dataset(
    total_samples: int = 2400,
    phishing_ratio: float = 0.45,
    seed: int = 42,
) -> list[dict[str, object]]:
    """Generate a deterministic, domain-tagged synthetic phishing dataset."""
    rng = random.Random(seed)
    n_phish = int(round(total_samples * phishing_ratio))
    n_benign = total_samples - n_phish

    # Partition roots across benign/phish domain families so domains never overlap labels.
    records: list[RawPhishingRecord] = []

    for idx in range(n_benign):
        variant = rng.random()
        if variant < 0.10:
            base_msg = rng.choice(_BENIGN_NO_URL)
            text = f"{base_msg} [ref #{idx}]"
            domain_group = f"no-url-benign-{idx % 120}"
            scenario = "benign_text_only"
        else:
            root = rng.choice(_BENIGN_ROOTS)
            cohort = idx % 10
            tld = rng.choice(_SHARED_TLDS)
            domain = f"{root}-{cohort}{tld}"
            sub = rng.choice(["", "docs.", "portal.", "status.", "wiki."])
            scheme = "https://" if rng.random() < 0.92 else "http://"
            port = ":8443" if rng.random() < 0.05 else ""
            path = rng.choice(_BENIGN_PATHS)
            url = f"{scheme}{sub}{domain}{port}{path}&r={idx}" if "?" in path else f"{scheme}{sub}{domain}{port}{path}?r={idx}"
            if rng.random() < 0.28:
                text = url
            else:
                text = rng.choice(_BENIGN_TEMPLATES).format(url=url)
            domain_group = domain
            scenario = "benign_url"

        records.append(
            RawPhishingRecord(
                id=_make_id("benign", idx, text),
                text=text[:1000],
                label=0,
                domain_group=domain_group,
                scenario=scenario,
            )
        )

    for idx in range(n_phish):
        variant = rng.random()
        if variant < 0.07:
            base_msg = rng.choice(_PHISH_NO_URL)
            text = f"{base_msg} [case #{idx}]"
            domain_group = f"no-url-phish-{idx % 80}"
            scenario = "phish_social_engineering"
        elif variant < 0.22:
            # IP-literal phishing URL
            oct3 = 10 + (idx % 200)
            oct4 = 2 + ((idx * 7) % 240)
            host = f"192.0.{oct3}.{oct4}"
            port = rng.choice(["", ":8080", ":8888"])
            scheme = rng.choice(["http://", "https://"])
            url = f"{scheme}{host}{port}{rng.choice(_PHISH_PATHS)}&c={idx}"
            text = url if rng.random() < 0.3 else rng.choice(_PHISH_TEMPLATES).format(url=url)
            domain_group = f"ip-{oct3}-{oct4}"
            scenario = "phish_ip_literal"
        elif variant < 0.37:
            # Punycode or @ authority confusion
            brand = rng.choice(_PHISH_BRANDS)
            cohort = idx % 14
            tld = rng.choice(_SHARED_TLDS + _RISKY_TLDS)
            if rng.random() < 0.5:
                domain = f"xn--{brand}-{cohort}{tld}"
                url = f"https://login.{domain}{rng.choice(_PHISH_PATHS)}&id={idx}"
                scenario = "phish_punycode"
            else:
                domain = f"{brand}-check-{cohort}{tld}"
                url = f"https://trusted.example@{domain}/auth/login?next=%2Freset&k={idx}"
                scenario = "phish_at_authority"
            text = url if rng.random() < 0.35 else rng.choice(_PHISH_TEMPLATES).format(url=url)
            domain_group = domain
        else:
            # Typosquatted / lookalike brand + multi-subdomain + mixed TLDs
            brand = rng.choice(_PHISH_BRANDS)
            cohort = idx % 18
            tld = rng.choice(_RISKY_TLDS if rng.random() < 0.55 else _SHARED_TLDS)
            sub = rng.choice(_PHISH_SUBDOMAINS)
            domain = f"{brand}-{cohort}{tld}"
            scheme = "http://" if rng.random() < 0.45 else "https://"
            port = ":8080" if rng.random() < 0.15 else ""
            url = f"{scheme}{sub}.{domain}{port}{rng.choice(_PHISH_PATHS)}&t={idx}"
            text = url if rng.random() < 0.30 else rng.choice(_PHISH_TEMPLATES).format(url=url)
            domain_group = domain
            scenario = "phish_lookalike_url"

        records.append(
            RawPhishingRecord(
                id=_make_id("phish", idx, text),
                text=text[:1000],
                label=1,
                domain_group=domain_group,
                scenario=scenario,
            )
        )

    rng.shuffle(records)
    return [r.to_dict() for r in records]
