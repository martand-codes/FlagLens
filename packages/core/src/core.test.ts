import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { scanTextForFlags } from "./scanner.js";
import { generateTypedFlagModule } from "./codegen.js";
import {
  computePromotionDiff,
  listSnapshots,
  saveEnvironmentSnapshot,
} from "./snapshots.js";
import { loadConfig, saveConfig } from "./config.js";
import { createEdgeProxyServer } from "./proxy.js";
import { cleanFlagInSource } from "./cleaner.js";
import type { FlagLensConfig, UnifiedFeature } from "./types.js";

describe("scanTextForFlags", () => {
  it("detects hasFeature and getValue calls with accurate line and columns", () => {
    const sample = [
      'if (flagsmith.hasFeature("hero_banner")) {',
      '  const text = flagsmith.getValue("hero_banner");',
      '  if (flags.isEnabled(\'dark_mode\')) {}',
      "}",
    ].join("\n");

    const refs = scanTextForFlags(sample, "app.ts");
    assert.equal(refs.length, 3);
    assert.equal(refs[0].flagName, "hero_banner");
    assert.equal(refs[0].line, 1);
    assert.equal(refs[0].callType, "hasFeature");

    assert.equal(refs[1].flagName, "hero_banner");
    assert.equal(refs[1].line, 2);
    assert.equal(refs[1].callType, "getValue");

    assert.equal(refs[2].flagName, "dark_mode");
    assert.equal(refs[2].line, 3);
  });
});

describe("generateTypedFlagModule", () => {
  it("generates typed FlagName union and inferred FlagValueMap", () => {
    const features: UnifiedFeature[] = [
      {
        featureId: 1,
        name: "hero_banner",
        description: "Hero text",
        hasDrift: false,
        states: {
          Development: {
            environmentId: 2,
            environmentName: "Development",
            environmentApiKey: "dev-key",
            featureStateId: 10,
            enabled: true,
            value: "Cyberpunk Sale",
          },
        },
      },
      {
        featureId: 2,
        name: "max_retries",
        description: null,
        hasDrift: false,
        states: {
          Development: {
            environmentId: 2,
            environmentName: "Development",
            environmentApiKey: "dev-key",
            featureStateId: 11,
            enabled: true,
            value: "3",
          },
        },
      },
    ];

    const out = generateTypedFlagModule(features, "Shipper");
    assert.match(out, /"hero_banner"/);
    assert.match(out, /"hero_banner": string;/);
    assert.match(out, /"max_retries": number;/);
    assert.match(out, /createTypedFlags/);
  });
});

describe("computePromotionDiff", () => {
  it("returns only features whose enabled state or value differs between environments", () => {
    const features: UnifiedFeature[] = [
      {
        featureId: 1,
        name: "hero_banner",
        description: null,
        hasDrift: true,
        states: {
          Development: {
            environmentId: 2,
            environmentName: "Development",
            environmentApiKey: "dev",
            featureStateId: 2,
            enabled: true,
            value: "New",
          },
          Production: {
            environmentId: 1,
            environmentName: "Production",
            environmentApiKey: "prod",
            featureStateId: 1,
            enabled: false,
            value: "Old",
          },
        },
      },
      {
        featureId: 2,
        name: "synced_flag",
        description: null,
        hasDrift: false,
        states: {
          Development: {
            environmentId: 2,
            environmentName: "Development",
            environmentApiKey: "dev",
            featureStateId: 4,
            enabled: true,
            value: null,
          },
          Production: {
            environmentId: 1,
            environmentName: "Production",
            environmentApiKey: "prod",
            featureStateId: 3,
            enabled: true,
            value: null,
          },
        },
      },
    ];

    const diffs = computePromotionDiff(features, "Development", "Production");
    assert.equal(diffs.length, 1);
    assert.equal(diffs[0].featureName, "hero_banner");
    assert.equal(diffs[0].fromEnabled, true);
    assert.equal(diffs[0].toEnabled, false);
  });
});

