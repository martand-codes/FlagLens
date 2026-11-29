import * as path from "node:path";
import * as vscode from "vscode";
import {
  FlagsmithAdminClient,
  cleanFlagInSource,
  computePromotionDiff,
  loadConfig,
  saveEnvironmentSnapshot,
  scanTextForFlags,
  writeTypedFlagModule,
  type EnvironmentFlagSnapshot,
  type FlagLensConfig,
  type KeepBranch,
  type UnifiedFeature,
} from "@flaglens/core";
import { FlagControlCenterPanel } from "./controlCenter.js";

const SUPPORTED_LANGS = [
  "typescript",
  "typescriptreact",
  "javascript",
  "javascriptreact",
  "python",
];

class FlagLensStore {
  private config: FlagLensConfig | null = null;
  private features: UnifiedFeature[] = [];
  private readonly _onDidUpdate = new vscode.EventEmitter<void>();
  readonly onDidUpdate = this._onDidUpdate.event;

  get currentConfig(): FlagLensConfig | null {
    return this.config;
  }

  get currentFeatures(): UnifiedFeature[] {
    return this.features;
  }

  findFeature(name: string): UnifiedFeature | undefined {
    return this.features.find((f) => f.name === name);
  }

  async refresh(): Promise<void> {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
      this.config = null;
      this.features = [];
      this._onDidUpdate.fire();
      return;
    }

    const loaded = await loadConfig(folders[0].uri.fsPath);
    if (!loaded) {
      this.config = null;
      this.features = [];
      this._onDidUpdate.fire();
      return;
    }

