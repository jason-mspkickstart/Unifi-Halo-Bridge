import { DEFAULT_SETTINGS, type Env, type Settings } from "./types";

const now = () => new Date().toISOString();

export async function getSettings(env: Env): Promise<Settings> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'settings'").first<{ value: string }>();
  if (!row) return structuredClone(DEFAULT_SETTINGS);
  const saved = JSON.parse(row.value);
  // merge so new defaults appear after upgrades
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    thresholds: { ...DEFAULT_SETTINGS.thresholds, ...saved.thresholds },
    rules: { ...DEFAULT_SETTINGS.rules, ...saved.rules },
  };
}

export async function saveSettings(env: Env, s: Settings) {
  await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('settings', ?)").bind(JSON.stringify(s)).run();
}

export async function getState<T>(env: Env, key: string): Promise<T | null> {
  const row = await env.DB.prepare("SELECT value FROM state WHERE key = ?").bind(key).first<{ value: string }>();
  return row ? (JSON.parse(row.value) as T) : null;
}

export async function getAllState(env: Env): Promise<Map<string, any>> {
  const { results } = await env.DB.prepare("SELECT key, value FROM state").all<{ key: string; value: string }>();
  return new Map(results.map((r) => [r.key, JSON.parse(r.value)]));
}

export function setStateStmt(env: Env, key: string, value: unknown) {
  return env.DB.prepare("INSERT OR REPLACE INTO state (key, value, updated_at) VALUES (?, ?, ?)").bind(key, JSON.stringify(value), now());
}

export async function log(env: Env, level: "info" | "warn" | "error", message: string, detail?: unknown) {
  await env.DB.prepare("INSERT INTO log (ts, level, message, detail) VALUES (?, ?, ?, ?)")
    .bind(now(), level, message, detail === undefined ? null : typeof detail === "string" ? detail : JSON.stringify(detail))
    .run();
}

export async function pruneLog(env: Env) {
  const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
  await env.DB.prepare("DELETE FROM log WHERE ts < ?").bind(cutoff).run();
}

export interface Mapping {
  host_id: string;
  host_name: string | null;
  serial: string | null;
  model: string | null;
  client_id: number | null;
  site_id: number | null;
  asset_id: number | null;
}

export async function getMappings(env: Env): Promise<Map<string, Mapping>> {
  const { results } = await env.DB.prepare("SELECT * FROM mappings").all<Mapping>();
  return new Map(results.map((m) => [m.host_id, m]));
}

export async function upsertMapping(env: Env, m: Mapping) {
  await env.DB.prepare(
    `INSERT INTO mappings (host_id, host_name, serial, model, client_id, site_id, asset_id, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(host_id) DO UPDATE SET host_name = excluded.host_name, serial = excluded.serial, model = excluded.model,
       client_id = excluded.client_id, site_id = excluded.site_id, asset_id = excluded.asset_id, updated_at = excluded.updated_at`,
  ).bind(m.host_id, m.host_name, m.serial, m.model, m.client_id, m.site_id, m.asset_id, now()).run();
}

export interface AlertRow {
  alert_key: string;
  rule: string;
  host_id: string;
  title: string;
  ticket_id: number | null;
  status: string;
  opened_at: string;
}

export async function openAlerts(env: Env): Promise<Map<string, AlertRow>> {
  const { results } = await env.DB.prepare("SELECT * FROM alerts WHERE status = 'open'").all<AlertRow>();
  return new Map(results.map((a) => [a.alert_key, a]));
}
