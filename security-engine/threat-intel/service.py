"""Threat Intelligence Service — URLhaus + ThreatFox feeds."""
from __future__ import annotations

import json
import logging
import os
import re
import ssl
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import urlsplit

import psycopg2
from psycopg2.extras import RealDictCursor, execute_values

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("trustgate.threat_intel")

DB_CONFIG = {
    "host": os.environ.get("PGHOST", "postgres"),
    "port": int(os.environ.get("PGPORT", "5432")),
    "dbname": os.environ.get("PGDATABASE", "trustgate"),
    "user": os.environ.get("PGUSER", "trustgate_threat_intel"),
    "password": os.environ.get("PGPASSWORD", ""),
    "sslmode": os.environ.get("PGSSLMODE", "verify-full"),
    "sslrootcert": os.environ.get("PGSSLROOTCERT"),
    "connect_timeout": 5,
    "options": "-c statement_timeout=5000",
}

FETCH_TIMEOUT = 10
MAX_FEED_BYTES = 8 * 1024 * 1024
MAX_INDICATORS = 5000
URLHAUS_API_URL = "https://urlhaus-api.abuse.ch/v1/urls/recent/"
THREATFOX_API_URL = "https://threatfox-api.abuse.ch/api/v1/"

INDICATOR_TYPES = {
    "url": re.compile(r"^https?://[^\s]+$", re.IGNORECASE),
    "domain": re.compile(r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$", re.IGNORECASE),
    "ip": re.compile(r"^(\d{1,3}\.){3}\d{1,3}$"),
}


def classify_indicator(value: str) -> Optional[str]:
    value = value.strip()
    if len(value) > 2048 or any(ord(char) < 32 or ord(char) == 127 for char in value):
        return None
    if INDICATOR_TYPES["url"].fullmatch(value):
        try:
            parts = urlsplit(value)
            return "url" if parts.hostname and parts.username is None else None
        except ValueError:
            return None
    if INDICATOR_TYPES["ip"].match(value):
        parts = [int(p) for p in value.split(".")]
        return "ip" if all(0 <= p <= 255 for p in parts) else None
    if INDICATOR_TYPES["domain"].match(value):
        return "domain"
    return None


def get_connection():
    return psycopg2.connect(**DB_CONFIG)


class RejectFeedRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def read_feed(request):
    tls = urllib.request.HTTPSHandler(context=ssl.create_default_context())
    opener = urllib.request.build_opener(tls, RejectFeedRedirect())
    with opener.open(request, timeout=FETCH_TIMEOUT) as response:
        payload = response.read(MAX_FEED_BYTES + 1)
    if len(payload) > MAX_FEED_BYTES:
        raise ValueError("Feed exceeds response limit")
    return json.loads(payload)


def fetch_urlhaus() -> list[dict]:
    """Fetch URLhaus recent malware URLs via keyed API."""
    auth_key = os.environ.get("URLHAUS_AUTH_KEY", "")
    if not auth_key:
        log.warning("URLhaus skipped: URLHAUS_AUTH_KEY not set")
        raise RuntimeError("Feed credentials unavailable")
    indicators = []
    try:
        req = urllib.request.Request(
            URLHAUS_API_URL,
            headers={"Auth-Key": auth_key},
            method="GET",
        )
        body = read_feed(req)
        for entry in body.get("urls", [])[:MAX_INDICATORS]:
            url = entry.get("url") if isinstance(entry, dict) else None
            if isinstance(url, str) and classify_indicator(url) == "url":
                url = url.strip()
                indicators.append({
                    "indicator_type": "url",
                    "indicator_value": url,
                    "source": "urlhaus",
                    "threat_type": "malware",
                    "confidence": 0.9,
                    "expires_at": None,
                })
    except Exception as exc:
        log.error("URLhaus fetch failed: %s", type(exc).__name__)
        raise RuntimeError("Feed fetch unavailable") from None
    log.info("URLhaus: %d indicators fetched", len(indicators))
    return indicators


def fetch_threatfox() -> list[dict]:
    """Fetch ThreatFox IOCs via API (requires auth key)."""
    auth_key = os.environ.get("THREATFOX_AUTH_KEY", "")
    if not auth_key:
        log.warning("ThreatFox skipped: THREATFOX_AUTH_KEY not set")
        raise RuntimeError("Feed credentials unavailable")
    indicators = []
    try:
        payload = json.dumps({"query": "get_iocs", "days": 1}).encode()
        req = urllib.request.Request(
            THREATFOX_API_URL,
            data=payload,
            headers={"Content-Type": "application/json", "Auth-Key": auth_key},
            method="POST",
        )
        body = read_feed(req)
        for ioc in body.get("data", [])[:MAX_INDICATORS]:
            value = ioc.get("ioc") if isinstance(ioc, dict) else None
            if not isinstance(value, str):
                continue
            value = value.strip()
            itype = classify_indicator(value)
            if not itype:
                continue
            indicators.append({
                "indicator_type": itype,
                "indicator_value": value,
                "source": "threatfox",
                "threat_type": ioc.get("threat_type", "unknown"),
                "confidence": 0.85,
                "expires_at": None,
            })
    except Exception as exc:
        log.error("ThreatFox fetch failed: %s", type(exc).__name__)
        raise RuntimeError("Feed fetch unavailable") from None
    log.info("ThreatFox: %d indicators fetched", len(indicators))
    return indicators


def upsert_indicators(indicators: list[dict], source: str):
    """Insert or update indicators."""
    if not indicators:
        return 0
    with get_connection() as conn:
        with conn.cursor() as cur:
            values = [
                (i["indicator_type"], i["indicator_value"], i["source"],
                 i.get("threat_type"), i.get("confidence", 0.5), i.get("expires_at"))
                for i in indicators
            ]
            execute_values(
                cur,
                """INSERT INTO trustgate_threat_indicators
                   (indicator_type, indicator_value, source, threat_type, confidence, expires_at)
                   VALUES %s
                   ON CONFLICT (indicator_type, indicator_value, source) DO UPDATE
                   SET last_seen = now(), confidence = EXCLUDED.confidence, is_active = true""",
                values,
            )
            cur.execute(
                """INSERT INTO trustgate_threat_feeds (source, last_success_at, last_attempt_at, indicator_count, updated_at)
                   VALUES (%s, now(), now(), %s, now())
                   ON CONFLICT (source) DO UPDATE
                   SET last_success_at = now(), last_attempt_at = now(), indicator_count = %s, last_error = NULL, updated_at = now()""",
                (source, len(indicators), len(indicators)),
            )
        conn.commit()
    return len(indicators)


def check_indicator(value: str) -> dict:
    """Check if a URL/domain/IP matches any threat indicator."""
    itype = classify_indicator(value)
    if not itype:
        return {"matched": False, "indicator_type": None, "error": "Invalid indicator"}
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """SELECT indicator_value, source, threat_type, confidence, last_seen
                   FROM trustgate_threat_indicators
                   WHERE indicator_type = %s AND indicator_value = %s AND is_active = true
                     AND (expires_at IS NULL OR expires_at > now())
                   ORDER BY last_seen DESC LIMIT 1""",
                (itype, value.strip()),
            )
            row = cur.fetchone()
            # Audit log
            cur.execute(
                """INSERT INTO trustgate_threat_intel_queries (query_value, query_type, matched, matched_indicator, source)
                   VALUES (%s, %s, %s, %s, %s)""",
                ("[redacted]", itype, bool(row), None, row["source"] if row else None),
            )
        conn.commit()
    if row:
        return {"matched": True, "indicator_type": itype, "matched_indicator": row["indicator_value"],
                "source": row["source"], "threat_type": row["threat_type"],
                "confidence": row["confidence"], "last_seen": row["last_seen"].isoformat()}
    return {"matched": False, "indicator_type": itype}