    this.config = loaded.config;
    try {
      const client = FlagsmithAdminClient.fromConfig(this.config);
      this.features = await client.getUnifiedFeatures(
        this.config.projectId,
        this.config.environments
      );
    } catch (err) {
      vscode.window.showWarningMessage(
        `FlagLens: Failed to sync Flagsmith (${err instanceof Error ? err.message : String(err)})`
      );
    }
    this._onDidUpdate.fire();
  }

  async toggle(flagName: string, envName?: string): Promise<void> {
    if (!this.config) return;
    const feat = this.findFeature(flagName);
    if (!feat) return;

    const targetEnv =
      envName ??
      this.config.environments[0]?.name;
    if (!targetEnv) return;

    const snap = feat.states[targetEnv];
    if (!snap) return;

    const client = FlagsmithAdminClient.fromConfig(this.config);
    try {
      await client.updateFeatureState(snap.environmentApiKey, snap.featureStateId, {
        enabled: !snap.enabled,
      });
      vscode.window.setStatusBarMessage(
        `⚡ FlagLens: ${flagName} [${targetEnv}] → ${!snap.enabled ? "ON" : "OFF"}`,
        3000
      );
      await this.refresh();
    } catch (err) {
      vscode.window.showErrorMessage(
        `FlagLens: Failed to toggle "${flagName}" (${err instanceof Error ? err.message : String(err)})`
      );
    }
  }

  async createFlag(flagName: string): Promise<void> {
    if (!this.config) return;
    const client = FlagsmithAdminClient.fromConfig(this.config);
    try {
      await client.createFeature(this.config.projectId, {
        name: flagName,
        default_enabled: false,
      });
      vscode.window.showInformationMessage(
        `⚡ Created flag "${flagName}" in Flagsmith (${this.config.projectName}).`
      );
      await this.refresh();
    } catch (err) {
      vscode.window.showErrorMessage(
        `FlagLens: Failed to create "${flagName}" (${err instanceof Error ? err.message : String(err)})`
      );
    }
  }

  async editValue(flagName: string, envName?: string): Promise<void> {
    if (!this.config) return;
    const feat = this.findFeature(flagName);
    if (!feat) return;

    const targetEnv = envName ?? this.config.environments[0]?.name;
    if (!targetEnv) return;
    const snap = feat.states[targetEnv];
    if (!snap) return;

    const nextValue = await vscode.window.showInputBox({
      title: `FlagLens: Edit "${flagName}" value (${targetEnv})`,
      prompt: "Enter string, number, or JSON value (leave empty to clear)",
      value: snap.value ?? "",
    });
    if (nextValue === undefined) return;

    const client = FlagsmithAdminClient.fromConfig(this.config);
    try {
      await client.updateFeatureState(snap.environmentApiKey, snap.featureStateId, {
        feature_state_value: nextValue === "" ? null : nextValue,
      });
      vscode.window.setStatusBarMessage(
        `⚡ FlagLens: ${flagName} [${targetEnv}] value updated`,
        3000
      );
      await this.refresh();
    } catch (err) {
      vscode.window.showErrorMessage(
        `FlagLens: Failed to update "${flagName}" (${err instanceof Error ? err.message : String(err)})`
      );
    }
  }

  async generateTypes(): Promise<void> {
    const folders = vscode.workspace.workspaceFolders;
    if (!this.config || !folders || folders.length === 0) {
      vscode.window.showWarningMessage("FlagLens: Connect a workspace first with `flaglens init`.");
      return;
    }
    const outFile = path.join(folders[0].uri.fsPath, "flaglens.generated.ts");
    await writeTypedFlagModule(outFile, this.features, this.config.projectName);
    const doc = await vscode.workspace.openTextDocument(outFile);
    await vscode.window.showTextDocument(doc);
    vscode.window.showInformationMessage(
      `⚡ Generated flaglens.generated.ts (${this.features.length} flags)`
    );
  }

  async promoteDevToProd(): Promise<void> {
    const folders = vscode.workspace.workspaceFolders;
    if (!this.config || !folders || folders.length === 0) return;
    if (this.config.environments.length < 2) {
      vscode.window.showWarningMessage("FlagLens: Need at least 2 environments to promote.");
      return;
    }

    const fromEnv = this.config.environments[0];
    const toEnv = this.config.environments[this.config.environments.length - 1];
    const diffs = computePromotionDiff(this.features, fromEnv.name, toEnv.name);

    if (diffs.length === 0) {
      vscode.window.showInformationMessage(
        `⚡ ${fromEnv.name} and ${toEnv.name} are already in sync!`
      );
      return;
    }

    const choice = await vscode.window.showWarningMessage(
      `Promote ${diffs.length} drifted flag(s) from ${fromEnv.name} → ${toEnv.name}? (A rollback snapshot will be saved automatically.)`,
      { modal: true },
      "Promote All"
    );
    if (choice !== "Promote All") return;

    await saveEnvironmentSnapshot(
      folders[0].uri.fsPath,
      this.config.projectId,
      this.config.projectName,
      toEnv,
      this.features
    );

    const client = FlagsmithAdminClient.fromConfig(this.config);
    for (const d of diffs) {
      await client.updateFeatureState(toEnv.apiKey, d.toFeatureStateId, {
        enabled: d.fromEnabled,
        feature_state_value: d.fromValue,
      });
    }

    vscode.window.showInformationMessage(
      `⚡ Promoted ${diffs.length} flag(s) to ${toEnv.name} (snapshot saved for rollback).`
    );
    await this.refresh();
  }
}

class FlagCodeLensProvider implements vscode.CodeLensProvider {
  private readonly _onDidChangeCodeLenses = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this._onDidChangeCodeLenses.event;

  constructor(private readonly store: FlagLensStore) {
    store.onDidUpdate(() => this._onDidChangeCodeLenses.fire());
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (!this.store.currentConfig) return [];
    const refs = scanTextForFlags(document.getText(), document.uri.fsPath);
    const lenses: vscode.CodeLens[] = [];

    for (const ref of refs) {
      const range = new vscode.Range(ref.line - 1, 0, ref.line - 1, 0);
      const feat = this.store.findFeature(ref.flagName);

      if (!feat) {
        lenses.push(
          new vscode.CodeLens(range, {
            title: `$(warning) Flag "${ref.flagName}" missing in Flagsmith — Click to Create`,
            command: "flaglens.createFlag",
            arguments: [ref.flagName],
          })
        );
        continue;
      }

      const envSummaries = this.store.currentConfig.environments.map((env) => {
        const snap = feat.states[env.name];
        if (!snap) return `${env.name}: —`;
        const icon = snap.enabled ? "● ON" : "○ OFF";
        const val = snap.value ? ` (${snap.value})` : "";
        return `${env.name}: ${icon}${val}`;
      });

      const primaryEnv = this.store.currentConfig.environments[0]?.name ?? "Development";
      lenses.push(
        new vscode.CodeLens(range, {
          title: `$(rocket) ${envSummaries.join(" | ")}${feat.hasDrift ? "  $(alert) DRIFT" : ""}  ·  [Toggle ${primaryEnv}]`,
          command: "flaglens.toggleFlag",
          arguments: [ref.flagName, primaryEnv],
        }),
        new vscode.CodeLens(range, {
          title: `$(edit) Edit Value`,
          command: "flaglens.editValue",
          arguments: [ref.flagName, primaryEnv],
        })
      );
    }

    return lenses;
  }
}

