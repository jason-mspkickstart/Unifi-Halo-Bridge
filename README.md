# UniFi to Halo bridge

Polls UniFi Site Manager every 10 minutes and raises HaloPSA tickets when something goes wrong, then adds a note and resolves them when it recovers. Runs on a Cloudflare Worker with D1, well within the free tier.

## What it alerts on

| Alert | How it's detected | Default |
|---|---|---|
| Console (UDM) offline | Site Manager reports the console offline for 5+ minutes | On |
| Device offline | AP or switch offline for 2 polls in a row (skipped if its console is offline) | On |
| WAN failover | Site's ISP changes from the one we first saw | On |
| WAN degraded | 30 minute average availability, latency or packet loss over threshold | On |
| Console rebooted | Console uptime goes backwards (one-off ticket, not auto-resolved) | On |
| Critical notifications | Site has critical notifications in UniFi | Off |

Everything is deduplicated: one ticket per problem, no matter how many polls it stays broken for.

## Setup

### 1. Halo API application

In Halo go to **Configuration > Integrations > HaloPSA API > View Applications > New**.

- Authentication method: **Client ID and Secret (Services)**
- Login type: **Agent**, pick an agent such as "API - UniFi Bridge"
- Permissions: `read:tickets`, `edit:tickets`, `read:assets`, `edit:assets`, `read:customers`

Note the Client ID and Client Secret.

### 2. Site Manager API key

Go to [unifi.ui.com](https://unifi.ui.com) > **API** > **Create API Key**. It's read-only.

### 3. Deploy

```bash
npm install
npx wrangler d1 create unifi-halo-bridge        # paste the database_id into wrangler.toml
npx wrangler d1 execute unifi-halo-bridge --remote --file=schema.sql
```

Then deploy:

```bash
npx wrangler deploy
```

In the Cloudflare dashboard, open the Worker > **Settings > Variables and Secrets** and add:

| Name | Type | Value |
|---|---|---|
| `HALO_URL` | Text | e.g. `https://yourtenant.halopsa.com` (no trailing slash) |
| `HALO_TENANT` | Text | Only if your tenant needs it |
| `UNIFI_API_KEY` | Secret | Site Manager API key |
| `HALO_CLIENT_ID` | Secret | Halo API application client ID |
| `HALO_CLIENT_SECRET` | Secret | Halo API application client secret |
| `ADMIN_TOKEN` | Secret | Any long random string, used to log in |

`keep_vars = true` in `wrangler.toml` means future deploys won't wipe these.

### 4. Configure

Open the Worker URL and log in with your admin token.

1. **Connections:** test both sides
2. **Ticketing and assets:** choose the ticket type, asset type, serial number field and where unmapped consoles go
3. **Site mapping:** hit **Suggest matches**, check them, pick the Halo site, save
4. **Alert rules:** turn rules on or off and set priorities and thresholds
5. Back on **Connections**, hit **Run a poll now** and check **Activity**

Nothing tenant-specific is hard-coded: ticket type, asset type and fields are all picked from dropdowns, and polling stays paused until they are set. Assets are matched on serial number and created automatically if missing (you can turn that off).

## Notes

- The setup screen is protected by the admin token. For extra safety, put the Worker behind Cloudflare Access.
- The ISP metrics endpoint is early access at Ubiquiti. If it's unavailable, the poll carries on without the WAN degraded check.
- Site Manager's response shapes vary by UniFi OS version, so all fields are read defensively.
- Logs are kept for 30 days.

## Files

- `src/unifi.ts` Site Manager client
- `src/halo.ts` Halo client (tickets, notes, assets, dropdown options)
- `src/rules.ts` alert rules (pure function, easy to test)
- `src/poll.ts` poll loop, ticket creation and auto-resolve
- `src/ui.ts` setup screen
- `schema.sql` D1 tables
