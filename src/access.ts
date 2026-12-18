import type { Env } from "./types";

// Cloudflare Access sits in front of the setup screen, but we also verify its signed
// token here, so the screen can't be reached by any route that skips Access
// (for example the workers.dev URL).

let certCache: { at: number; team: string; keys: JsonWebKey[] } | null = null;

function teamUrl(env: Env): string {
  return "https://" + String(env.ACCESS_TEAM_DOMAIN).replace(/^https?:\/\//, "").replace(/\/$/, "");
}

function b64urlToBytes(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export function accessConfigured(env: Env): boolean {
  return !!(env.ACCESS_TEAM_DOMAIN?.trim() && env.ACCESS_AUD?.trim());
}

/** Email of the signed-in Access user, or null if the request didn't come through Access. */
export async function accessEmail(req: Request, env: Env): Promise<string | null> {
  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return null;
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h)));
    const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(p)));

    const team = teamUrl(env);
    if (!certCache || certCache.team !== team || Date.now() - certCache.at > 3_600_000) {
      const r = await fetch(`${team}/cdn-cgi/access/certs`);
      const j = (await r.json()) as { keys: JsonWebKey[] };
      certCache = { at: Date.now(), team, keys: j.keys };
    }
    const jwk = certCache.keys.find((k: any) => k.kid === header.kid);
    if (!jwk) return null;

    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
    if (!ok) return null;

    const aud: string[] = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!aud.includes(String(env.ACCESS_AUD))) return null;
    if (payload.iss !== team) return null;
    if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) return null;
    return payload.email ?? "unknown";
  } catch {
    return null;
  }
}
