CREATE TABLE IF NOT EXISTS node_reporters (
    node_id TEXT PRIMARY KEY NOT NULL,
    reporting_key TEXT UNIQUE NOT NULL,
    permanent_name TEXT,
    site TEXT UNIQUE CHECK (site IS NULL OR site = 'sfo3'),
    observed_at INTEGER NOT NULL DEFAULT 0,
    report TEXT,
    CHECK (site IS NOT NULL OR length(trim(permanent_name)) BETWEEN 3 AND 32)
);
CREATE INDEX IF NOT EXISTS node_reports_time ON node_reporters (observed_at);
