import path from "node:path";
import chalk from "chalk";
import { FlagsmithAdminClient, loadConfig, type UnifiedFeature } from "@flaglens/core";

export interface WatchOptions {
  dir?: string;
  interval?: string;
}

function snapshotMap(features: UnifiedFeature[]): Map<string, { enabled: boolean; value: string | null }> {
  const map = new Map<string, { enabled: boolean; value: string | null }>();
  for (const feat of features) {
    for (const [envName, snap] of Object.entries(feat.states)) {
      map.set(`${envName}::${feat.name}`, {
        enabled: snap.enabled,
        value: snap.value,
      });
    }
  }
  return map;
}

export async function runWatch(options: WatchOptions): Promise<void> {
  const targetDir = path.resolve(options.dir ?? process.cwd());
  const loaded = await loadConfig(targetDir);
  if (!loaded) {
    console.error(chalk.red("  ✖ No .flaglens.json found. Run `flaglens init` first."));
    process.exitCode = 1;
    return;
  }

  const intervalMs = Math.max(500, Number(options.interval ?? 1500));
  const client = FlagsmithAdminClient.fromConfig(loaded.config);

  console.log("");
  console.log(
    chalk.cyan.bold(`  ⚡ FlagLens Live Watch`) +
      chalk.gray(` — ${loaded.config.organisationName} / ${loaded.config.projectName} (polling every ${intervalMs}ms)`)
  );
  console.log(chalk.gray("  Press Ctrl+C to stop.\n"));

  let prev = snapshotMap(
    await client.getUnifiedFeatures(loaded.config.projectId, loaded.config.environments)
  );
  console.log(chalk.green(`  [${new Date().toLocaleTimeString()}] ✔ Baseline synced (${prev.size} env-flag states)`));

  // Keep running until Ctrl+C
  await new Promise<void>((resolve) => {
    const timer = setInterval(async () => {
      try {
        const next = snapshotMap(
          await client.getUnifiedFeatures(loaded.config.projectId, loaded.config.environments)
        );
        const ts = new Date().toLocaleTimeString();

        for (const [key, currVal] of next.entries()) {
          const [envName, flagName] = key.split("::");
          const oldVal = prev.get(key);
          if (!oldVal) {
            console.log(
              chalk.magenta(`  [${ts}] + ${envName} · ${flagName} created (${currVal.enabled ? "ON" : "OFF"})`)
            );
            continue;
          }
          if (oldVal.enabled !== currVal.enabled || oldVal.value !== currVal.value) {
            const oldStr = `${oldVal.enabled ? "ON" : "OFF"}${oldVal.value ? ` (${oldVal.value})` : ""}`;
            const newStr = `${currVal.enabled ? "ON" : "OFF"}${currVal.value ? ` (${currVal.value})` : ""}`;
            console.log(
              `  ${chalk.gray(`[${ts}]`)} ${chalk.cyan(envName.padEnd(11))} ${chalk.bold(flagName)}  ${chalk.red(oldStr)} → ${chalk.green(newStr)}`
            );
          }
        }

        prev = next;
      } catch (err) {
        console.log(
          chalk.yellow(`  [${new Date().toLocaleTimeString()}] ⚠ Poll error: ${err instanceof Error ? err.message : String(err)}`)
        );
      }
    }, intervalMs);

    process.on("SIGINT", () => {
      clearInterval(timer);
      console.log(chalk.gray("\n  Stopped watching.\n"));
      resolve();
    });
  });
}
