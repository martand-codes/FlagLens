import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { Flagsmith } from "flagsmith-nodejs";

function resolveEnvironmentKey() {
  if (process.env.FLAGSMITH_ENV_KEY) {
    return {
      envKey: process.env.FLAGSMITH_ENV_KEY,
      apiUrl: process.env.FLAGSMITH_API_URL ?? "http://127.0.0.1:8000/api/v1/",
    };
  }
  const configPath = path.resolve(process.cwd(), ".flaglens.json");
  if (fs.existsSync(configPath)) {
    const cfg = JSON.parse(fs.readFileSync(configPath, "utf8"));
    const devEnv = cfg.environments?.[0];
    if (devEnv?.apiKey) {
      const base = (process.env.USE_EDGE_PROXY === "1" ? "http://127.0.0.1:8085" : cfg.apiUrl)
        .replace("://localhost", "://127.0.0.1")
        .replace(/\/+$/, "");
      return {
        envKey: devEnv.apiKey,
        apiUrl: `${base}/api/v1/`,
      };
    }
  }
  return null;
}

const resolved = resolveEnvironmentKey();
if (!resolved) {
  console.error("Missing Flagsmith config. Run `flaglens init` in examples/demo-app or set FLAGSMITH_ENV_KEY.");
  process.exit(1);
}

const flagsmith = new Flagsmith({
  environmentKey: resolved.envKey,
  apiUrl: resolved.apiUrl,
});

const PORT = Number(process.env.PORT ?? 4000);

function parsePricingConfig(rawValue) {
  const fallback = { proPrice: 29, badge: "STANDARD", discountPct: 0 };
  if (!rawValue || typeof rawValue !== "string") return fallback;
  try {
    return { ...fallback, ...JSON.parse(rawValue) };
  } catch {
    return fallback;
  }
}

async function evaluateAllFlags() {
  const start = performance.now();
  const flags = await flagsmith.getEnvironmentFlags();
  const evalMs = (performance.now() - start).toFixed(2);

  const heroEnabled = flags.isFeatureEnabled("hero_banner");
  const heroText = flags.getFeatureValue("hero_banner") ?? "Welcome to Acme Cloud";
  const maintenanceEnabled = flags.isFeatureEnabled("maintenance_mode");
  const pricingEnabled = flags.isFeatureEnabled("pricing_config");
  const pricing = parsePricingConfig(flags.getFeatureValue("pricing_config"));
  const aiCopilotEnabled = flags.isFeatureEnabled("ai_copilot_beta");

  return {
    evalMs,
    apiUrl: resolved.apiUrl,
    heroEnabled,
    heroText,
    maintenanceEnabled,
    pricingEnabled,
    pricing,
    aiCopilotEnabled,
  };
}