class FlagHoverProvider implements vscode.HoverProvider {
  constructor(private readonly store: FlagLensStore) {}

  provideHover(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.Hover | null {
    const config = this.store.currentConfig;
    if (!config) return null;

    const refs = scanTextForFlags(document.getText(), document.uri.fsPath);
    const match = refs.find(
      (r) =>
        r.line - 1 === position.line &&
        position.character >= r.column - 1 &&
        position.character <= r.endColumn - 1
    );
    if (!match) return null;

    const feat = this.store.findFeature(match.flagName);
    const md = new vscode.MarkdownString(undefined, true);
    md.isTrusted = true;

    if (!feat) {
      const createArgs = encodeURIComponent(JSON.stringify([match.flagName]));
      md.appendMarkdown(`### ⚠ Missing Flag: \`${match.flagName}\`\n\n`);
      md.appendMarkdown(`Not found in Flagsmith project **${config.projectName}**.\n\n`);
      md.appendMarkdown(`[⚡ Create Flag in Flagsmith](command:flaglens.createFlag?${createArgs})`);
      return new vscode.Hover(md);
    }

    md.appendMarkdown(`### ⚡ Flagsmith: \`${feat.name}\` ${feat.hasDrift ? "*(⚠ Drift)*" : "*(In Sync)*"}\n\n`);
    if (feat.description) {
      md.appendMarkdown(`${feat.description}\n\n`);
    }
    md.appendMarkdown(`| Environment | State | Value |\n| :--- | :--- | :--- |\n`);
    for (const env of config.environments) {
      const snap = feat.states[env.name];
      if (!snap) continue;
      const stateLabel = snap.enabled ? "🟢 ON" : "🔴 OFF";
      const valLabel = snap.value ? `\`${snap.value}\`` : "—";
      md.appendMarkdown(`| **${env.name}** | ${stateLabel} | ${valLabel} |\n`);
    }

    const primaryEnv = config.environments[0]?.name ?? "Development";
    const toggleArgs = encodeURIComponent(JSON.stringify([feat.name, primaryEnv]));
    const editArgs = encodeURIComponent(JSON.stringify([feat.name, primaryEnv]));
    md.appendMarkdown(
      `\n[Toggle ${primaryEnv}](command:flaglens.toggleFlag?${toggleArgs}) · [Edit Value](command:flaglens.editValue?${editArgs}) · [Open Flagsmith](command:flaglens.openDashboard)`
    );

    return new vscode.Hover(md);
  }
}

class FlagQuickFixProvider implements vscode.CodeActionProvider {
  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range,
    context: vscode.CodeActionContext
  ): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    for (const diag of context.diagnostics) {
      if (diag.source !== "FlagLens") continue;
      const flagName = document.getText(diag.range);
      const fix = new vscode.CodeAction(
        `⚡ Create "${flagName}" in Flagsmith`,
        vscode.CodeActionKind.QuickFix
      );
      fix.command = {
        command: "flaglens.createFlag",
        title: `Create "${flagName}" in Flagsmith`,
        arguments: [flagName],
      };
      fix.isPreferred = true;
      actions.push(fix);
    }

    // AST Flag Cleanup Quick Fixes on any flag call on the current line
    const refs = scanTextForFlags(document.getText(), document.uri.fsPath);
    const lineRef = refs.find((r) => r.line - 1 === range.start.line);
    if (lineRef && lineRef.callType === "hasFeature") {
      for (const branch of ["on", "off"] as const) {
        const cleanAction = new vscode.CodeAction(
          `🧹 Clean up "${lineRef.flagName}" (keep ${branch.toUpperCase()} branch)`,
          vscode.CodeActionKind.RefactorRewrite
        );
        cleanAction.command = {
          command: "flaglens.cleanFlag",
          title: `Clean up ${lineRef.flagName}`,
          arguments: [document.uri, lineRef.flagName, branch],
        };
        actions.push(cleanAction);
      }
    }

