import path from "node:path";
import chalk from "chalk";
import { FlagsmithAdminClient, loadConfig } from "@flaglens/core";

export interface DoctorOptions {
  dir?: string;
}

function row(ok: boolean | "warn", label: string, detail: string): void {
  const icon =
    ok === true
      ? chalk.green("✔ PASS")
      : ok === "warn"
      ? chalk.yellow("⚠ INFO")
      : chalk.red("✖ FAIL");
  console.log(`  ${icon}  ${chalk.bold(label.padEnd(24))} ${chalk.gray(detail)}`);
}

export async function runDoctor(options: DoctorOptions): Promise<void> {
  const targetDir = path.resolve(options.dir ?? process.cwd());
  let failures = 0;

  console.log("");
  console.log(chalk.cyan.bold("  ⚡ FlagLens System Diagnostics (doctor)"));
  console.log("");

  // 1. Node.js version
  const major = Number(process.versions.node.split(".")[0]);
  if (major >= 20) {
    row(true, "Node.js Runtime", `v${process.versions.node}`);
  } else {
    failures++;
    row(false, "Node.js Runtime", `v${process.versions.node} (requires >=20)`);
  }

  // 2. .flaglens.json config
  const loaded = await loadConfig(targetDir);
  if (!loaded) {
    failures++;
    row(false, "Workspace Config", "No .flaglens.json found (run `flaglens init`)");
    console.log("");
    process.exitCode = 1;
    return;
  }
  row(true, "Workspace Config", loaded.path);

  // 3. Flagsmith reachability
  const client = FlagsmithAdminClient.fromConfig(loaded.config);
  const alive = await client.ping();
  if (alive) {
    row(true, "Flagsmith Server", loaded.config.apiUrl);
  } else {
    failures++;
    row(false, "Flagsmith Server", `Unreachable at ${loaded.config.apiUrl}`);
  }

  // 4. Personal API Token auth
  if (alive) {
    try {
      const orgs = await client.listOrganisations();
      row(
        true,
        "Management API Token",
        `Authenticated (${orgs.length} org, project: ${loaded.config.projectName})`
      );
    } catch (err) {
      failures++;
      row(
        false,
        "Management API Token",
        err instanceof Error ? err.message : String(err)
      );
    }

    // 5. Environment SDK keys
    for (const env of loaded.config.environments) {
      try {
        const states = await client.listFeatureStates(env.apiKey);
        row(true, `Env SDK (${env.name})`, `${states.length} feature state(s) readable`);
      } catch (err) {
        failures++;
        row(
          false,
          `Env SDK (${env.name})`,
          err instanceof Error ? err.message : String(err)
        );
      }
    }
  }

  // 6. Optional Edge Cache Proxy
  try {
    const res = await fetch("http://127.0.0.1:8085/_flaglens/stats", {
      signal: AbortSignal.timeout(400),
    });
    if (res.ok) {
      const stats = (await res.json()) as { hits: number; misses: number; cachedKeys: number };
      row(
        true,
        "Edge Cache Proxy",
        `Running on :8085 (${stats.hits} hits, ${stats.misses} misses, ${stats.cachedKeys} keys)`
      );
    } else {
      row("warn", "Edge Cache Proxy", "Not running (optional — start with `flaglens proxy`)");
    }
  } catch {
    row("warn", "Edge Cache Proxy", "Not running (optional — start with `flaglens proxy`)");
  }

  console.log("");
  if (failures > 0) {
    console.log(chalk.red.bold(`  ✖ ${failures} check(s) failed.\n`));
    process.exitCode = 1;
  } else {
    console.log(chalk.green.bold("  ✔ All required diagnostics passed!\n"));
  }
}
