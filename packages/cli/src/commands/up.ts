import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import chalk from "chalk";
import { FlagsmithAdminClient, findConfigPath } from "@flaglens/core";
import { runInit } from "./init.js";

export interface UpOptions {
  url?: string;
  dir?: string;
}

export async function runUp(options: UpOptions): Promise<void> {
  const targetDir = path.resolve(options.dir ?? process.cwd());
  const apiUrl = options.url ?? "http://localhost:8000";

  console.log("");
  console.log(chalk.cyan.bold("  ⚡ FlagLens Bootstrap (Self-Hosted Flagsmith)"));

  const client = new FlagsmithAdminClient(apiUrl, "probe");
  let alive = await client.ping();

  if (!alive) {
    const composePath = path.join(targetDir, "docker-compose.yml");
    let hasCompose = false;
    try {
      await fs.access(composePath);
      hasCompose = true;
    } catch {
      hasCompose = false;
    }

    if (!hasCompose) {
      console.log(chalk.gray("  Downloading official Flagsmith docker-compose.yml..."));
      const res = await fetch(
        "https://raw.githubusercontent.com/Flagsmith/flagsmith/main/docker-compose.yml"
      );
      if (!res.ok) {
        console.error(chalk.red(`  ✖ Failed to download docker-compose.yml (${res.status})`));
        process.exitCode = 1;
        return;
      }
      await fs.writeFile(composePath, await res.text(), "utf8");
    }

    console.log(chalk.gray("  Running `docker compose up -d`..."));
    const dc = spawnSync("docker", ["compose", "up", "-d"], {
      cwd: targetDir,
      stdio: "inherit",
    });
    if (dc.status !== 0) {
      console.error(chalk.red("  ✖ docker compose up -d failed. Make sure Docker Desktop is running."));
      process.exitCode = 1;
      return;
    }

    console.log(chalk.gray("  Waiting for Flagsmith to become healthy at " + apiUrl + "..."));
    for (let i = 0; i < 45; i++) {
      alive = await client.ping();
      if (alive) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  if (!alive) {
    console.error(chalk.red(`  ✖ Flagsmith did not respond at ${apiUrl} within 90s.`));
    process.exitCode = 1;
    return;
  }

  console.log(chalk.green(`  ✔ Flagsmith is live at ${apiUrl}\n`));

  const existingConfig = await findConfigPath(targetDir);
  if (!existingConfig) {
    await runInit({ url: apiUrl, dir: targetDir });
  } else {
    console.log(chalk.gray(`  Found existing config at ${existingConfig}. Run \`flaglens tui\` to manage flags.\n`));
  }
}
