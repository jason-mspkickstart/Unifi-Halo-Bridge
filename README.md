# unifi-halo-bridge

Turn [UniFi Site Manager](https://unifi.ui.com) alerts into [HaloPSA](https://halopsa.com)
tickets, running on Cloudflare Workers. When a UDM drops, an AP goes offline or a site
fails over to its backup line, a ticket lands in Halo against the right client, site and
asset. When it recovers, the ticket gets a note and resolves itself.

**UniFi has no way to tell you a console is down.** Alarm Manager runs on the console
itself, so it goes quiet at exactly the moment you need it. Site Manager knows a console
is offline, but it won't alert anyone. This polls Site Manager from the outside and does
the alerting for you.

> UDM at the pub has been offline for 20 minutes
> Office AP has dropped off and not come back
> Site has failed over from fibre to 4G
> Broadband availability below 98% for the last half hour

Built for MSPs running UniFi across client sites. No local install, no agent, no VPN. It
runs in your own Cloudflare account, configured from a setup screen that works like a
built-in Halo integration.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/jason-mspkickstart/unifi-halo-bridge)

One click clones this repo to your GitHub and deploys it to your own Cloudflare account,
database included. Your keys stay in your Worker, never anyone else's. Free on
Cloudflare's free plan.

---

## Contents

