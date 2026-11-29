import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliEntry = path.resolve(__dirname, "index.js");

describe("flaglens CLI", () => {
  it("prints help with all core subcommands", () => {
    const res = spawnSync(process.execPath, [cliEntry, "--help"], {
      encoding: "utf8",
    });
    assert.equal(res.status, 0);
    for (const cmd of [
      "init",
      "tui",
      "scan",
      "types",
      "promote",
      "rollback",
      "watch",
      "proxy",
      "bench",
      "clean",
      "doctor",
    ]) {
      assert.match(res.stdout, new RegExp(`\\b${cmd}\\b`));
    }
  });

  it("prints version 0.1.0", () => {
    const res = spawnSync(process.execPath, [cliEntry, "--version"], {
      encoding: "utf8",
    });
    assert.equal(res.status, 0);
    assert.match(res.stdout.trim(), /^0\.1\.0$/);
  });

  it("exits non-zero with JSON error when scan --json runs without .flaglens.json", () => {
    const res = spawnSync(
      process.execPath,
      [cliEntry, "scan", "--json", "--dir", path.parse(cliEntry).root],
      { encoding: "utf8" }
    );
    assert.equal(res.status, 1);
    const parsed = JSON.parse(res.stdout);
    assert.match(parsed.error, /No \.flaglens\.json/);
  });
});
