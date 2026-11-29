import * as vscode from "vscode";
import type { FlagLensConfig, UnifiedFeature } from "@flaglens/core";

export interface ControlCenterActions {
  getConfig: () => FlagLensConfig | null;
  getFeatures: () => UnifiedFeature[];
  refresh: () => Promise<void>;
  toggle: (flagName: string, envName: string) => Promise<void>;
  editValue: (flagName: string, envName: string) => Promise<void>;
  promote: () => Promise<void>;
  generateTypes: () => Promise<void>;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function fetchProxyStats(): Promise<{
  hits: number;
  misses: number;
  staleFallbacks: number;
  cachedKeys: number;
} | null> {
  try {
    const res = await fetch("http://127.0.0.1:8085/_flaglens/stats");
    if (!res.ok) return null;
    return (await res.json()) as {
      hits: number;
      misses: number;
      staleFallbacks: number;
      cachedKeys: number;
    };
  } catch {
    return null;
  }
}

export class FlagControlCenterPanel {
  private static current: FlagControlCenterPanel | undefined;
  private readonly panel: vscode.WebviewPanel;
  private readonly disposables: vscode.Disposable[] = [];

  private constructor(
    panel: vscode.WebviewPanel,
    private readonly actions: ControlCenterActions
  ) {
    this.panel = panel;
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    this.panel.webview.onDidReceiveMessage(
      async (msg: { type: string; flagName?: string; envName?: string }) => {
        if (msg.type === "refresh") {
          await this.actions.refresh();
        } else if (msg.type === "toggle" && msg.flagName && msg.envName) {
          await this.actions.toggle(msg.flagName, msg.envName);
        } else if (msg.type === "editValue" && msg.flagName && msg.envName) {
          await this.actions.editValue(msg.flagName, msg.envName);
        } else if (msg.type === "promote") {
          await this.actions.promote();
        } else if (msg.type === "generateTypes") {
          await this.actions.generateTypes();
        }
      },
      null,
      this.disposables
    );
  }

  static async show(actions: ControlCenterActions): Promise<FlagControlCenterPanel> {
    if (FlagControlCenterPanel.current) {
      FlagControlCenterPanel.current.panel.reveal(vscode.ViewColumn.One);
      await FlagControlCenterPanel.current.render();
      return FlagControlCenterPanel.current;
    }

    const panel = vscode.window.createWebviewPanel(
      "flaglensControlCenter",
      "⚡ FlagLens Control Center",
      vscode.ViewColumn.One,
      { enableScripts: true }
    );

    const instance = new FlagControlCenterPanel(panel, actions);
    FlagControlCenterPanel.current = instance;
    await instance.render();
    return instance;
  }

  static async refreshIfOpen(): Promise<void> {
    if (FlagControlCenterPanel.current) {
      await FlagControlCenterPanel.current.render();
    }
  }

  async render(): Promise<void> {
    const config = this.actions.getConfig();
    const features = this.actions.getFeatures();
    const proxyStats = await fetchProxyStats();
    this.panel.webview.html = this.buildHtml(config, features, proxyStats);
  }

