import path from "node:path";
import { checkbox, confirm } from "@inquirer/prompts";
import chalk from "chalk";
import {
  FlagsmithAdminClient,
  computePromotionDiff,
  loadConfig,
  saveEnvironmentSnapshot,
} from "@flaglens/core";

export interface PromoteOptions {
  from?: string;
  to?: string;
  dir?: string;
  yes?: boolean;
}

export async function runPromote(options: PromoteOptions): Promise<void> {
  const targetDir = path.resolve(options.dir ?? process.cwd());
  const loaded = await loadConfig(targetDir);
  if (!loaded) {
    console.error(chalk.red("  ✖ No .flaglens.json found. Run `flaglens init` first."));
    process.exitCode = 1;
    return;
  }

  const envs = loaded.config.environments;
  if (envs.length < 2) {
    console.error(chalk.red("  ✖ Need at least 2 environments in .flaglens.json to promote."));
    process.exitCode = 1;
    return;
  }

  const fromName = options.from ?? envs[0].name;
  const toName = options.to ?? envs[envs.length - 1].name;
  const toEnv = envs.find((e) => e.name.toLowerCase() === toName.toLowerCase());
  const fromEnv = envs.find((e) => e.name.toLowerCase() === fromName.toLowerCase());

  if (!fromEnv || !toEnv) {
    console.error(chalk.red(`  ✖ Could not resolve environments "${fromName}" → "${toName}".`));
    process.exitCode = 1;
    return;
  }

  const client = FlagsmithAdminClient.fromConfig(loaded.config);
  const features = await client.getUnifiedFeatures(loaded.config.projectId, envs);
  const diffs = computePromotionDiff(features, fromEnv.name, toEnv.name);

  console.log("");
  console.log(
    chalk.cyan.bold(`  ⚡ FlagLens Promote: ${fromEnv.name} → ${toEnv.name}`)
  );
  console.log("");

  if (diffs.length === 0) {
    console.log(chalk.green(`  ✔ ${fromEnv.name} and ${toEnv.name} are already in sync!`));
    console.log("");
    return;
  }

  for (const d of diffs) {
    const toStr = `${d.toEnabled ? "ON" : "OFF"}${d.toValue !== null ? ` (${d.toValue})` : ""}`;
    const fromStr = `${d.fromEnabled ? "ON" : "OFF"}${d.fromValue !== null ? ` (${d.fromValue})` : ""}`;
    console.log(`  ${chalk.bold(d.featureName)}`);
    console.log(chalk.red(`    - ${toEnv.name}: ${toStr}`));
    console.log(chalk.green(`    + ${fromEnv.name}: ${fromStr}`));
  }
  console.log("");

  let selected = diffs;
  if (!options.yes) {
    selected = await checkbox({
      message: `Select flags to promote to ${toEnv.name}:`,
      choices: diffs.map((d) => ({
        name: `${d.featureName} (${d.toEnabled ? "ON" : "OFF"} → ${d.fromEnabled ? "ON" : "OFF"})`,
        value: d,
        checked: true,
      })),
    });

    if (selected.length === 0) {
      console.log(chalk.yellow("  Cancelled — no flags selected."));
      return;
    }

    const ok = await confirm({
      message: `Save a rollback snapshot of ${toEnv.name} and promote ${selected.length} flag(s)?`,
      default: true,
    });
    if (!ok) {
      console.log(chalk.yellow("  Cancelled."));
      return;
    }
  }

  const snapPath = await saveEnvironmentSnapshot(
    targetDir,
    loaded.config.projectId,
    loaded.config.projectName,
    toEnv,
    features
  );
  console.log(chalk.gray(`  💾 Saved rollback snapshot: ${path.relative(targetDir, snapPath)}`));

  for (const item of selected) {
    await client.updateFeatureState(toEnv.apiKey, item.toFeatureStateId, {
      enabled: item.fromEnabled,
      feature_state_value: item.fromValue,
    });
    console.log(chalk.green(`  ✔ Promoted ${item.featureName} → ${toEnv.name}`));
  }

  console.log("");
  console.log(chalk.gray("  Need to undo? Run `flaglens rollback` anytime.\n"));
}
