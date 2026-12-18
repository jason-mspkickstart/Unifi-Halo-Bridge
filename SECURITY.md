# Security policy

## Reporting a vulnerability

Please do not open a public GitHub issue for security problems.

Report it through the contact form at [jasonparsons.co.uk](https://jasonparsons.co.uk/)
instead, and include enough detail to reproduce the issue. I will acknowledge it and work
on a fix, though this project is maintained in spare time so please allow a reasonable
window before disclosing publicly.

## What is in scope

This Worker holds two sensitive credentials. The UniFi Site Manager API key reaches every
console the owning account administers, and the Halo API application can read and write
tickets and assets across every client in the PSA. A leak of either exposes far more than
one site. Things worth reporting:

* Anything that leaks `UNIFI_API_KEY`, `HALO_CLIENT_ID`, `HALO_CLIENT_SECRET` or a
  Halo access token, including through error messages, the setup screen, `/health` or logs
* Any way to reach the setup screen or the `/api/` endpoints without a valid Cloudflare
  Access token for the configured application, for example by forging or replaying the
  `Cf-Access-Jwt-Assertion` header
* Any way to make the Worker send requests to a host other than `api.ui.com` and the
  configured `HALO_URL`
* Any way to inject content into the setup screen (stored XSS through console, device,
  site or client names coming back from UniFi or Halo)
* Any way to make the Worker create, change or close Halo records it was not configured
  to

## What is not in scope

* Vulnerabilities in Ubiquiti's APIs, which should go to Ubiquiti
* Vulnerabilities in HaloPSA, which should go to Halo
* Vulnerabilities in Cloudflare Workers or D1, which should go to Cloudflare
* Anything requiring an attacker to already hold an allowed Access login or your API
  credentials
* Misconfiguration of your own deployment, such as putting secrets in `wrangler.toml`

## For anyone running this

* **Never put credentials in `wrangler.toml`.** Every setting belongs in the Cloudflare
  dashboard under Settings, Variables and Secrets, as type Secret rather than plain text.
* **The UniFi key is account scoped and doesn't expire.** If it is ever exposed, create a
  new key at unifi.ui.com and delete the old one immediately.
* **Give the Halo API application only what it needs.** The permissions listed in the
  README are enough. Use a dedicated API agent rather than a real person's account, so
  anything it does is clearly attributed and can be revoked on its own.
* **The setup screen only works behind Cloudflare Access.** It stays switched off until
  `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set, and every request has its Access token's
  signature, audience, issuer and expiry checked by the Worker itself, so the screen can't
  be reached by a route that skips Access. Keep the Access policy tight: named emails or a
  group, not a whole domain.
* **Turn off the `workers.dev` URL** so the custom domain is the only way in. The cron poll
  is unaffected, as it never goes through the public URL.
* **Rotating credentials** is a matter of updating the secret in the dashboard. The Halo
  token is fetched fresh and cached in memory only, never stored in D1.
