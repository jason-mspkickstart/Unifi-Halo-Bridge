import type { AlertRequest, Settings, Snapshot } from "./types";

export interface RuleResult {
  /** alerts that are currently true (new ones get a ticket, existing ones are left alone) */
  active: AlertRequest[];
  /** state to persist for next poll */
  state: Record<string, unknown>;
}

/**
 * Pure function: given this poll's snapshot and last poll's state, work out which
 * alerts are true right now. Anything open in the DB but not in `active` has recovered.
 */
export function evaluate(snap: Snapshot, prev: Map<string, any>, s: Settings): RuleResult {
  const active: AlertRequest[] = [];
  const state: Record<string, unknown> = {};
  const t = s.thresholds;
  const nowMs = Date.now();
  const offlineHosts = new Set<string>();

  // 1. Console offline (Site Manager already debounces; we add a minimum age)
  for (const c of snap.consoles) {
    const since = c.lastStateChange ? Date.parse(c.lastStateChange) : nowMs;
    const mins = (nowMs - since) / 60000;
    if (!c.online) offlineHosts.add(c.hostId);
    if (s.rules.consoleOffline.enabled && !c.online && mins >= t.consoleOfflineMinutes) {
      active.push({
        key: `console:${c.hostId}:offline`,
        rule: "consoleOffline",
        hostId: c.hostId,
        title: `UniFi console offline: ${c.name}`,
        details: `${c.name} (${c.model ?? "UniFi console"}) has been reported offline by UniFi Site Manager since ${c.lastStateChange ?? "unknown"}.\nLast public IP: ${c.ip ?? "unknown"}\nSerial: ${c.serial ?? "unknown"}`,
      });
    }

    // 5. Gateway reboot: uptime went backwards while online
    const prevUptime = prev.get(`uptime:${c.hostId}`) as number | undefined;
    if (c.uptimeSeconds !== null) {
      state[`uptime:${c.hostId}`] = c.uptimeSeconds;
      if (s.rules.gatewayReboot.enabled && c.online && prevUptime !== undefined && c.uptimeSeconds < prevUptime) {
        active.push({
          key: `console:${c.hostId}:reboot:${Math.floor(nowMs / 60000)}`,
          rule: "gatewayReboot",
          hostId: c.hostId,
          title: `UniFi console rebooted: ${c.name}`,
          details: `${c.name} restarted roughly ${Math.round(c.uptimeSeconds / 60)} minutes ago. Check whether this was planned (firmware update, power cut) or unexpected.`,
          oneOff: true,
        });
      }
    }
  }

  // 2. Device offline for N polls (skip devices behind an offline console, the console alert covers it)
  for (const d of snap.devices) {
    if (d.isConsole || offlineHosts.has(d.hostId)) continue;
    const key = `devoff:${d.mac}`;
    const count = d.online ? 0 : ((prev.get(key) as number | undefined) ?? 0) + 1;
    if (count) state[key] = count;
    if (s.rules.deviceOffline.enabled && count >= t.deviceOfflinePolls) {
      active.push({
        key: `device:${d.mac}:offline`,
        rule: "deviceOffline",
        hostId: d.hostId,
        title: `UniFi device offline: ${d.name} at ${d.hostName}`,
        details: `${d.name} (${d.model ?? "UniFi device"}, MAC ${d.mac}) on console ${d.hostName} has been offline for at least ${count} polls.`,
      });
    }
  }

  // 3. WAN failover: ISP differs from the baseline we first saw for the site
  for (const site of snap.sites) {
    const isp = snap.wan.find((w) => w.siteId === site.siteId)?.ispName ?? site.ispName;
    const baseKey = `isp:${site.siteId}`;
    if (!isp || offlineHosts.has(site.hostId)) {
      if (prev.has(baseKey)) state[baseKey] = prev.get(baseKey); // keep the baseline while we can't see it
      continue;
    }
    const baseline = (prev.get(baseKey) as string | undefined) ?? isp;
    state[baseKey] = baseline;
    if (s.rules.wanFailover.enabled && isp !== baseline) {
      active.push({
        key: `site:${site.siteId}:failover`,
        rule: "wanFailover",
        hostId: site.hostId,
        title: `UniFi WAN failover: ${site.name}`,
        details: `${site.name} is now using ${isp} instead of its usual ISP ${baseline}. This usually means the primary connection has failed.`,
      });
    }

    // 6. Critical notifications
    if (s.rules.criticalNotifications.enabled && site.criticalNotifications > 0) {
      active.push({
        key: `site:${site.siteId}:critical`,
        rule: "criticalNotifications",
        hostId: site.hostId,
        title: `UniFi critical notifications: ${site.name}`,
        details: `${site.name} has ${site.criticalNotifications} critical notification(s) in UniFi. Check the site in Site Manager.`,
      });
    }
  }

  // 4. WAN degraded over the last 30 minutes
  if (s.rules.wanDegraded.enabled) {
    for (const w of snap.wan) {
      if (offlineHosts.has(w.hostId)) continue;
      const problems: string[] = [];
      if (w.uptimePct !== null && w.uptimePct < t.wanUptimePct) problems.push(`availability ${w.uptimePct.toFixed(1)}% (threshold ${t.wanUptimePct}%)`);
      if (w.avgLatencyMs !== null && w.avgLatencyMs > t.wanLatencyMs) problems.push(`average latency ${Math.round(w.avgLatencyMs)}ms (threshold ${t.wanLatencyMs}ms)`);
      if (w.avgPacketLossPct !== null && w.avgPacketLossPct > t.wanPacketLossPct) problems.push(`packet loss ${w.avgPacketLossPct.toFixed(1)}% (threshold ${t.wanPacketLossPct}%)`);
      if (problems.length) {
        const name = snap.sites.find((x) => x.siteId === w.siteId)?.name ?? w.siteId;
        active.push({
          key: `site:${w.siteId}:wan-degraded`,
          rule: "wanDegraded",
          hostId: w.hostId,
          title: `UniFi WAN degraded: ${name}`,
          details: `Over the last 30 minutes the internet connection at ${name}${w.ispName ? ` (${w.ispName})` : ""} has shown:\n- ${problems.join("\n- ")}`,
        });
      }
    }
  }

  return { active, state };
}
