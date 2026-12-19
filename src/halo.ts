import type { Env } from "./types";

let cached: { token: string; expires: number } | null = null;

async function token(env: Env): Promise<string> {
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;
  const form = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: env.HALO_CLIENT_ID,
    client_secret: env.HALO_CLIENT_SECRET,
    scope: "read:tickets edit:tickets read:assets edit:assets read:customers",
  });
  const tenant = env.HALO_TENANT ? `?tenant=${encodeURIComponent(env.HALO_TENANT)}` : "";
  const res = await fetch(`${env.HALO_URL}/auth/token${tenant}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  if (!res.ok) throw new Error(`Halo auth failed (${res.status}): ${await res.text()}`);
  const body: any = await res.json();
  cached = { token: body.access_token, expires: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return cached.token;
}

async function call(env: Env, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${env.HALO_URL}/api${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${await token(env)}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Halo ${method} ${path} returned ${res.status}: ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export const haloGet = (env: Env, path: string) => call(env, "GET", path);

/** Halo's built-in Closed status. The API doesn't flag which statuses count as closed. */
export const HALO_CLOSED_STATUS = 9;

/** Whether a ticket still exists and is open, so a closed or deleted one can be replaced. */
export async function ticketState(env: Env, id: number, closedStatuses: Set<number>): Promise<"open" | "closed" | "gone"> {
  try {
    const t = await call(env, "GET", `/Tickets/${id}`);
    if (!t || t.deleted) return "gone";
    return closedStatuses.has(Number(t.status_id)) ? "closed" : "open";
  } catch (e: any) {
    if (/returned 404/.test(String(e.message))) return "gone";
    throw e;
  }
}

export async function createTicket(
  env: Env,
  t: { summary: string; details: string; tickettype_id: number; client_id: number; site_id?: number | null; asset_id?: number | null; priority_id?: number | null },
): Promise<number> {
  const ticket: any = {
    summary: t.summary,
    details: t.details,
    tickettype_id: t.tickettype_id,
    client_id: t.client_id,
  };
  if (t.site_id) ticket.site_id = t.site_id;
  if (t.priority_id) ticket.priority_id = t.priority_id;
  if (t.asset_id) ticket.assets = [{ id: t.asset_id }];
  const res = await call(env, "POST", "/Tickets", [ticket]);
  const id = Array.isArray(res) ? res[0]?.id : res?.id;
  if (!id) throw new Error("Halo did not return a ticket ID");
  return id;
}

export async function addNote(env: Env, ticketId: number, note: string, newStatusId?: number | null) {
  const action: any = { ticket_id: ticketId, note, outcome: "UniFi Update", hiddenfromuser: true };
  if (newStatusId) action.new_status = newStatusId;
  await call(env, "POST", "/Actions", [action]);
}

/** Find an asset of the given type by its serial number field, or create it. */
export async function findOrCreateAsset(
  env: Env,
  a: { assetTypeId: number; serialFieldId: number; modelFieldId: number | null; serial: string; name: string; model: string | null; clientId: number; siteId: number; create: boolean },
): Promise<number | null> {
  const found = await call(env, "GET", `/Asset?assettype_id=${a.assetTypeId}&search=${encodeURIComponent(a.serial)}&includedetails=true&count=50`);
  const assets: any[] = found?.assets ?? [];
  const match = assets.find((x) =>
    (x.fields ?? []).some((f: any) => f.id === a.serialFieldId && String(f.value).toUpperCase() === a.serial.toUpperCase()) ||
    String(x.inventory_number ?? "").toUpperCase() === a.serial.toUpperCase(),
  );
  if (match) {
    // Mapping changed since the asset was made: move it to the mapped client and site
    if (match.client_id !== a.clientId || match.site_id !== a.siteId) {
      await call(env, "POST", "/Asset", [{ id: match.id, client_id: a.clientId, site_id: a.siteId }]);
    }
    return match.id;
  }
  if (!a.create) return null;
  const res = await call(env, "POST", "/Asset", [{
    inventory_number: a.name,
    assettype_id: a.assetTypeId,
    client_id: a.clientId,
    site_id: a.siteId,
    fields: [
      { id: a.serialFieldId, value: a.serial },
      ...(a.model && a.modelFieldId ? [{ id: a.modelFieldId, value: a.model }] : []),
    ],
  }]);
  return (Array.isArray(res) ? res[0]?.id : res?.id) ?? null;
}

/** Everything the setup screen needs for its dropdowns. */
export async function options(env: Env) {
  const [ticketTypes, assetTypes, clients, sites, statuses, priorities] = await Promise.all([
    haloGet(env, "/TicketType"),
    haloGet(env, "/AssetType"),
    haloGet(env, "/Client?count=1000"),
    haloGet(env, "/Site?count=5000"),
    haloGet(env, "/Status?type=ticket"),
    haloGet(env, "/Priority").catch(() => []),
  ]);
  const pick = (x: any) => ({ id: x.id, name: x.name });
  return {
    ticketTypes: (ticketTypes ?? []).filter((t: any) => t.use === "tickets").map(pick),
    assetTypes: (assetTypes ?? []).map(pick),
    clients: (clients?.clients ?? clients ?? []).map(pick),
    sites: (sites?.sites ?? sites ?? []).map((s: any) => ({ id: s.id, name: s.name, clientId: s.client_id })),
    statuses: (statuses ?? []).map(pick),
    priorities: (priorities ?? [])
      .map((p: any) => ({ id: p.priorityid ?? p.id, name: p.name }))
      .filter((p: any, i: number, arr: any[]) => arr.findIndex((q) => q.id === p.id) === i),
  };
}

export async function assetTypeFields(env: Env, assetTypeId: number | null) {
  if (!assetTypeId) return [];
  const t = await haloGet(env, `/AssetType/${assetTypeId}?includedetails=true`);
  return (t?.fields ?? []).map((f: any) => ({ id: f.field_id, name: f.field_name }));
}
