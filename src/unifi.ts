import type { ConsoleInfo, DeviceInfo, Env, SiteInfo, Snapshot, WanMetrics } from "./types";

const BASE = "https://api.ui.com";

async function uiGet(env: Env, path: string): Promise<any> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(BASE + path, {
      headers: { "X-API-KEY": env.UNIFI_API_KEY, Accept: "application/json" },
    });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`Site Manager ${path} returned ${res.status}: ${await res.text()}`);
    return res.json();
  }
  throw new Error(`Site Manager ${path} rate limited`);
}

async function listAll(env: Env, path: string): Promise<any[]> {
  const out: any[] = [];
  let token: string | null = null;
  do {
    const sep = path.includes("?") ? "&" : "?";
    const url = path + sep + "pageSize=200" + (token ? `&nextToken=${encodeURIComponent(token)}` : "");
    const body = await uiGet(env, url);
    out.push(...(body.data ?? []));
    token = body.nextToken || null;
  } while (token);
  return out;
}

const num = (v: any): number | null => (typeof v === "number" && isFinite(v) ? v : null);

// The shape of reportedState varies by UniFi OS version, so read defensively.
function normaliseHost(h: any): ConsoleInfo {
  const rs = h.reportedState ?? {};
  const hw = rs.hardware ?? {};
  const state = String(rs.state ?? "").toLowerCase();
  const online = h.isOnline === true || state === "connected" || state === "online";
  return {
    hostId: h.id,
    name: rs.name || rs.hostname || hw.name || h.id,
    serial: hw.serialno || hw.serialNumber || rs.serialNumber || null,
    mac: (hw.mac || rs.mac || null)?.toUpperCase?.() ?? null,
    model: hw.shortname || hw.name || null,
    ip: h.ipAddress ?? null,
    firmware: rs.version || hw.firmwareVersion || null,
    online,
    lastStateChange: h.lastConnectionStateChange ?? null,
    uptimeSeconds: num(rs.uptime) ?? num(rs.uptimeSeconds),
  };
}

function normaliseSite(s: any): SiteInfo {
  const stats = s.statistics ?? {};
  const counts = stats.counts ?? {};
  return {
    siteId: s.siteId,
    hostId: s.hostId,
    name: s.meta?.desc || s.meta?.name || s.siteId,
    offlineDevices: num(counts.offlineDevice) ?? 0,
    criticalNotifications: num(counts.criticalNotification) ?? 0,
    ispName: stats.ispInfo?.name ?? null,
  };
}

function normaliseDevices(group: any): DeviceInfo[] {
  return (group.devices ?? []).map((d: any) => ({
    hostId: group.hostId,
    hostName: group.hostName,
    id: d.id,
    mac: String(d.mac ?? d.id).toUpperCase(),
    name: d.name || d.model || d.mac,
    model: d.model ?? null,
    online: String(d.status ?? "").toLowerCase() === "online",
    isConsole: d.isConsole === true,
  }));
}

function avg(values: (number | null | undefined)[]): number | null {
  const v = values.filter((x): x is number => typeof x === "number" && isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

async function wanMetrics(env: Env): Promise<WanMetrics[]> {
  const end = new Date();
  const begin = new Date(end.getTime() - 30 * 60 * 1000);
  const q = `?beginTimestamp=${begin.toISOString()}&endTimestamp=${end.toISOString()}`;
  const body = await uiGet(env, "/ea/isp-metrics/5m" + q);
  return (body.data ?? []).map((m: any) => {
    const wans = (m.periods ?? []).map((p: any) => p.data?.wan ?? {});
    const last = wans[wans.length - 1] ?? {};
    return {
      hostId: m.hostId,
      siteId: m.siteId,
      ispName: last.ispName ?? null,
      avgLatencyMs: avg(wans.map((w: any) => w.avgLatency)),
      avgPacketLossPct: avg(wans.map((w: any) => w.packetLoss)),
      uptimePct: avg(wans.map((w: any) => w.uptime)),
    };
  });
}

export async function getSnapshot(env: Env): Promise<Snapshot> {
  const [hosts, sites, deviceGroups] = await Promise.all([
    listAll(env, "/v1/hosts"),
    listAll(env, "/v1/sites"),
    listAll(env, "/v1/devices"),
  ]);
  // ISP metrics are an early access endpoint; don't let it break the whole poll
  let wan: WanMetrics[] = [];
  try {
    wan = await wanMetrics(env);
  } catch (e) {
    console.warn("ISP metrics unavailable", e);
  }
  return {
    consoles: hosts.map(normaliseHost),
    sites: sites.map(normaliseSite),
    devices: deviceGroups.flatMap(normaliseDevices),
    wan,
  };
}

export async function listConsoles(env: Env): Promise<ConsoleInfo[]> {
  return (await listAll(env, "/v1/hosts")).map(normaliseHost);
}