def feed_health() -> dict:
    """Return feed freshness status."""
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT source, last_success_at, last_attempt_at, last_error, indicator_count FROM trustgate_threat_feeds")
            rows = cur.fetchall()
    feeds = {}
    for row in rows:
        age_hours = None
        if row["last_success_at"]:
            age = datetime.now(timezone.utc) - row["last_success_at"]
            age_hours = round(age.total_seconds() / 3600, 2)
        feeds[row["source"]] = {
            "last_success_at": row["last_success_at"].isoformat() if row["last_success_at"] else None,
            "last_error": row["last_error"],
            "indicator_count": row["indicator_count"],
            "age_hours": age_hours,
            "fresh": age_hours is not None and age_hours < 24,
        }
    return feeds


def refresh_all() -> dict:
    """Fetch all feeds and store."""
    results = {}
    for name, fetcher in [("urlhaus", fetch_urlhaus), ("threatfox", fetch_threatfox)]:
        t0 = time.time()
        try:
            indicators = fetcher()
            count = upsert_indicators(indicators, name)
            results[name] = {"fetched": count, "latency_ms": round((time.time() - t0) * 1000, 2)}
        except Exception as exc:
            log.error("Refresh %s failed: %s", name, type(exc).__name__)
            with get_connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """INSERT INTO trustgate_threat_feeds (source, last_attempt_at, last_error, updated_at)
                           VALUES (%s, now(), %s, now())
                           ON CONFLICT (source) DO UPDATE SET last_attempt_at = now(), last_error = %s, updated_at = now()""",
                        (name, type(exc).__name__, type(exc).__name__),
                    )
                conn.commit()
            results[name] = {"error": type(exc).__name__}
    return results


if __name__ == "__main__":
    print(json.dumps(refresh_all(), indent=2))