const server = http.createServer(async (req, res) => {
  if (req.url === "/api/flags") {
    const state = await evaluateAllFlags();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(state));
    return;
  }

  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>acme-cloud :: flaglens live showcase</title>
  <style>
    :root {
      --bg: #000000;
      --panel: #080808;
      --card: #0c0c0c;
      --border: #262626;
      --text: #e5e5e5;
      --muted: #737373;
      --green: #22c55e;
      --red: #ef4444;
      --cyan: #e5e5e5;
      --amber: #f59e0b;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    * { box-sizing: border-box; }
    body {
      font-family: var(--mono);
      background: var(--bg);
      color: var(--text);
      margin: 0;
      padding: 24px;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow-x: hidden;
    }
    .bg-float {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
      z-index: 0;
    }
    .bg-icon {
      position: absolute;
      color: rgba(255, 255, 255, 0.07);
      font-size: 28px;
      font-weight: 700;
      user-select: none;
      animation: drift 14s ease-in-out infinite;
    }
    @keyframes drift {
      0%, 100% { transform: translate3d(0, 0, 0) rotate(0deg); }
      50% { transform: translate3d(16px, -22px, 0) rotate(8deg); }
    }
    .shell { position: relative; width: 100%; max-width: 1140px; border: 1px solid var(--border); border-radius: 8px; background: var(--panel); box-shadow: 0 24px 60px rgba(0,0,0,0.9); overflow: hidden; }
    .titlebar { position: relative; z-index: 1; display: flex; justify-content: space-between; align-items: center; padding: 12px 18px; background: #000000; border-bottom: 1px solid var(--border); font-size: 12px; }
    .dots { display: flex; gap: 7px; align-items: center; }
    .dot-win { width: 10px; height: 10px; border-radius: 50%; }
    .body { position: relative; z-index: 1; padding: 26px; }
    .hud { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; padding-bottom: 18px; border-bottom: 1px dashed var(--border); margin-bottom: 20px; }
    .brand { font-size: 18px; font-weight: 700; color: #ffffff; }
    .latency { padding: 5px 12px; border: 1px solid rgba(34,197,94,0.4); border-radius: 4px; background: rgba(34,197,94,0.08); color: var(--green); font-size: 12px; font-weight: 700; }
    .matrix { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 12px; margin-bottom: 20px; }
    .flag-chip { padding: 12px 14px; border: 1px solid var(--border); border-radius: 6px; background: var(--card); display: flex; justify-content: space-between; align-items: center; font-size: 12px; gap: 8px; }
    .led { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; font-size: 11px; flex-shrink: 0; }
    .led.on { color: var(--green); }
    .led.off { color: var(--red); }
    .led-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; box-shadow: 0 0 8px currentColor; }
    .banner { padding: 16px 20px; border: 1px solid #3f3f46; background: #111111; border-radius: 6px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 14px; color: #fafafa; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 18px; margin-bottom: 20px; }
    .card { border: 1px solid var(--border); border-radius: 6px; background: var(--card); padding: 26px; min-height: 195px; display: flex; flex-direction: column; justify-content: space-between; }
    .card-title { font-size: 14px; font-weight: 700; color: #ffffff; margin: 0 0 12px; display: flex; justify-content: space-between; }
    .price { font-size: 42px; font-weight: 800; color: #ffffff; margin: 8px 0; }
    .tag { font-size: 10px; padding: 2px 7px; border-radius: 4px; border: 1px solid var(--border); color: var(--amber); }
    .locked { opacity: 0.55; border-style: dashed; }
    .maint { padding: 36px 20px; border: 1px solid var(--amber); background: rgba(245,158,11,0.06); border-radius: 6px; text-align: center; color: #fde68a; margin-bottom: 16px; }
    .logbox { border: 1px solid var(--border); border-radius: 6px; background: #000000; padding: 12px 14px; font-size: 11px; color: var(--muted); max-height: 130px; overflow-y: auto; }
    .logline { margin: 3px 0; }
    .logline b { color: var(--green); }
    .btn { margin-top: 10px; padding: 7px 12px; border-radius: 4px; border: 1px solid #52525b; background: #18181b; color: #fafafa; font-family: var(--mono); font-size: 12px; font-weight: 700; cursor: pointer; }
    @media (max-width: 640px) {
      body { padding: 12px 10px; }
      .body { padding: 14px; }
      .titlebar { flex-wrap: wrap; gap: 6px; }
      .price { font-size: 28px; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <div class="bg-float" aria-hidden="true">
      <span class="bg-icon" style="top:14%;left:6%;animation-duration:13s;">&gt;_</span>
      <span class="bg-icon" style="top:20%;right:8%;animation-duration:17s;animation-delay:-4s;">&#9873;</span>
      <span class="bg-icon" style="bottom:18%;left:14%;animation-duration:15s;animation-delay:-7s;">{ }</span>
      <span class="bg-icon" style="bottom:14%;right:14%;animation-duration:19s;animation-delay:-2s;">&#9889;</span>
      <span class="bg-icon" style="top:52%;left:48%;animation-duration:21s;animation-delay:-9s;">::</span>
    </div>
    <div class="titlebar">
      <div class="dots">
        <span class="dot-win" style="background:#ef4444"></span>
        <span class="dot-win" style="background:#f59e0b"></span>
        <span class="dot-win" style="background:#10b981"></span>
        <span style="margin-left:8px;color:var(--muted);">flaglens@localhost:~/acme-cloud — live-telemetry</span>
      </div>
      <div style="color:var(--muted);">${resolved.apiUrl}</div>
    </div>

    <div class="body">
      <div class="hud">
        <div class="brand">&gt;_ ACME_CLOUD // FLAGSMITH RUNTIME</div>
        <div id="eval-ms" class="latency">EVAL: ...ms</div>
      </div>

      <div id="pills" class="matrix"></div>
      <div id="app-body"></div>

      <div class="logbox" id="logbox">
        <div class="logline">[boot] Connected to Flagsmith SDK · polling every 1000ms</div>
      </div>
    </div>
  </div>

  <script>
    let prevJson = null;

    function chip(name, on) {
      return '<div class="flag-chip"><span>' + name + '</span><span class="led ' + (on ? 'on' : 'off') + '"><span class="led-dot"></span>' + (on ? 'ON' : 'OFF') + '</span></div>';
    }

    function appendLog(msg) {
      const box = document.getElementById('logbox');
      const div = document.createElement('div');
      div.className = 'logline';
      div.innerHTML = '<span style="color:#475569">[' + new Date().toLocaleTimeString() + ']</span> ' + msg;
      box.prepend(div);
    }

    function launchCopilot(btn) {
      btn.textContent = '● COPILOT ONLINE';
      btn.style.borderColor = 'var(--green)';
      btn.style.color = 'var(--green)';
      appendLog('<b>[COPILOT]</b> AI_COPILOT.EXE launched (verified ai_copilot_beta=ON)');
    }

    async function sync() {
      try {
        const res = await fetch('/api/flags');
        const s = await res.json();
        document.getElementById('eval-ms').textContent = 'EVAL: ' + s.evalMs + 'ms';
        document.getElementById('pills').innerHTML =
          chip('hero_banner', s.heroEnabled) +
          chip('pricing_config', s.pricingEnabled) +
          chip('ai_copilot_beta', s.aiCopilotEnabled) +
          chip('maintenance_mode', s.maintenanceEnabled);

        const sig = JSON.stringify({
          h: [s.heroEnabled, s.heroText],
          m: s.maintenanceEnabled,
          p: [s.pricingEnabled, s.pricing],
          a: s.aiCopilotEnabled
        });
        if (prevJson && prevJson !== sig) {
          appendLog('<b>[SYNC]</b> Flag state change applied live without reload');
        }
        prevJson = sig;

        if (s.maintenanceEnabled) {
          document.getElementById('app-body').innerHTML =
            '<div class="maint"><h3 style="margin:0 0 8px;">⚠ SYSTEM IN MAINTENANCE MODE</h3><div>Global kill-switch <code>maintenance_mode=ON</code> enforced via Flagsmith.</div></div>';
          return;
        }

        const finalPrice = s.pricingEnabled
          ? Math.round(s.pricing.proPrice * (1 - s.pricing.discountPct / 100))
          : s.pricing.proPrice;

        const promoHtml = s.heroEnabled
          ? '<div class="banner"><span>&gt; ' + s.heroText + '</span><span class="tag">hero_banner</span></div>'
          : '';

        const aiCard = s.aiCopilotEnabled
          ? '<div class="card" style="border-color:rgba(16,185,129,0.5);"><div class="card-title"><span>AI_COPILOT.EXE</span><span class="tag" style="color:var(--green);">UNLOCKED</span></div><div style="font-size:12px;color:var(--muted);">Feature gate <code>ai_copilot_beta</code> is active.</div><button class="btn" onclick="launchCopilot(this)">$ launch-copilot</button></div>'
          : '<div class="card locked"><div class="card-title"><span>AI_COPILOT.EXE</span><span class="tag" style="color:var(--red);">LOCKED</span></div><div style="font-size:12px;color:var(--muted);">Flip <code>ai_copilot_beta</code> ON in VS Code or FlagLens TUI to unlock.</div></div>';

        const pricingCard = '<div class="card"><div class="card-title"><span>PRO_TIER_CONFIG</span><span class="tag">' + s.pricing.badge + '</span></div><div class="price">$' + finalPrice + '<span style="font-size:13px;color:var(--muted);">/mo</span></div><div style="font-size:12px;color:var(--muted);">JSON payload: discount=' + (s.pricingEnabled ? s.pricing.discountPct : 0) + '%</div></div>';

        document.getElementById('app-body').innerHTML = promoHtml + '<div class="grid">' + pricingCard + aiCard + '</div>';
      } catch (e) {}
    }

    sync();
    setInterval(sync, 1000);
  </script>
</body>
</html>`);
});

server.listen(PORT, () => {
  console.log(`FlagLens Demo App listening on http://localhost:${PORT}`);
});
