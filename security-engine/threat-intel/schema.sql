-- Threat Intelligence indicators table
CREATE TABLE IF NOT EXISTS trustgate_threat_indicators (
    id SERIAL PRIMARY KEY,
    indicator_type TEXT NOT NULL CHECK (indicator_type IN ('url', 'domain', 'ip')),
    indicator_value TEXT NOT NULL,
    source TEXT NOT NULL,
    threat_type TEXT,
    confidence REAL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
    first_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT true,
    UNIQUE(indicator_type, indicator_value, source)
);

CREATE INDEX IF NOT EXISTS idx_threat_indicators_value ON trustgate_threat_indicators(indicator_value);
CREATE INDEX IF NOT EXISTS idx_threat_indicators_type ON trustgate_threat_indicators(indicator_type);
CREATE INDEX IF NOT EXISTS idx_threat_indicators_active ON trustgate_threat_indicators(is_active) WHERE is_active = true;

-- Feed freshness tracking
CREATE TABLE IF NOT EXISTS trustgate_threat_feeds (
    id SERIAL PRIMARY KEY,
    source TEXT NOT NULL UNIQUE,
    last_success_at TIMESTAMPTZ,
    last_attempt_at TIMESTAMPTZ,
    last_error TEXT,
    indicator_count INTEGER DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Audit log for threat intel queries
CREATE TABLE IF NOT EXISTS trustgate_threat_intel_queries (
    id SERIAL PRIMARY KEY,
    query_value TEXT NOT NULL,
    query_type TEXT NOT NULL,
    matched BOOLEAN NOT NULL,
    matched_indicator TEXT,
    source TEXT,
    queried_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Run as the database administrator. The feed runtime owns no application tables.
GRANT CONNECT ON DATABASE trustgate TO trustgate_threat_intel;
GRANT USAGE ON SCHEMA public TO trustgate_threat_intel;
REVOKE CREATE ON SCHEMA public FROM trustgate_threat_intel;
GRANT SELECT, INSERT, UPDATE ON public.trustgate_threat_indicators, public.trustgate_threat_feeds TO trustgate_threat_intel;
GRANT INSERT ON public.trustgate_threat_intel_queries TO trustgate_threat_intel;
GRANT USAGE ON SEQUENCE public.trustgate_threat_indicators_id_seq, public.trustgate_threat_feeds_id_seq,
    public.trustgate_threat_intel_queries_id_seq TO trustgate_threat_intel;
