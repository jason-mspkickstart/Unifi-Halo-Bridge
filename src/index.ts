import { assetTypeFields, haloGet, options } from "./halo";
import { ensureSchema, getMappings, getSettings, getState, log, saveSettings, upsertMapping } from "./db";
import { poll } from "./poll";
import type { Env, Settings } from "./types";
import { PAGE } from "./ui";
import { accessConfigured, accessEmail } from "./access";
import { listConsoles } from "./unifi";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

/** Simple name similarity for "suggest matches" */
function similarity(a: string, b: string): number {
  const norm = (s: string) => s.toLowerCase().replace(/udm(-?pro|-?se)?|dream-?machine|unifi|ltd|limited|the|[^a-z0-9]/g, " ").split(/\s+/).filter((w) => w.length > 1);
  const wa = new Set(norm(a));
  const wb = new Set(norm(b));
  if (!wa.size || !wb.size) return 0;
  let hit = 0;
  for (const w of wa) if (wb.has(w)) hit++;
  return hit / Math.min(wa.size, wb.size);
}

async function api(req: Request, env: Env, path: string, user: string): Promise<Response> {
  const method = req.method;

  if (path === "/api/settings" && method === "GET") return json(await getSettings(env));
  if (path === "/api/settings" && method === "POST") {
    const s = (await req.json()) as Settings;
    await saveSettings(env, s);
    await log(env, "info", `Settings saved by ${user}`);
    return json({ ok: true });
  }

  if (path === "/api/options") {
    const s = await getSettings(env);
    const [opts, fields] = await Promise.all([options(env), assetTypeFields(env, s.assetTypeId).catch(() => [])]);
    return json({ ...opts, assetFields: fields });
  }

  if (path === "/api/mappings" && method === "GET") {
    const [consoles, maps] = await Promise.all([listConsoles(env), getMappings(env)]);
    return json(consoles.map((c) => ({ ...c, mapping: maps.get(c.hostId) ?? null })));
  }
  if (path === "/api/mappings" && method === "POST") {
    const rows = (await req.json()) as { hostId: string; clientId: number | null; siteId: number | null }[];
    const maps = await getMappings(env);
    for (const r of rows) {
      const m = maps.get(r.hostId) ?? { host_id: r.hostId, host_name: null, serial: null, model: null, client_id: null, site_id: null, asset_id: null };
      const changed = m.client_id !== r.clientId || m.site_id !== r.siteId;
      m.client_id = r.clientId;
      m.site_id = r.siteId;
      if (changed) m.asset_id = null; // re-link on next poll
      await upsertMapping(env, m);
    }
    await log(env, "info", `Mappings saved by ${user} (${rows.length})`);
    return json({ ok: true });
  }

  if (path === "/api/suggest") {
    const [consoles, clients] = await Promise.all([listConsoles(env), haloGet(env, "/Client?count=1000")]);
    const list: any[] = clients?.clients ?? [];
    return json(consoles.map((c) => {
      let best: any = null;
      let score = 0;
      for (const cl of list) {
        const sc = similarity(c.name, cl.name);
        if (sc > score) { score = sc; best = cl; }
      }
      return { hostId: c.hostId, clientId: score >= 0.5 ? best.id : null, score };
    }));
  }

  if (path === "/api/test") {
    const result: Record<string, string> = {};
    try { result.unifi = `OK, ${(await listConsoles(env)).length} console(s) found`; } catch (e: any) { result.unifi = `Failed: ${e.message}`; }
    try { await haloGet(env, "/TicketType?count=1"); result.halo = "OK"; } catch (e: any) { result.halo = `Failed: ${e.message}`; }
    return json(result);
  }

  if (path === "/api/run" && method === "POST") {
    try {
      const r = await poll(env);
      return json({ ok: true, ...r });
    } catch (e: any) {
      await log(env, "error", "Manual poll failed", e.message);
      return json({ ok: false, error: e.message }, 500);
    }
  }

  if (path === "/api/reset-baselines" && method === "POST") {
    await env.DB.prepare("DELETE FROM state WHERE key LIKE 'isp:%'").run();
    await log(env, "info", "WAN baselines reset, each site's current ISP will be recorded as normal on the next poll");
    return json({ ok: true });
  }

  if (path === "/api/me") return json({ email: user });

  if (path === "/api/log") {
    const { results: logs } = await env.DB.prepare("SELECT * FROM log ORDER BY id DESC LIMIT 100").all();
    const { results: alerts } = await env.DB.prepare("SELECT * FROM alerts ORDER BY opened_at DESC LIMIT 50").all();
    return json({ lastPoll: await getState(env, "_lastPoll"), logs, alerts });
  }

  return json({ error: "Not found" }, 404);
}

const REQUIRED = ["UNIFI_API_KEY", "HALO_URL", "HALO_CLIENT_ID", "HALO_CLIENT_SECRET"] as const;

/** Names of required settings the Worker can't see. Never returns values. */
function missing(env: Env): string[] {
  const e = env as unknown as Record<string, unknown>;
  return REQUIRED.filter((k) => typeof e[k] !== "string" || !(e[k] as string).trim());
}

function bindingError(env: Env): Response | null {
  const m = missing(env);
  if (!m.length && env.DB) return null;
  const visible = Object.keys(env).sort();
  return json({
    error: `Not configured. Missing: ${[...m, ...(env.DB ? [] : ["DB (D1 binding)"])].join(", ")}`,
    hint: "Add these under Settings > Variables and Secrets as type Secret. Names must match exactly.",
    visibleBindings: visible,
  }, 503);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/health") {
      const m = missing(env);
      return new Response(m.length ? `not configured: missing ${m.join(", ")}` : "ok", { status: m.length ? 503 : 200 });
    }

    // Everything except /health is the setup screen, which only works behind Cloudflare Access
    if (!accessConfigured(env)) {
      return new Response(
        "The setup screen is switched off. Put this Worker behind Cloudflare Access, then add ACCESS_TEAM_DOMAIN and ACCESS_AUD to the Worker settings. See the README.",
        { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
      );
    }
    const user = await accessEmail(req, env);
    if (!user) return new Response("Not signed in through Cloudflare Access.", { status: 403 });

    if (url.pathname.startsWith("/api/")) {
      const err = bindingError(env);
      if (err) return err;
      try {
        await ensureSchema(env);
        return await api(req, env, url.pathname, user);
      } catch (e: any) {
        return json({ error: e.message }, 500);
      }
    }
    return new Response(PAGE, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'self' 'unsafe-inline'" },
    });
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (missing(env).length || !env.DB) {
      console.error("Skipping poll, not configured:", missing(env).join(", "));
      return;
    }
    ctx.waitUntil(
      ensureSchema(env)
        .then(() => poll(env))
        .catch((e) => log(env, "error", "Scheduled poll failed", e.message).catch(() => {})),
    );
  },
};
