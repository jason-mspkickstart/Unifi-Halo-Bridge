// Setup screen. Plain HTML + JS, no build step. Inner JS avoids backticks on purpose.
export const PAGE = /* html */ `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>UniFi to Halo bridge</title>
<style>
  :root { --bg:#f6f7f9; --card:#fff; --ink:#1b1f24; --muted:#667085; --line:#e4e7ec; --accent:#1f6feb; --ok:#12805c; --bad:#c0362c; }
  * { box-sizing:border-box; }
  body { margin:0; font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif; background:var(--bg); color:var(--ink); }
  header { background:#111827; color:#fff; padding:14px 24px; display:flex; align-items:center; gap:16px; }
  header h1 { font-size:16px; margin:0; font-weight:600; }
  header .status { margin-left:auto; font-size:12px; color:#cbd5e1; }
  nav { display:flex; gap:4px; padding:0 24px; background:#fff; border-bottom:1px solid var(--line); overflow-x:auto; }
  nav button { background:none; border:0; padding:12px 14px; cursor:pointer; color:var(--muted); border-bottom:2px solid transparent; font:inherit; white-space:nowrap; }
  nav button.on { color:var(--ink); border-color:var(--accent); }
  main { max-width:1000px; margin:24px auto; padding:0 16px; }
  section { display:none; } section.on { display:block; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:20px; margin-bottom:16px; }
  .card h2 { font-size:15px; margin:0 0 4px; } .card p.help { color:var(--muted); margin:0 0 16px; }
  label { display:block; font-weight:500; margin:12px 0 4px; }
  select, input { font:inherit; padding:7px 9px; border:1px solid var(--line); border-radius:6px; background:#fff; width:100%; max-width:360px; }
  input[type=checkbox] { width:auto; }
  table { width:100%; border-collapse:collapse; } th, td { text-align:left; padding:8px; border-bottom:1px solid var(--line); vertical-align:middle; }
  th { font-size:12px; color:var(--muted); font-weight:500; }
  td select { max-width:220px; }
  .btn { background:var(--accent); color:#fff; border:0; border-radius:6px; padding:8px 14px; cursor:pointer; font:inherit; }
  .btn.ghost { background:#fff; color:var(--ink); border:1px solid var(--line); }
  .row { display:flex; gap:8px; flex-wrap:wrap; margin-top:16px; }
  .pill { display:inline-block; padding:1px 8px; border-radius:99px; font-size:12px; }
  .pill.ok { background:#e7f6ef; color:var(--ok); } .pill.bad { background:#fdecea; color:var(--bad); } .pill.muted { background:#eef0f3; color:var(--muted); }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:0 16px; }
  .mono { font-family:ui-monospace,Menlo,monospace; font-size:12px; color:var(--muted); }
  #toast { position:fixed; bottom:20px; right:20px; background:#111827; color:#fff; padding:10px 16px; border-radius:8px; display:none; }
</style>
</head>
<body>
<div id="app">
<header><h1>UniFi to Halo bridge</h1><span class="status"><span id="lastPoll"></span> <span id="me"></span></span></header>
<nav>
  <button data-tab="connections" class="on">Connections</button>
  <button data-tab="ticketing">Ticketing and assets</button>
  <button data-tab="mapping">Site mapping</button>
  <button data-tab="rules">Alert rules</button>
  <button data-tab="activity">Activity</button>
</nav>
<main>
  <div id="setupWarn" class="card" style="display:none;border-color:#f5c26b;background:#fff8eb"><strong>Setup not finished.</strong> Choose a ticket type, asset type, serial number field and unmapped client on the Ticketing and assets tab. Polling is paused until then.</div>
  <section id="connections" class="on">
    <div class="card">
      <h2>Connections</h2>
      <p class="help">Credentials are stored as Cloudflare secrets, not in this screen. Test that both UniFi and Halo can be reached with them.</p>
      <div id="testResult"></div>
      <div class="row"><button class="btn" onclick="testConn()">Test connections</button></div>
    </div>
    <div class="card">
      <h2>Check for alerts now</h2>
      <p class="help">The bridge checks UniFi every 10 minutes on its own. Use this to check straight away, for example after changing mappings or settings. It raises new tickets and resolves cleared ones exactly as a scheduled check would.</p>
      <div class="row" style="margin-top:0"><button class="btn" onclick="runNow()">Check now</button></div>
    </div>
    <div class="card">
      <h2>WAN baselines</h2>
      <p class="help">To spot a failover, the bridge remembers which ISP each site was on the first time it saw it, and treats that as normal. If a site was on its backup line at that moment, it will think the main line is the failover and raise a false ticket.</p>
      <p class="help">Resetting makes the bridge record whatever each site is using on the next check as its new normal. Use it if a failover ticket fires when nothing is wrong, or after a site permanently changes ISP. <strong>Only reset while every site is on its main line</strong>, as it applies to all sites.</p>
      <div class="row" style="margin-top:0"><button class="btn ghost" onclick="resetBaselines()">Reset WAN baselines</button></div>
    </div>
  </section>

  <section id="ticketing">
    <div class="card">
      <h2>Ticketing</h2>
      <p class="help">Agent and team routing comes from the ticket type in Halo.</p>
      <div class="grid">
        <div><label>Ticket type for alerts</label><select id="ticketTypeId"></select></div>
        <div><label>Status to set when an alert recovers</label><select id="resolvedStatusId"></select></div>
      </div>
      <label><input type="checkbox" id="autoResolve"> Add a note and resolve the ticket when the alert clears</label>
    </div>
    <div class="card">
      <h2>Assets</h2>
      <p class="help">Consoles are matched to Halo assets by serial number, and created if missing.</p>
      <div class="grid">
        <div><label>Asset type for UniFi consoles</label><select id="assetTypeId" onchange="loadAssetFields()"></select></div>
        <div><label>Field holding the serial number</label><select id="serialFieldId"></select></div>
        <div><label>Field for the model (optional)</label><select id="modelFieldId"></select></div>
      </div>
      <label><input type="checkbox" id="autoCreateAssets"> Create the asset in Halo if no match is found</label>
    </div>
    <div class="card">
      <h2>Unmapped consoles</h2>
      <p class="help">Where alerts go for consoles you haven't mapped to a client yet.</p>
      <div class="grid">
        <div><label>Client</label><select id="unmappedClientId" onchange="fillSites('unmappedSiteId', this.value)"></select></div>
        <div><label>Site</label><select id="unmappedSiteId"></select></div>
      </div>
    </div>
    <div class="row"><button class="btn" onclick="saveSettings()">Save</button></div>
  </section>

  <section id="mapping">
    <div class="card">
      <h2>Site mapping</h2>
      <p class="help">Link each UniFi console to a Halo client and site. Assets are created or linked on the next poll.</p>
      <table><thead><tr><th>Console</th><th>Status</th><th>Halo client</th><th>Halo site</th><th>Asset</th></tr></thead><tbody id="mapRows"></tbody></table>
      <div class="row"><button class="btn" onclick="saveMappings()">Save mappings</button><button class="btn ghost" onclick="suggest()">Suggest matches</button></div>
    </div>
  </section>

  <section id="rules">
    <div class="card">
      <h2>Alert rules</h2>
      <p class="help">Turn alerts on or off and choose the ticket priority for each. Leave priority blank to use the ticket type default.</p>
      <table><thead><tr><th>Alert</th><th>On</th><th>Priority</th></tr></thead><tbody id="ruleRows"></tbody></table>
    </div>
    <div class="card">
      <h2>Thresholds</h2>
      <div class="grid">
        <div><label>Console offline for at least (minutes)</label><input type="number" id="t_consoleOfflineMinutes"></div>
        <div><label>Device offline for at least (polls)</label><input type="number" id="t_deviceOfflinePolls"></div>
        <div><label>WAN availability below (%)</label><input type="number" id="t_wanUptimePct"></div>
        <div><label>WAN latency above (ms)</label><input type="number" id="t_wanLatencyMs"></div>
        <div><label>Packet loss above (%)</label><input type="number" id="t_wanPacketLossPct"></div>
      </div>
      <p class="help" style="margin-top:12px">WAN thresholds are averaged over the last 30 minutes.</p>
    </div>
    <div class="row"><button class="btn" onclick="saveSettings()">Save</button></div>
  </section>

  <section id="activity">
    <div class="card"><h2>Alerts</h2><table><thead><tr><th>Opened</th><th>Alert</th><th>Ticket</th><th>Status</th></tr></thead><tbody id="alertRows"></tbody></table></div>
    <div class="card"><h2>Log</h2><table><tbody id="logRows"></tbody></table></div>
  </section>
</main>
</div>
<div id="toast"></div>

<script>
var RULES = [
  ["consoleOffline", "Console (UDM) offline"],
  ["deviceOffline", "Device offline (AP, switch)"],
  ["wanFailover", "WAN failover to backup ISP"],
  ["wanDegraded", "WAN degraded (availability, latency, packet loss)"],
  ["gatewayReboot", "Console rebooted"],
  ["criticalNotifications", "Critical notifications in UniFi"]
];
var S = null, O = null, CONSOLES = [];

function toast(msg) { var t = document.getElementById("toast"); t.textContent = msg; t.style.display = "block"; setTimeout(function () { t.style.display = "none"; }, 3000); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

function api(path, body) {
  var opts = { headers: { "Content-Type": "application/json" }, credentials: "same-origin" };
  if (body !== undefined) { opts.method = "POST"; opts.body = JSON.stringify(body); }
  return fetch(path, opts).then(function (r) {
    if (r.status === 403) { location.reload(); throw new Error("Your Access session has expired"); }
    return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; });
  });
}


function opt(list, selected, blank) {
  var h = blank ? '<option value="">' + esc(blank) + "</option>" : "";
  (list || []).forEach(function (x) { h += '<option value="' + x.id + '"' + (String(x.id) === String(selected) ? " selected" : "") + ">" + esc(x.name) + "</option>"; });
  return h;
}
function sitesFor(clientId) { return (O.sites || []).filter(function (s) { return String(s.clientId) === String(clientId); }); }
function fillSites(id, clientId, selected) { document.getElementById(id).innerHTML = opt(sitesFor(clientId), selected, "Main site / default"); }
function val(id) { var v = document.getElementById(id).value; return v === "" ? null : Number(v); }

function renderSettings() {
  document.getElementById("ticketTypeId").innerHTML = opt(O.ticketTypes, S.ticketTypeId, "Choose...");
  document.getElementById("resolvedStatusId").innerHTML = opt(O.statuses, S.resolvedStatusId, "Auto (Resolved or Closed)");
  document.getElementById("assetTypeId").innerHTML = opt(O.assetTypes, S.assetTypeId, "Choose...");
  document.getElementById("serialFieldId").innerHTML = opt(O.assetFields, S.serialFieldId, "Choose...");
  document.getElementById("modelFieldId").innerHTML = opt(O.assetFields, S.modelFieldId, "Don't set");
  document.getElementById("unmappedClientId").innerHTML = opt(O.clients, S.unmappedClientId, "Choose...");
  document.getElementById("setupWarn").style.display = (S.ticketTypeId && S.unmappedClientId && S.assetTypeId && S.serialFieldId) ? "none" : "block";
  fillSites("unmappedSiteId", S.unmappedClientId, S.unmappedSiteId);
  ["autoResolve", "autoCreateAssets"].forEach(function (k) { document.getElementById(k).checked = !!S[k]; });
  Object.keys(S.thresholds).forEach(function (k) { var el = document.getElementById("t_" + k); if (el) el.value = S.thresholds[k]; });
  var rows = "";
  RULES.forEach(function (r) {
    var cfg = S.rules[r[0]] || {};
    rows += "<tr><td>" + r[1] + '</td><td><input type="checkbox" id="r_' + r[0] + '"' + (cfg.enabled ? " checked" : "") + '></td><td><select id="p_' + r[0] + '">' + opt(O.priorities, cfg.priorityId, "Ticket type default") + "</select></td></tr>";
  });
  document.getElementById("ruleRows").innerHTML = rows;
}

function loadAssetFields() {
  // field list depends on the asset type, so save first then reload options
  collect(); S.serialFieldId = null; S.modelFieldId = null; // old fields belong to the old asset type
  api("/api/settings", S).then(function () { return api("/api/options"); }).then(function (o) { O = o; renderSettings(); });
}

function collect() {
  S.ticketTypeId = val("ticketTypeId"); S.resolvedStatusId = val("resolvedStatusId");
  S.assetTypeId = val("assetTypeId"); S.serialFieldId = val("serialFieldId"); S.modelFieldId = val("modelFieldId");
  S.unmappedClientId = val("unmappedClientId"); S.unmappedSiteId = val("unmappedSiteId");
  S.autoResolve = document.getElementById("autoResolve").checked;
  S.autoCreateAssets = document.getElementById("autoCreateAssets").checked;
  Object.keys(S.thresholds).forEach(function (k) { S.thresholds[k] = Number(document.getElementById("t_" + k).value); });
  RULES.forEach(function (r) { S.rules[r[0]] = { enabled: document.getElementById("r_" + r[0]).checked, priorityId: val("p_" + r[0]) }; });
  return S;
}
function saveSettings() { api("/api/settings", collect()).then(function () { toast("Settings saved"); renderSettings(); }).catch(function (e) { toast(e.message); }); }

function renderMappings() {
  var rows = "";
  CONSOLES.forEach(function (c, i) {
    var m = c.mapping || {};
    rows += "<tr><td><strong>" + esc(c.name) + '</strong><div class="mono">' + esc(c.model || "") + " " + esc(c.serial || c.mac || "") + "</div></td>" +
      "<td>" + (c.online ? '<span class="pill ok">Online</span>' : '<span class="pill bad">Offline</span>') + "</td>" +
      '<td><select id="mc_' + i + '" onchange="fillSites(\\'ms_' + i + '\\', this.value)">' + opt(O.clients, m.client_id, "Not mapped") + "</select></td>" +
      '<td><select id="ms_' + i + '"></select></td>' +
      "<td>" + (m.asset_id ? '<span class="pill ok">#' + m.asset_id + "</span>" : '<span class="pill muted">Pending</span>') + "</td></tr>";
  });
  document.getElementById("mapRows").innerHTML = rows;
  CONSOLES.forEach(function (c, i) {
    var m = c.mapping || {};
    var site = m.site_id;
    if (!site && m.client_id) { var cl = sitesFor(m.client_id); site = cl.length ? cl[0].id : null; }
    fillSites("ms_" + i, m.client_id, site);
  });
}
function saveMappings() {
  var rows = CONSOLES.map(function (c, i) {
    var client = val("mc_" + i), site = val("ms_" + i);
    if (client && !site) { var s = sitesFor(client); site = s.length ? s[0].id : null; }
    return { hostId: c.hostId, clientId: client, siteId: client ? site : null };
  });
  api("/api/mappings", rows).then(function () { toast("Mappings saved"); return loadMappings(); }).catch(function (e) { toast(e.message); });
}
function suggest() {
  api("/api/suggest").then(function (list) {
    var n = 0;
    list.forEach(function (sug) {
      var i = CONSOLES.findIndex(function (c) { return c.hostId === sug.hostId; });
      var sel = document.getElementById("mc_" + i);
      if (i >= 0 && sug.clientId && !sel.value) { sel.value = sug.clientId; fillSites("ms_" + i, sug.clientId); n++; }
    });
    toast(n ? n + " match(es) suggested, check and save" : "No new matches found");
  });
}
function loadMappings() { return api("/api/mappings").then(function (c) { CONSOLES = c; renderMappings(); }); }

function loadActivity() {
  api("/api/log").then(function (d) {
    document.getElementById("lastPoll").textContent = d.lastPoll ? "Last poll " + new Date(d.lastPoll.at).toLocaleString("en-GB") + ", " + d.lastPoll.consoles + " console(s)" : "Not polled yet";
    document.getElementById("alertRows").innerHTML = d.alerts.map(function (a) {
      return "<tr><td>" + new Date(a.opened_at).toLocaleString("en-GB") + "</td><td>" + esc(a.title) + "</td><td>" + (a.ticket_id || "") + "</td><td>" +
        (a.status === "open" ? '<span class="pill bad">Open</span>' : '<span class="pill ok">Resolved</span>') + "</td></tr>";
    }).join("") || '<tr><td colspan="4" class="mono">No alerts yet</td></tr>';
    document.getElementById("logRows").innerHTML = d.logs.map(function (l) {
      return '<tr><td class="mono">' + new Date(l.ts).toLocaleString("en-GB") + "</td><td>" +
        (l.level === "error" ? '<span class="pill bad">Error</span> ' : "") + esc(l.message) + (l.detail ? '<div class="mono">' + esc(l.detail) + "</div>" : "") + "</td></tr>";
    }).join("");
  });
}

function testConn() {
  document.getElementById("testResult").innerHTML = '<p class="mono">Testing...</p>';
  api("/api/test").then(function (r) {
    document.getElementById("testResult").innerHTML = ["unifi", "halo"].map(function (k) {
      var ok = String(r[k]).indexOf("OK") === 0;
      return "<p><strong>" + (k === "unifi" ? "UniFi Site Manager" : "HaloPSA") + '</strong> <span class="pill ' + (ok ? "ok" : "bad") + '">' + esc(r[k]) + "</span></p>";
    }).join("");
  });
}
function resetBaselines() {
  if (!confirm("Record each site's current ISP as its normal one on the next check? Only do this while every site is on its main line.")) return;
  api("/api/reset-baselines", {}).then(function () { toast("WAN baselines reset"); }).catch(function (e) { toast(e.message); });
}
function runNow() {
  toast("Checking...");
  api("/api/run", {}).then(function (r) { toast("Check done: " + r.opened + " ticket(s) raised, " + r.resolved + " resolved"); loadActivity(); loadMappings(); }).catch(function (e) { toast(e.message); });
}

document.querySelectorAll("nav button").forEach(function (b) {
  b.onclick = function () {
    document.querySelectorAll("nav button, section").forEach(function (x) { x.classList.remove("on"); });
    b.classList.add("on"); document.getElementById(b.dataset.tab).classList.add("on");
    if (b.dataset.tab === "activity") loadActivity();
  };
});

function start() {
  api("/api/me").then(function (m) { document.getElementById("me").textContent = "| " + m.email; }).catch(function () {});
  Promise.all([api("/api/settings"), api("/api/options")]).then(function (r) {
    S = r[0]; O = r[1];
    renderSettings(); loadMappings(); loadActivity();
  }).catch(function (e) { toast(e.message); });
}
start();
</script>
</body>
</html>`;
