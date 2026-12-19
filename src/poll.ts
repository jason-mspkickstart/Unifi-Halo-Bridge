import { addNote, createTicket, findOrCreateAsset, haloGet, HALO_CLOSED_STATUS, ticketState } from "./halo";
import { getAllState, getMappings, getSettings, log, openAlerts, pruneLog, setStateStmt, upsertMapping, type Mapping } from "./db";
import { evaluate } from "./rules";
import type { ConsoleInfo, Env, Settings } from "./types";
import { getSnapshot } from "./unifi";

const now = () => new Date().toISOString();

async function resolvedStatus(env: Env, s: Settings): Promise<number | null> {
  if (s.resolvedStatusId) return s.resolvedStatusId;
  const statuses: any[] = (await haloGet(env, "/Status?type=ticket")) ?? [];
  return statuses.find((x) => /^(resolved|closed)$/i.test(x.name))?.id ?? null;
}

/** Make sure each mapped console has a Halo asset (matched on serial). */
async function syncAssets(env: Env, s: Settings, consoles: ConsoleInfo[], maps: Map<string, Mapping>) {
  for (const c of consoles) {
    const m = maps.get(c.hostId) ?? { host_id: c.hostId, host_name: null, serial: null, model: null, client_id: null, site_id: null, asset_id: null };
    m.host_name = c.name;
    m.serial = c.serial ?? c.mac;
    m.model = c.model;
    if (!m.asset_id && m.client_id && m.site_id && m.serial && s.assetTypeId && s.serialFieldId) {
      try {
        m.asset_id = await findOrCreateAsset(env, {
          assetTypeId: s.assetTypeId,
          serialFieldId: s.serialFieldId,
          modelFieldId: s.modelFieldId,
          serial: m.serial,
          name: c.name,
          model: c.model,
          clientId: m.client_id,
          siteId: m.site_id,
          create: s.autoCreateAssets,
        });
        if (m.asset_id) await log(env, "info", `Linked ${c.name} to Halo asset ${m.asset_id} (client ${m.client_id}, site ${m.site_id})`);
      } catch (e: any) {
        await log(env, "error", `Asset sync failed for ${c.name}`, e.message);
      }
    }
    maps.set(c.hostId, m);
    await upsertMapping(env, m);
  }
}

export async function poll(env: Env): Promise<{ opened: number; resolved: number; active: number }> {
  const s = await getSettings(env);
  if (!s.ticketTypeId || !s.unmappedClientId) {
    await log(env, "warn", "Skipped poll: choose a ticket type and unmapped client in the setup screen first");
    return { opened: 0, resolved: 0, active: 0 };
  }
  const snap = await getSnapshot(env);
  const maps = await getMappings(env);
  await syncAssets(env, s, snap.consoles, maps);

  const prev = await getAllState(env);
  const { active, state } = evaluate(snap, prev, s);
  const open = await openAlerts(env);

  // Tickets closed or deleted in Halo while the problem is still live get replaced:
  // forget the alert here and it is raised again below, against the current mapping.
  const closedStatuses = new Set([HALO_CLOSED_STATUS, ...(s.resolvedStatusId ? [s.resolvedStatusId] : [])]);
  for (const [key, row] of open) {
    if (!row.ticket_id) continue;
    try {
      const st = await ticketState(env, row.ticket_id, closedStatuses);
      if (st === "open") continue;
      await env.DB.prepare("DELETE FROM alerts WHERE alert_key = ?").bind(key).run();
      open.delete(key);
      await log(env, "info", `Ticket ${row.ticket_id} was ${st === "gone" ? "deleted" : "closed"} in Halo: ${row.title}`);
    } catch (e: any) {
      await log(env, "warn", `Could not check ticket ${row.ticket_id}`, e.message);
    }
  }

  let opened = 0;
  let resolved = 0;

  // New alerts -> tickets
  for (const a of active) {
    if (open.has(a.key)) {
      await env.DB.prepare("UPDATE alerts SET last_seen = ? WHERE alert_key = ?").bind(now(), a.key).run();
      continue;
    }
    const m = maps.get(a.hostId);
    const mapped = !!m?.client_id;
    try {
      const ticketId = await createTicket(env, {
        summary: a.title,
        details: a.details + (mapped ? "" : `\n\nThis console is not mapped to a Halo client yet. Map it in the UniFi bridge setup screen.`),
        tickettype_id: s.ticketTypeId!,
        client_id: mapped ? m!.client_id! : s.unmappedClientId!,
        site_id: mapped ? m!.site_id : s.unmappedSiteId,
        asset_id: mapped ? m!.asset_id : null,
        priority_id: s.rules[a.rule].priorityId,
      });
      await env.DB.prepare(
        "INSERT OR REPLACE INTO alerts (alert_key, rule, host_id, title, ticket_id, status, opened_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ).bind(a.key, a.rule, a.hostId, a.title, ticketId, a.oneOff ? "resolved" : "open", now(), now()).run();
      await log(env, "info", `Opened ticket ${ticketId}: ${a.title}`);
      opened++;
    } catch (e: any) {
      // not stored, so it will be retried next poll
      await log(env, "error", `Could not create ticket: ${a.title}`, e.message);
    }
  }

  // Recovered alerts -> note + optional resolve
  const activeKeys = new Set(active.map((a) => a.key));
  let statusId: number | null | undefined;
  for (const [key, row] of open) {
    if (activeKeys.has(key)) continue;
    try {
      if (row.ticket_id) {
        if (s.autoResolve && statusId === undefined) statusId = await resolvedStatus(env, s);
        await addNote(env, row.ticket_id, `Recovered: UniFi Site Manager reports this has cleared (${now()}).`, s.autoResolve ? statusId : null);
      }
      await env.DB.prepare("UPDATE alerts SET status = 'resolved', resolved_at = ? WHERE alert_key = ?").bind(now(), key).run();
      await log(env, "info", `Recovered${s.autoResolve ? " and resolved" : ""} ticket ${row.ticket_id}: ${row.title}`);
      resolved++;
    } catch (e: any) {
      await log(env, "error", `Could not update ticket ${row.ticket_id} on recovery`, e.message);
    }
  }

  // Persist rule state (replace wholesale so cleared counters disappear)
  await env.DB.batch([env.DB.prepare("DELETE FROM state"), ...Object.entries(state).map(([k, v]) => setStateStmt(env, k, v))]);
  await setStateStmt(env, "_lastPoll", { at: now(), consoles: snap.consoles.length, devices: snap.devices.length }).run();
  await pruneLog(env);
  return { opened, resolved, active: active.length };
}