  private buildHtml(
    config: FlagLensConfig | null,
    features: UnifiedFeature[],
    proxyStats: {
      hits: number;
      misses: number;
      staleFallbacks: number;
      cachedKeys: number;
    } | null
  ): string {
    if (!config) {
      return `<!doctype html><html><body style="font-family:var(--vscode-font-family);padding:24px;color:var(--vscode-foreground);">
        <h2>⚡ FlagLens Control Center</h2>
        <p>No <code>.flaglens.json</code> found in this workspace. Run <code>flaglens init</code> in your terminal first.</p>
      </body></html>`;
    }

    const driftCount = features.filter((f) => f.hasDrift).length;
    const envHeaders = config.environments
      .map((e) => `<th>${escapeHtml(e.name)}</th>`)
      .join("");

    const rows = features
      .map((feat) => {
        const envCells = config.environments
          .map((env) => {
            const snap = feat.states[env.name];
            if (!snap) return `<td data-label="${escapeHtml(env.name)}">—</td>`;
            const valDisplay = snap.value
              ? `<code class="val">${escapeHtml(snap.value)}</code>`
              : `<span class="muted">empty</span>`;
            return `<td data-label="${escapeHtml(env.name)}">
              <div class="cell">
                <button class="pill ${snap.enabled ? "on" : "off"}" onclick="post('toggle','${escapeHtml(feat.name)}','${escapeHtml(env.name)}')">
                  ${snap.enabled ? "● ON" : "○ OFF"}
                </button>
                ${valDisplay}
                <button class="mini" title="Edit Value" onclick="post('editValue','${escapeHtml(feat.name)}','${escapeHtml(env.name)}')">Edit</button>
              </div>
            </td>`;
          })
          .join("");

        return `<tr>
          <td data-label="Flag"><strong>${escapeHtml(feat.name)}</strong></td>
          ${envCells}
          <td data-label="Status">
            <span class="status ${feat.hasDrift ? "drift" : "sync"}">
              ${feat.hasDrift ? "⚠ DRIFT" : "✔ SYNC"}
            </span>
          </td>
        </tr>`;
      })
      .join("");

    const proxyBanner = proxyStats
      ? `<div class="proxy-bar">
          <strong>⚡ Edge Proxy Active (127.0.0.1:8085):</strong>
          <span>Hits: <b>${proxyStats.hits}</b></span>
          <span>Misses: <b>${proxyStats.misses}</b></span>
          <span>Stale Fallbacks: <b>${proxyStats.staleFallbacks}</b></span>
          <span>Cached Keys: <b>${proxyStats.cachedKeys}</b></span>
        </div>`
      : `<div class="proxy-bar muted">Edge Proxy (port 8085) offline — start with <code>flaglens proxy</code> for &lt;1ms reads.</div>`;

    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; }
    body { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: #e5e5e5; background: #000000; padding: 20px; margin: 0; }
    .header { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; padding-bottom: 14px; border-bottom: 1px dashed #262626; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    button { cursor: pointer; font-family: inherit; border: 1px solid #52525b; border-radius: 4px; padding: 6px 12px; font-size: 11px; font-weight: 700; background: #18181b; color: #fafafa; }
    button:hover { background: #27272a; }
    button.secondary { border-color: #262626; background: #0a0a0a; color: #a3a3a3; }
    button.mini { padding: 2px 8px; font-size: 10px; border-color: #262626; background: #0a0a0a; color: #a3a3a3; }
    button.pill { padding: 3px 10px; border-radius: 4px; font-size: 11px; }
    button.pill.on { border-color: rgba(34,197,94,0.5); background: rgba(34,197,94,0.1); color: #22c55e; }
    button.pill.off { border-color: rgba(239,68,68,0.5); background: rgba(239,68,68,0.1); color: #ef4444; }
    .proxy-bar { padding: 10px 14px; border-radius: 6px; background: #0a0a0a; border: 1px solid #262626; display: flex; gap: 16px; flex-wrap: wrap; font-size: 11px; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; background: #0a0a0a; border: 1px solid #262626; border-radius: 6px; overflow: hidden; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #262626; vertical-align: middle; font-size: 12px; }
    th { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #737373; background: #000000; }
    .cell { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .val { background: #000000; border: 1px solid #262626; padding: 2px 6px; border-radius: 4px; font-size: 11px; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #fafafa; }
    .muted { color: #737373; font-size: 11px; }
    .status { font-size: 10px; font-weight: 700; padding: 3px 8px; border-radius: 4px; border: 1px solid transparent; }
    .status.drift { border-color: rgba(245,158,11,0.5); background: rgba(245,158,11,0.1); color: #f59e0b; }
    .status.sync { border-color: rgba(34,197,94,0.4); background: rgba(34,197,94,0.1); color: #22c55e; }
    @media (max-width: 720px) {
      body { padding: 12px; }
      table, thead, tbody, tr, td { display: block; width: 100%; }
      thead { display: none; }
      table { border: none; background: transparent; }
      tr { background: #0a0a0a; border: 1px solid #262626; border-radius: 6px; margin-bottom: 12px; padding: 10px 12px; }
      td { border-bottom: 1px dashed #262626; padding: 8px 0; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
      td:last-child { border-bottom: none; }
      td::before { content: attr(data-label); font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #737373; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h2 style="margin:0;">⚡ FlagLens Control Center</h2>
      <div class="muted">${escapeHtml(config.organisationName)} / ${escapeHtml(config.projectName)} · ${escapeHtml(config.apiUrl)} · ${driftCount > 0 ? `⚠ ${driftCount} drifted` : "✔ All in sync"}</div>
    </div>
    <div class="actions">
      <button onclick="post('promote')">Promote Dev → Prod</button>
      <button class="secondary" onclick="post('generateTypes')">Generate Types</button>
      <button class="secondary" onclick="post('refresh')">Refresh</button>
    </div>
  </div>
  ${proxyBanner}
  <table>
    <thead>
      <tr><th>Flag Name</th>${envHeaders}<th>Status</th></tr>
    </thead>
    <tbody>
      ${rows || '<tr><td colspan="4" class="muted">No flags found.</td></tr>'}
    </tbody>
  </table>
  <script>
    const vscode = acquireVsCodeApi();
    function post(type, flagName, envName) {
      vscode.postMessage({ type, flagName, envName });
    }
  </script>
</body>
</html>`;
  }

  private dispose(): void {
    FlagControlCenterPanel.current = undefined;
    this.panel.dispose();
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
  }
}
