import path from "node:path";
import { confirm, select } from "@inquirer/prompts";
import chalk from "chalk";
import {
  FlagsmithAdminClient,
  listSnapshots,
  loadConfig,
  restoreEnvironmentSnapshot,
} from "@flaglens/core";

export interface RollbackOptions {
  dir?: string;
}

export async function runRollback(options: RollbackOptions): Promise<void> {
  const targetDir = path.resolve(options.dir ?? process.cwd());
  const loaded = await loadConfig(targetDir);
  if (!loaded) {
    console.error(chalk.red("  ✖ No .flaglens.json found. Run `flaglens init` first."));
    process.exitCode = 1;
    return;
  }

  const snapshots = await listSnapshots(targetDir);
  if (snapshots.length === 0) {
    console.log(chalk.yellow("\n  ℹ No snapshots found yet. Snapshots are created automatically by `flaglens promote`.\n"));
    return;
  }

  const chosen = await select({
    message: "Select snapshot to restore:",
    choices: snapshots.map((s) => ({
      name: `${s.snapshot.environmentName} · ${s.snapshot.createdAt} (${s.snapshot.states.length} flags)`,
      value: s,
    })),
  });

  const ok = await confirm({
    message: `Restore ${chosen.snapshot.states.length} flag(s) in ${chosen.snapshot.environmentName}?`,
    default: true,
  });
  if (!ok) {
    console.log(chalk.yellow("  Cancelled."));
    return;
  }

  const client = FlagsmithAdminClient.fromConfig(loaded.config);
  const count = await restoreEnvironmentSnapshot(client, chosen.snapshot);
  console.log(
    chalk.green.bold(`\n  ✔ Rolled back ${count} flag(s) in ${chosen.snapshot.environmentName}!\n`)
  );
}