describe("createEdgeProxyServer", () => {
  it("caches GET /api/v1/flags/ responses and invalidates on demand", async () => {
    let upstreamCalls = 0;
    const mockUpstream = http.createServer((_req, res) => {
      upstreamCalls++;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify([{ feature: { name: "hero_banner" }, enabled: true }]));
    });

    await new Promise<void>((resolve) => mockUpstream.listen(0, "127.0.0.1", resolve));
    const upstreamPort = (mockUpstream.address() as { port: number }).port;

    const { server } = createEdgeProxyServer({
      targetUrl: `http://127.0.0.1:${upstreamPort}`,
      ttlMs: 10_000,
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const proxyPort = (server.address() as { port: number }).port;

    try {
      const r1 = await fetch(`http://127.0.0.1:${proxyPort}/api/v1/flags/`, {
        headers: { "X-Environment-Key": "env-1" },
      });
      assert.equal(r1.headers.get("x-flaglens-cache"), "MISS");
      assert.equal(upstreamCalls, 1);

      const r2 = await fetch(`http://127.0.0.1:${proxyPort}/api/v1/flags/`, {
        headers: { "X-Environment-Key": "env-1" },
      });
      assert.equal(r2.headers.get("x-flaglens-cache"), "HIT");
      assert.equal(upstreamCalls, 1);

      await fetch(`http://127.0.0.1:${proxyPort}/_flaglens/invalidate`, { method: "POST" });

      const r3 = await fetch(`http://127.0.0.1:${proxyPort}/api/v1/flags/`, {
        headers: { "X-Environment-Key": "env-1" },
      });
      assert.equal(r3.headers.get("x-flaglens-cache"), "MISS");
      assert.equal(upstreamCalls, 2);
    } finally {
      server.close();
      mockUpstream.close();
    }
  });
});

describe("cleanFlagInSource", () => {
  it("unwraps if/else branches and replaces standalone calls via TypeScript AST", () => {
    const code = [
      'if (flagsmith.hasFeature("old_flag")) {',
      '  renderNewUI();',
      '} else {',
      '  renderOldUI();',
      '}',
      'const active = flagsmith.isFeatureEnabled("old_flag");',
    ].join("\n");

    const keptOn = cleanFlagInSource(code, "sample.ts", "old_flag", "on");
    assert.equal(keptOn.changed, true);
    assert.equal(keptOn.replacements, 2);
    assert.match(keptOn.code, /renderNewUI\(\);/);
    assert.doesNotMatch(keptOn.code, /renderOldUI/);
    assert.match(keptOn.code, /const active = true;/);

    const keptOff = cleanFlagInSource(code, "sample.ts", "old_flag", "off");
    assert.equal(keptOff.changed, true);
    assert.match(keptOff.code, /renderOldUI\(\);/);
    assert.doesNotMatch(keptOff.code, /renderNewUI/);
    assert.match(keptOff.code, /const active = false;/);
  });

  it("handles negated if (!hasFeature(...)) cleanly", () => {
    const code = [
      'if (!flagsmith.hasFeature("beta_gate")) {',
      "  showLegacy();",
      "} else {",
      "  showBeta();",
      "}",
    ].join("\n");

    const keptOn = cleanFlagInSource(code, "neg.ts", "beta_gate", "on");
    assert.equal(keptOn.changed, true);
    assert.match(keptOn.code, /showBeta\(\);/);
    assert.doesNotMatch(keptOn.code, /showLegacy/);
  });
});

describe("config & snapshots persistence", () => {
  it("saves and loads .flaglens.json from nested child directories", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "flaglens-test-"));
    const nested = path.join(tmpRoot, "apps", "web");
    await fs.mkdir(nested, { recursive: true });

    const cfg: FlagLensConfig = {
      apiUrl: "http://localhost:8000",
      apiToken: "tok-123",
      authScheme: "Token",
      organisationId: 1,
      organisationName: "Org",
      projectId: 1,
      projectName: "Proj",
      environments: [{ id: 1, name: "Development", apiKey: "dev-key" }],
    };

    try {
      await saveConfig(tmpRoot, cfg);
      const loaded = await loadConfig(nested);
      assert.ok(loaded);
      assert.equal(loaded.config.projectName, "Proj");

      await saveEnvironmentSnapshot(tmpRoot, 1, "Proj", cfg.environments[0], []);
      const snaps = await listSnapshots(tmpRoot);
      assert.equal(snaps.length, 1);
      assert.equal(snaps[0].snapshot.environmentName, "Development");
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
