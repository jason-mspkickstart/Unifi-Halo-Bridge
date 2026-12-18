-- Settings chosen in the setup screen (JSON values)
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- One row per UniFi console, mapped to a Halo client/site/asset
CREATE TABLE IF NOT EXISTS mappings (
  host_id TEXT PRIMARY KEY,
  host_name TEXT,
  serial TEXT,
  model TEXT,
  client_id INTEGER,
  site_id INTEGER,
  asset_id INTEGER,
  updated_at TEXT
);

-- Last known state per console/device/site, used to detect changes
CREATE TABLE IF NOT EXISTS state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Alerts with their Halo ticket, used for dedupe and auto-resolve
CREATE TABLE IF NOT EXISTS alerts (
  alert_key TEXT PRIMARY KEY,
  rule TEXT NOT NULL,
  host_id TEXT,
  title TEXT,
  ticket_id INTEGER,
  status TEXT NOT NULL,            -- open | resolved
  opened_at TEXT NOT NULL,
  resolved_at TEXT,
  last_seen TEXT
);

CREATE TABLE IF NOT EXISTS log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  level TEXT NOT NULL,             -- info | warn | error
  message TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS log_ts ON log (ts);
