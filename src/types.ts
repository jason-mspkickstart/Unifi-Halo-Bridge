export interface Env {
  DB: D1Database;
  HALO_URL: string;
  HALO_TENANT?: string;
  UNIFI_API_KEY: string;
  HALO_CLIENT_ID: string;
  HALO_CLIENT_SECRET: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
}

export interface RuleConfig {
  enabled: boolean;
  priorityId: number | null;
}

export interface Settings {
  ticketTypeId: number | null;
  assetTypeId: number | null;
  serialFieldId: number | null;
  modelFieldId: number | null;
  unmappedClientId: number | null;
  unmappedSiteId: number | null;
  autoResolve: boolean;
  resolvedStatusId: number | null;
  autoCreateAssets: boolean;
  thresholds: {
    consoleOfflineMinutes: number;   // how long Site Manager must report offline
    deviceOfflinePolls: number;      // polls in a row before a device alert
    wanUptimePct: number;            // below this over the last 30 mins = degraded
    wanLatencyMs: number;            // above this average over 30 mins = degraded
    wanPacketLossPct: number;        // above this average over 30 mins = degraded
  };
  rules: {
    consoleOffline: RuleConfig;
    deviceOffline: RuleConfig;
    wanFailover: RuleConfig;
    wanDegraded: RuleConfig;
    gatewayReboot: RuleConfig;
    criticalNotifications: RuleConfig;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  // Tenant-specific IDs are chosen in the setup screen, never hard-coded
  ticketTypeId: null,
  assetTypeId: null,
  serialFieldId: null,
  modelFieldId: null,
  unmappedClientId: null,
  unmappedSiteId: null,
  autoResolve: true,
  resolvedStatusId: null,
  autoCreateAssets: true,
  thresholds: {
    consoleOfflineMinutes: 5,
    deviceOfflinePolls: 2,
    wanUptimePct: 98,
    wanLatencyMs: 150,
    wanPacketLossPct: 5,
  },
  rules: {
    consoleOffline: { enabled: true, priorityId: null },
    deviceOffline: { enabled: true, priorityId: null },
    wanFailover: { enabled: true, priorityId: null },
    wanDegraded: { enabled: true, priorityId: null },
    gatewayReboot: { enabled: true, priorityId: null },
    criticalNotifications: { enabled: false, priorityId: null },
  },
};

export interface ConsoleInfo {
  hostId: string;
  name: string;
  serial: string | null;
  mac: string | null;
  model: string | null;
  ip: string | null;
  firmware: string | null;
  online: boolean;
  lastStateChange: string | null;
  uptimeSeconds: number | null;
}

export interface SiteInfo {
  siteId: string;
  hostId: string;
  name: string;
  offlineDevices: number;
  criticalNotifications: number;
  ispName: string | null;
}

export interface DeviceInfo {
  hostId: string;
  hostName: string;
  id: string;
  mac: string;
  name: string;
  model: string | null;
  online: boolean;
  isConsole: boolean;
}

export interface WanMetrics {
  hostId: string;
  siteId: string;
  ispName: string | null;
  avgLatencyMs: number | null;
  avgPacketLossPct: number | null;
  uptimePct: number | null;
}

export interface Snapshot {
  consoles: ConsoleInfo[];
  sites: SiteInfo[];
  devices: DeviceInfo[];
  wan: WanMetrics[];
}

export interface AlertRequest {
  key: string;
  rule: keyof Settings["rules"];
  hostId: string;
  title: string;
  details: string;
  /** one-off alerts (e.g. reboot) are never auto-resolved */
  oneOff?: boolean;
}
