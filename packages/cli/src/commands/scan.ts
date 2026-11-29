import path from "node:path";
import chalk from "chalk";
import {
  FlagsmithAdminClient,
  loadConfig,
  scanWorkspace,
} from "@flaglens/core";

export interface ScanOptions {
  dir?: string;
  strict?: boolean;
  json?: boolean;
}

export async function runScan(options: ScanOptions): Promise<void> {
  const targetDir = path.resolve(options.dir ?? process.cwd());
  const loaded = await loadConfig(targetDir);

  if (!loaded) {
    if (options.json) {
      console.log(JSON.stringify({ error: "No .flaglens.json found" }));
    } else {
      console.log(
        chalk.red("  ✖ No .flaglens.json found. Run `flaglens init` first.")
      );
    }
    process.exitCode = 1;
    return;
  }

  const client = FlagsmithAdminClient.fromConfig(loaded.config);
  const features = await client.listFeatures(loaded.config.projectId);
  const knownNames = features.map((f) => f.name);

  const report = await scanWorkspace(targetDir, knownNames);

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          project: loaded.config.projectName,
          ...report,
          references: report.references.map((r) => ({
            ...r,
            filePath: path.relative(targetDir, r.filePath),
          })),
          missingInFlagsmith: report.missingInFlagsmith.map((r) => ({
            ...r,
            filePath: path.relative(targetDir, r.filePath),
          })),
        },
        null,
        2
      )
    );
    if (options.strict && report.missingInFlagsmith.length > 0) {
      process.exitCode = 1;
    }
    return;
  }

  console.log("");
  console.log(
    chalk.cyan.bold(`  ⚡ FlagLens Code Scan`) +
      chalk.gray(` (${loaded.config.projectName} · ${report.scannedFiles} files scanned)`)
  );
  console.log("");

  if (report.references.length === 0) {
    console.log(
      chalk.gray(
        "  No Flagsmith flag calls (hasFeature / getValue) found in this folder yet."
      )
    );
  } else {
    console.log(
      chalk.green(`  ✔ Found ${report.references.length} flag reference(s) across ${report.uniqueFlagNames.length} unique flag(s):`)
    );
    for (const ref of report.references) {
      const rel = path.relative(targetDir, ref.filePath);
      const isMissing = !knownNames.includes(ref.flagName);
      const badge = isMissing ? chalk.red("MISSING") : chalk.green("OK     ");
      console.log(
        `    ${badge} ${chalk.bold(ref.flagName.padEnd(22))} ${chalk.gray(`${rel}:${ref.line}:${ref.column}`)}`
      );
    }
  }

  if (report.missingInFlagsmith.length > 0) {
    console.log("");
    console.log(
      chalk.red.bold(
        `  ⚠ ${report.missingInFlagsmith.length} reference(s) point to flags that do NOT exist in Flagsmith!`
      )
    );
    console.log(
      chalk.gray("    Fix the typo or create the flag in VS Code (Ctrl+.) / Flagsmith UI.")
    );
    if (options.strict) {
      process.exitCode = 1;
    }
  }

  if (report.unusedInCode.length > 0) {
    console.log("");
    console.log(
      chalk.yellow(`  ℹ Flags in Flagsmith not referenced in scanned code: ${report.unusedInCode.join(", ")}`)
    );
  }

  console.log("");
}