- [Before you start](#before-you-start)
- [Setup](#setup)
- [The setup screen](#the-setup-screen)
- [Alerts](#alerts)
- [Configuration reference](#configuration-reference)
- [How it works](#how-it-works)
- [Troubleshooting](#troubleshooting)

---

## Before you start

You need:

1. **A UniFi account with consoles adopted into it**, visible at
   [unifi.ui.com](https://unifi.ui.com).
2. **A Site Manager API key.** At [unifi.ui.com](https://unifi.ui.com), open your account
   settings, go to **API** and create a key. It is read-only.
3. **A HaloPSA instance** where you can create an API application.
4. **A Cloudflare account.** The free plan is fine.

**The UniFi key must come from unifi.ui.com**, not from an individual console's settings.
A console-local key only works against that console and will be rejected by
`api.ui.com`. This is the most common setup mistake.

You do **not** need Node.js or any local tooling. Everything below is done in a browser.

### Creating the Halo API application

In Halo, go to **Configuration** → **Integrations** → **HaloPSA API** →
**View Applications** → **New**.

| Setting | Value |
| --- | --- |
| Application name | `UniFi Bridge` |
| Authentication method | **Client ID and Secret (Services)** |
| Login type | **Agent**, ideally a dedicated API agent so tickets show who raised them |
| Permissions | `read:tickets`, `edit:tickets`, `read:assets`, `edit:assets`, `read:customers` |

Save it and copy the **Client ID** and **Client Secret**. The secret is only shown once.

---

## Setup

### 1. Deploy to Cloudflare

Click **Deploy to Cloudflare** above. It forks the repo, creates the D1 database and
deploys the Worker.

Prefer to do it by hand? Fork this repository, then in the Cloudflare dashboard go to
**Compute (Workers)** → **Create** → **Import a repository**, choose your fork and set:

| Setting | Value |
| --- | --- |
| Branch | `main` |
| Build command | *leave empty* |
| Deploy command | `npx wrangler deploy` |

### 2. Add your secrets

Cloudflare dashboard → your Worker → **Settings** → **Variables and Secrets**. Add each
as type **Secret**, not Text:

| Name | Value |
| --- | --- |
| `UNIFI_API_KEY` | Your Site Manager API key |
| `HALO_URL` | Your Halo address, e.g. `https://yourtenant.halopsa.com`, no trailing slash |
| `HALO_CLIENT_ID` | From the Halo API application |
| `HALO_CLIENT_SECRET` | From the Halo API application |
| `HALO_TENANT` | *Optional.* Only for hosted tenants that need it |

**Check the names carefully.** They must match exactly. If one is missing, the setup
screen and `/health` tell you which, rather than failing in a confusing way.

### 3. Use a custom domain

**Settings** → **Domains & Routes** → **Add** → **Custom domain**, for example
`unifi-halo.yourdomain.com`. Cloudflare Access needs one.

Check `https://unifi-halo.yourdomain.com/health` returns `ok`.

### 4. Put the setup screen behind Cloudflare Access

The setup screen is **off until it's behind Cloudflare Access**, and the Worker checks
the Access login itself, so it can't be reached any other way. Polling runs either way.

1. Cloudflare dashboard → **Zero Trust**. If it's your first time, pick a team name and
   the Free plan
2. **Integrations** → **Identity providers**: make sure **One-time PIN** is listed (if
   not, **Add new identity provider** → **One-time PIN**). Microsoft Entra ID or Google
   work too if you'd rather use SSO
3. **Access** → **Applications** → **Add an application** → **Self-hosted**
   - Application domain: your Worker's custom domain, no path
   - Add a policy: Action **Allow**, Include **Emails**, your email address
4. Save, then open the application again and copy the **Application Audience (AUD) Tag**
   from its overview
5. Back in the Worker's **Settings** → **Variables and Secrets**, add two more Secrets:

| Name | Value |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | Your team domain, e.g. `yourteam.cloudflareaccess.com` (shown under **Settings** in Zero Trust) |
| `ACCESS_AUD` | The AUD tag from step 4 |

6. Visit your custom domain, sign in through Access, and you're in

Worth turning off the Worker's `workers.dev` URL too (**Settings** → **Domains &
Routes**), so the custom domain is the only way in. `/health` stays open so you can
monitor it, and returns nothing sensitive.

---

## The setup screen

Everything Halo-specific is picked from dropdowns pulled live from your instance. Nothing
is hard-coded, and **polling stays paused until the essentials are chosen**.

| Tab | What you set |
| --- | --- |
| **Connections** | Test both APIs, check for alerts straight away, and reset WAN baselines |
| **Ticketing and assets** | Ticket type, recovery status, asset type, the asset field holding the serial number, an optional model field, and where unmapped consoles go |
| **Site mapping** | Each UniFi console against a Halo client and site. **Suggest matches** fuzzy-matches console names to client names |
| **Alert rules** | Each alert on or off, its ticket priority, and thresholds |
| **Activity** | Alerts raised, their tickets, and a 30 day log |

Agent and team routing come from the ticket type, so set those up in Halo as normal.

A typical first run:

1. **Connections** → **Test connections**
2. **Ticketing and assets** → pick an `Alert` ticket type, a `Router` asset type, and its
   serial number field
3. **Site mapping** → **Suggest matches**, check them, save
4. **Connections** → **Check now**, then look at **Activity**

On the next poll each mapped console is matched to a Halo asset by serial number, and
created if there isn't one. Alerts are linked to that asset. Change a console's mapping
later and its asset moves to the new client and site on the next poll.

---

## Alerts

| Alert | How it's detected | Default |
| --- | --- | --- |
| Console offline | Site Manager reports the console offline for 5 minutes or more | On |
| Device offline | An AP or switch is offline for 2 polls in a row | On |
| WAN failover | The site's ISP changes from the one first seen | On |
| WAN degraded | Availability, latency or packet loss over threshold, averaged over 30 minutes | On |
| Console rebooted | Console uptime goes backwards. One-off ticket, not auto-resolved | On |
| Critical notifications | The site has critical notifications in UniFi | Off |

**One ticket per problem.** However many polls something stays broken for, it only raises
one ticket.

**Recovery closes the loop.** When an alert clears, the ticket gets a private note and,
if you've left auto-resolve on, moves to your chosen status.

**Closed or deleted too early? It comes back.** If a ticket is closed or deleted in Halo
while the problem is still live, the next poll raises a fresh one against the current
mapping. Mapped a console wrong? Fix the mapping, delete the ticket, and it reappears in
the right place.

**No ticket storms.** If a console is offline, alerts for the devices behind it are held
back. The console ticket covers it.

---

## Configuration reference

All set in the dashboard as type **Secret**.

| Name | Required | Purpose |
| --- | --- | --- |
| `UNIFI_API_KEY` | Yes | Site Manager API key |
| `HALO_URL` | Yes | Your Halo base URL |
| `HALO_CLIENT_ID` | Yes | Halo API application client ID |
| `HALO_CLIENT_SECRET` | Yes | Halo API application client secret |
| `ACCESS_TEAM_DOMAIN` | For the setup screen | Your Cloudflare Zero Trust team domain |
| `ACCESS_AUD` | For the setup screen | The Access application's AUD tag |
| `HALO_TENANT` | No | Halo tenant name, only if your instance needs it |

Everything else (ticket type, asset type, mappings, rules, thresholds) is set in the
setup screen and stored in D1.

**Why Secrets and not Text?** Plain-text variables can be wiped by a deploy, and keeping
your Halo address out of `wrangler.toml` keeps it out of a public repository.

### Changing the polling interval

It polls every 10 minutes. To change it, edit `crons` in `wrangler.toml`. Every 10
minutes uses a tiny fraction of the Workers and D1 free tier, even across hundreds of
consoles.

---

## How it works

Every 10 minutes the Worker reads hosts, sites, devices and ISP metrics from the
**Site Manager API**, compares them with what it saw last time, and works out which alerts
are true right now. New ones become Halo tickets; ones that have cleared get a note and
resolve.

**Site Manager does the debouncing.** It already waits before marking a console offline,
so the bridge alerts on the first poll that sees it, once it has been down for your
threshold. With 10 minute polling, that means a ticket within about 15 minutes of a UDM
going down.

**State lives in D1.** Open alerts, their ticket numbers, device offline counters, each
site's normal ISP and the last known uptime are stored between polls. That's what makes
dedupe, recovery and failover detection work. Tables are created automatically on first
run.

**Identity is by serial number.** Consoles are matched to Halo assets on serial, so
renaming a console in UniFi or an asset in Halo doesn't break anything.

**Failures are partial, not fatal.** If ticket creation fails, the alert isn't recorded,
so it is retried on the next poll. ISP metrics come from an early access endpoint; if it
is unavailable, the poll carries on without the WAN degraded check.

**Site Manager's response shapes vary by UniFi OS version**, so every field is read
defensively.

---

## Troubleshooting

**`/health` says not configured.** A secret is missing or misnamed. It lists which names
it can't see.

**"The setup screen is switched off."** `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` isn't set.

**"Not signed in through Cloudflare Access."** You reached the Worker without going
through Access, usually on the `workers.dev` URL, or the AUD tag doesn't match the Access
application. Use the custom domain and recheck the tag.

**401 from UniFi.** The key is wrong, or was generated on a console rather than at
unifi.ui.com. Test it directly:

```bash
curl.exe -s -H "X-API-KEY: YOUR_KEY" https://api.ui.com/v1/hosts
```

**Halo auth fails.** Check `HALO_URL` has no trailing slash and no `/api` on the end, and
that the API application has the permissions listed above. Some hosted tenants also need
`HALO_TENANT`.

**Polls are skipped.** Setup isn't finished. The amber banner in the setup screen says
what's missing.

**Assets show as Pending.** The console needs a client and site mapped, and the asset
type and serial field chosen. Assets are linked on the next poll.

**No serial on a console.** Some UniFi OS versions report it in a different place. The
bridge falls back to the MAC address, which still matches reliably as long as you use it
consistently.

**A WAN failover ticket opened when nothing failed.** The bridge records each site's ISP
the first time it sees it. If a site was on its backup line at that moment, the baseline
is wrong. Once the site is back on its normal line, hit **Connections** →
**Reset WAN baselines** and the ticket resolves on the next poll.

---

## Development

```bash
npm install
npm run typecheck
npm run dev     # needs a .dev.vars file, gitignored
npm run tail    # live logs from the deployed worker
```

## Licence

Free and MIT licensed. Provided as-is, with no warranty of any kind and no liability
accepted, as set out in [LICENSE](LICENSE).

You deploy and run this in your own Cloudflare account, so your API keys, your usage and
anything it creates in your Halo instance remain your responsibility. It raises tickets
and creates assets in a live PSA: test it with a sensible unmapped client before
pointing it at your whole estate.

Maintained in spare time, so issues and pull requests are very welcome but may not get a
fast response.
