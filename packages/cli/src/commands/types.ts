import path from "node:path";
import chalk from "chalk";
import {
  FlagsmithAdminClient,
  loadConfig,
  writeTypedFlagModule,
} from "@flaglens/core";

export interface TypesOptions {
  dir?: string;
  out?: string;
}

export async function runTypes(options: TypesOptions): Promise<void> {
  const targetDir = path.resolve(options.dir ?? process.cwd());
  const loaded = await loadConfig(targetDir);
  if (!loaded) {
    console.error(chalk.red("  ✖ No .flaglens.json found. Run `flaglens init` first."));
    process.exitCode = 1;
    return;
  }

  const client = FlagsmithAdminClient.fromConfig(loaded.config);
  const features = await client.getUnifiedFeatures(
    loaded.config.projectId,
    loaded.config.environments
  );

  const outFile = path.resolve(targetDir, options.out ?? "flaglens.generated.ts");
  const written = await writeTypedFlagModule(
    outFile,
    features,
    loaded.config.projectName
  );

  console.log("");
  console.log(
    chalk.green.bold(`  ✔ Generated typed Flagsmith SDK wrapper: `) +
      chalk.cyan(path.relative(targetDir, written))
  );
  console.log(
    chalk.gray(`    Included ${features.length} flag(s) from project "${loaded.config.projectName}".`)
  );
  console.log("");
}
