"""Threat Intelligence API — FastAPI service."""
from __future__ import annotations

import hmac
import os
from fastapi import FastAPI, HTTPException, Header
from pydantic import BaseModel, Field, ConfigDict
from typing import Optional

from service import check_indicator, feed_health, refresh_all

app = FastAPI(title="TrustGate Threat Intelligence API", docs_url=None, redoc_url=None)

API_KEY = os.environ.get("THREAT_INTEL_API_KEY", "").strip()


def verify_key(x_api_key: Optional[str] = Header(default=None)):
    if not API_KEY:
        raise HTTPException(status_code=503, detail="Threat Intelligence authentication unavailable")
    if not x_api_key or not hmac.compare_digest(x_api_key.encode(), API_KEY.encode()):
        raise HTTPException(status_code=401, detail="Unauthorized")


class IndicatorQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    value: str = Field(min_length=1, max_length=2048)



@app.get("/health")
def health():
    feeds = feed_health()
    fresh = all(f["fresh"] for f in feeds.values()) if feeds else False
    return {"status": "healthy" if fresh else "degraded", "feeds": feeds}


@app.post("/check")
def check(query: IndicatorQuery, x_api_key: Optional[str] = Header(default=None)):
    verify_key(x_api_key)
    return check_indicator(query.value)


@app.post("/refresh")
def refresh(x_api_key: Optional[str] = Header(default=None)):
    verify_key(x_api_key)
    return refresh_all()
