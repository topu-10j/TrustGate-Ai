"""Offline URL parser for phishing analysis (never performs network calls)."""

from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

_URL_PATTERN = re.compile(
    r"(?:https?://[^\s<>\"']+|(?:www\.)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:/[^\s<>\"']*)?)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class ParsedUrl:
    raw: str
    start: int
    end: int
    scheme: str
    hostname: str
    port: int | None
    path: str
    query: str
    has_at: bool
    is_ip_literal: bool
    subdomain_depth: int


def _is_ip(host: str) -> bool:
    if not host:
        return False
    stripped = host.strip("[]")
    try:
        ipaddress.ip_address(stripped)
        return True
    except ValueError:
        return False


def extract_urls(text: str) -> list[ParsedUrl]:
    """Extract URL tokens and Unicode code-point offsets strictly offline."""
    results: list[ParsedUrl] = []
    for match in _URL_PATTERN.finditer(text):
        raw = match.group(0).rstrip(".,);!?'\"")
        end = match.start() + len(raw)
        candidate = raw if "://" in raw else f"http://{raw}"
        try:
            parts = urlsplit(candidate)
        except ValueError:
            continue
        netloc = parts.netloc
        has_at = "@" in netloc
        host_port = netloc.rsplit("@", 1)[-1]
        hostname = (parts.hostname or host_port.split(":", 1)[0]).lower()
        try:
            port = parts.port
        except ValueError:
            port = None
        ip_lit = _is_ip(hostname)
        labels = [lbl for lbl in hostname.split(".") if lbl]
        sub_depth = 0 if ip_lit else max(0, len(labels) - 2)
        results.append(
            ParsedUrl(
                raw=raw,
                start=match.start(),
                end=end,
                scheme=parts.scheme.lower() if "://" in raw else "",
                hostname=hostname,
                port=port,
                path=parts.path or "",
                query=parts.query or "",
                has_at=has_at,
                is_ip_literal=ip_lit,
                subdomain_depth=sub_depth,
            )
        )
    return results