    return actions;
  }
}

type FlagTreeNode =
  | { kind: "feature"; feature: UnifiedFeature }
  | { kind: "envState"; flagName: string; snapshot: EnvironmentFlagSnapshot };

class FlagSidebarProvider implements vscode.TreeDataProvider<FlagTreeNode> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private readonly store: FlagLensStore) {
    store.onDidUpdate(() => this._onDidChangeTreeData.fire());
  }

  getTreeItem(element: FlagTreeNode): vscode.TreeItem {
    if (element.kind === "feature") {
      const item = new vscode.TreeItem(
        element.feature.name,
        vscode.TreeItemCollapsibleState.Expanded
      );
      item.description = element.feature.hasDrift ? "DRIFT" : "SYNC";
      item.iconPath = new vscode.ThemeIcon(
        element.feature.hasDrift ? "warning" : "symbol-boolean"
      );
      item.contextValue = "flagFeature";
      return item;
    }

    const { snapshot, flagName } = element;
    const item = new vscode.TreeItem(
      `${snapshot.environmentName}: ${snapshot.enabled ? "ON" : "OFF"}`,
      vscode.TreeItemCollapsibleState.None
    );
    item.description = snapshot.value ?? "";
    item.iconPath = new vscode.ThemeIcon(
      snapshot.enabled ? "pass-filled" : "circle-large-outline"
    );
    item.contextValue = "flagEnvState";
    item.command = {
      command: "flaglens.toggleFlag",
      title: "Toggle Flag",
      arguments: [flagName, snapshot.environmentName],
    };
    return item;
  }

  getChildren(element?: FlagTreeNode): FlagTreeNode[] {
    if (!this.store.currentConfig) return [];
    if (!element) {
      return this.store.currentFeatures.map((feature) => ({
        kind: "feature",
        feature,
      }));
    }
    if (element.kind === "feature") {
      return Object.values(element.feature.states).map((snapshot) => ({
        kind: "envState",
        flagName: element.feature.name,
        snapshot,
      }));
    }
    return [];
  }
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const store = new FlagLensStore();
  const diagnostics = vscode.languages.createDiagnosticCollection("flaglens");

  const statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    100
  );
  statusBar.command = "flaglens.flagsView.focus";
  const updateStatusBar = () => {
    const cfg = store.currentConfig;
    if (!cfg) {
      statusBar.hide();
      return;
    }
    const driftCount = store.currentFeatures.filter((f) => f.hasDrift).length;
    statusBar.text =
      driftCount > 0
        ? `$(rocket) FlagLens: ${cfg.projectName} ($(alert) ${driftCount} Drift)`
        : `$(rocket) FlagLens: ${cfg.projectName} ($(check) Sync)`;
    statusBar.tooltip = `Self-hosted Flagsmith (${cfg.apiUrl}) — Click to open FlagLens sidebar`;
    statusBar.show();
  };

  const updateDiagnostics = (doc: vscode.TextDocument) => {
    if (!store.currentConfig || !SUPPORTED_LANGS.includes(doc.languageId)) {
      diagnostics.delete(doc.uri);
      return;
    }
    const refs = scanTextForFlags(doc.getText(), doc.uri.fsPath);
    const diags: vscode.Diagnostic[] = [];
    for (const ref of refs) {
      if (!store.findFeature(ref.flagName)) {
        const range = new vscode.Range(
          ref.line - 1,
          ref.column - 1,
          ref.line - 1,
          ref.endColumn - 1
        );
        const diag = new vscode.Diagnostic(
          range,
          `Flag "${ref.flagName}" does not exist in Flagsmith (${store.currentConfig.projectName}).`,
          vscode.DiagnosticSeverity.Warning
        );
        diag.source = "FlagLens";
        diags.push(diag);
      }
    }
    diagnostics.set(doc.uri, diags);
  };

  store.onDidUpdate(() => {
    vscode.workspace.textDocuments.forEach(updateDiagnostics);
    updateStatusBar();
    void FlagControlCenterPanel.refreshIfOpen();
  });

  context.subscriptions.push(
    statusBar,
    diagnostics,
    vscode.languages.registerCodeLensProvider(
      SUPPORTED_LANGS.map((language) => ({ language })),
      new FlagCodeLensProvider(store)
    ),
    vscode.languages.registerCodeActionsProvider(
      SUPPORTED_LANGS.map((language) => ({ language })),
      new FlagQuickFixProvider(),
      {
        providedCodeActionKinds: [
          vscode.CodeActionKind.QuickFix,
          vscode.CodeActionKind.RefactorRewrite,
        ],
      }
    ),
    vscode.languages.registerHoverProvider(
      SUPPORTED_LANGS.map((language) => ({ language })),
      new FlagHoverProvider(store)
    ),
    vscode.window.registerTreeDataProvider(
      "flaglens.flagsView",
      new FlagSidebarProvider(store)
    ),
    vscode.commands.registerCommand("flaglens.refresh", () => store.refresh()),
    vscode.commands.registerCommand(
      "flaglens.toggleFlag",
      async (arg1: string | FlagTreeNode, arg2?: string) => {
        if (typeof arg1 === "string") {
          await store.toggle(arg1, arg2);
        } else if (arg1 && arg1.kind === "envState") {
          await store.toggle(arg1.flagName, arg1.snapshot.environmentName);
        }
      }
    ),
    vscode.commands.registerCommand(
      "flaglens.editValue",
      async (arg1: string | FlagTreeNode, arg2?: string) => {
        if (typeof arg1 === "string") {
          await store.editValue(arg1, arg2);
        } else if (arg1 && arg1.kind === "envState") {
          await store.editValue(arg1.flagName, arg1.snapshot.environmentName);
        }
      }
    ),
    vscode.commands.registerCommand("flaglens.generateTypes", () =>
      store.generateTypes()
    ),
    vscode.commands.registerCommand("flaglens.promote", () =>
      store.promoteDevToProd()
    ),
    vscode.commands.registerCommand("flaglens.openControlCenter", () =>
      FlagControlCenterPanel.show({
        getConfig: () => store.currentConfig,
        getFeatures: () => store.currentFeatures,
        refresh: () => store.refresh(),
        toggle: (flagName, envName) => store.toggle(flagName, envName),
        editValue: (flagName, envName) => store.editValue(flagName, envName),
        promote: () => store.promoteDevToProd(),
        generateTypes: () => store.generateTypes(),
      })
    ),
    vscode.commands.registerCommand("flaglens.createFlag", (flagName: string) =>
      store.createFlag(flagName)
    ),
    vscode.commands.registerCommand(
      "flaglens.cleanFlag",
      async (uri: vscode.Uri, flagName: string, keep: KeepBranch) => {
        const doc = await vscode.workspace.openTextDocument(uri);
        const res = cleanFlagInSource(doc.getText(), doc.uri.fsPath, flagName, keep);
        if (!res.changed) return;

        const edit = new vscode.WorkspaceEdit();
        const fullRange = new vscode.Range(
          doc.positionAt(0),
          doc.positionAt(doc.getText().length)
        );
        edit.replace(uri, fullRange, res.code);
        await vscode.workspace.applyEdit(edit);
        vscode.window.showInformationMessage(
          `🧹 Cleaned up ${res.replacements} "${flagName}" reference(s) (kept ${keep.toUpperCase()}).`
        );
      }
    ),
    vscode.commands.registerCommand("flaglens.openDashboard", () => {
      const url = store.currentConfig?.apiUrl ?? "http://localhost:8000";
      void vscode.env.openExternal(vscode.Uri.parse(url));
    }),
    vscode.workspace.onDidChangeTextDocument((e) => updateDiagnostics(e.document)),
    vscode.workspace.onDidOpenTextDocument(updateDiagnostics)
  );

  const watcher = vscode.workspace.createFileSystemWatcher("**/.flaglens.json");
  watcher.onDidChange(() => void store.refresh());
  watcher.onDidCreate(() => void store.refresh());
  context.subscriptions.push(watcher);

  await store.refresh();
}

export function deactivate(): void {}
