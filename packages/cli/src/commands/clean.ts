import path from "node:path";
import chalk from "chalk";
import { cleanFlagInWorkspace, type KeepBranch } from "@flaglens/core";

export interface CleanOptions {
  keep?: string;
  dryRun?: boolean;
  dir?: string;
}

export async function runClean(flagName: string, options: CleanOptions): Promise<void> {
  const keep = (options.keep ?? "on").toLowerCase();
  if (keep !== "on" && keep !== "off") {
    console.error(chalk.red('  ✖ --keep must be either "on" or "off".'));
    process.exitCode = 1;
    return;
  }

  const targetDir = path.resolve(options.dir ?? process.cwd());
  const dryRun = Boolean(options.dryRun);

  console.log("");
  console.log(
    chalk.cyan.bold(`  ⚡ FlagLens AST Flag Cleanup: "${flagName}"`) +
      chalk.gray(` (keep=${keep.toUpperCase()}${dryRun ? " · DRY RUN" : ""})`)
  );
  console.log("");

  const results = await cleanFlagInWorkspace(
    targetDir,
    flagName,
    keep as KeepBranch,
    dryRun
  );

  if (results.length === 0) {
    console.log(chalk.yellow(`  ℹ No AST flag references found for "${flagName}".\n`));
    return;
  }

  let totalEdits = 0;
  for (const r of results) {
    totalEdits += r.replacements;
    const rel = path.relative(targetDir, r.filePath);
    console.log(
      `  ${dryRun ? chalk.yellow("WOULD CLEAN") : chalk.green("✔ CLEANED  ")} ${chalk.bold(rel)} (${r.replacements} replacement${r.replacements === 1 ? "" : "s"})`
    );
  }

  console.log("");
  console.log(
    chalk.green.bold(
      `  ${dryRun ? "Previewed" : "Cleaned"} ${totalEdits} reference(s) across ${results.length} file(s).`
    )
  );
  console.log("");
}
