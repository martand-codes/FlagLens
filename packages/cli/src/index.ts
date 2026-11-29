#!/usr/bin/env node
import { Command } from "commander";
import chalk from "chalk";
import { FlagsmithAdminClient, loadConfig } from "@flaglens/core";
import { runInit } from "./commands/init.js";
import { runScan } from "./commands/scan.js";
import { runTui } from "./commands/tui.js";
import { runTypes } from "./commands/types.js";
import { runPromote } from "./commands/promote.js";
import { runRollback } from "./commands/rollback.js";
import { runUp } from "./commands/up.js";
import { runWatch } from "./commands/watch.js";
import { runProxy } from "./commands/proxy.js";
import { runBench } from "./commands/bench.js";
import { runClean } from "./commands/clean.js";
import { runDoctor } from "./commands/doctor.js";

const program = new Command();

program
  .name("flaglens")
  .description("CLI & Terminal Control Plane for self-hosted Flagsmith")
  .version("0.1.0");

program
  .command("init")
  .description("Connect this workspace to your self-hosted Flagsmith instance")
  .option("-u, --url <url>", "Flagsmith base URL (default: http://localhost:8000)")
  .option("-t, --token <token>", "Flagsmith Personal API Key")
  .option("-d, --dir <dir>", "Target project directory")
  .action(async (opts) => {
    await runInit(opts);
  });

program
  .command("tui")
  .description("Open interactive terminal dashboard to diff & toggle flags")
  .option("-d, --dir <dir>", "Target project directory")
  .action(async (opts) => {
    await runTui(opts.dir);
  });

program
  .command("scan")
  .description("Scan codebase for Flagsmith flag calls and detect missing/unused flags")
  .option("-d, --dir <dir>", "Target project directory")
  .option("--strict", "Exit with code 1 if any referenced flag is missing in Flagsmith")
  .option("--json", "Output machine-readable JSON report for CI/CD pipelines")
  .action(async (opts) => {
    await runScan(opts);
  });

program
  .command("toggle <flagName>")
  .description("Quickly toggle a flag ON/OFF in an environment from the terminal")
  .option("-e, --env <env>", "Environment name (default: Development)", "Development")
  .option("-d, --dir <dir>", "Target project directory")
  .action(async (flagName: string, opts: { env: string; dir?: string }) => {
    const loaded = await loadConfig(opts.dir ?? process.cwd());
    if (!loaded) {
      console.error(chalk.red("No .flaglens.json found. Run `flaglens init` first."));
      process.exitCode = 1;
      return;
    }
    const envRef = loaded.config.environments.find(
      (e) => e.name.toLowerCase() === opts.env.toLowerCase()
    );
    if (!envRef) {
      console.error(chalk.red(`Environment "${opts.env}" not found in .flaglens.json.`));
      process.exitCode = 1;
      return;
    }

    const client = FlagsmithAdminClient.fromConfig(loaded.config);
    const unified = await client.getUnifiedFeatures(loaded.config.projectId, [envRef]);
    const match = unified.find((f) => f.name === flagName);
    const snap = match?.states[envRef.name];
    if (!match || !snap) {
      console.error(chalk.red(`Flag "${flagName}" not found in ${envRef.name}.`));
      process.exitCode = 1;
      return;
    }

    const nextEnabled = !snap.enabled;
    await client.updateFeatureState(envRef.apiKey, snap.featureStateId, {
      enabled: nextEnabled,
    });
    console.log(
      chalk.green(`✔ ${flagName} [${envRef.name}] → ${nextEnabled ? "ON" : "OFF"}`)
    );
  });

program
  .command("up")
  .description("Bootstrap self-hosted Flagsmith via Docker Compose and connect workspace")
  .option("-u, --url <url>", "Flagsmith base URL (default: http://localhost:8000)")
  .option("-d, --dir <dir>", "Target project directory")
  .action(async (opts) => {
    await runUp(opts);
  });

program
  .command("types")
  .description("Generate typed TypeScript Flagsmith SDK wrapper (flaglens.generated.ts)")
  .option("-d, --dir <dir>", "Target project directory")
  .option("-o, --out <file>", "Output TypeScript file (default: flaglens.generated.ts)")
  .action(async (opts) => {
    await runTypes(opts);
  });

program
  .command("promote")
  .description("Diff & safely promote flags from one environment to another (with snapshot)")
  .option("-f, --from <env>", "Source environment (default: first environment)")
  .option("-t, --to <env>", "Target environment (default: last environment)")
  .option("-d, --dir <dir>", "Target project directory")
  .option("-y, --yes", "Skip interactive confirmation and promote all drifted flags")
  .action(async (opts) => {
    await runPromote(opts);
  });

program
  .command("rollback")
  .description("Restore an environment from a saved pre-promote snapshot")
  .option("-d, --dir <dir>", "Target project directory")
  .action(async (opts) => {
    await runRollback(opts);
  });

program
  .command("watch")
  .description("Stream live flag changes across all environments in real time")
  .option("-d, --dir <dir>", "Target project directory")
  .option("-i, --interval <ms>", "Polling interval in ms (default: 1500)", "1500")
  .action(async (opts) => {
    await runWatch(opts);
  });

program
  .command("proxy")
  .description("Start a sub-millisecond fail-soft edge cache proxy in front of Flagsmith")
  .option("-p, --port <port>", "Proxy listen port (default: 8085)", "8085")
  .option("-t, --ttl <seconds>", "Cache TTL in seconds (default: 30)", "30")
  .option("--target <url>", "Upstream Flagsmith URL")
  .option("-d, --dir <dir>", "Target project directory")
  .action(async (opts) => {
    await runProxy(opts);
  });

program
  .command("bench")
  .description("Benchmark Direct Flagsmith vs FlagLens Edge Cache Proxy latency")
  .option("-n, --requests <count>", "Number of requests per target (default: 50)", "50")
  .option("-p, --proxy-url <url>", "Edge proxy URL (default: http://127.0.0.1:8085)")
  .option("-d, --dir <dir>", "Target project directory")
  .action(async (opts) => {
    await runBench(opts);
  });

program
  .command("clean <flagName>")
  .description("Remove stale flag checks via TypeScript AST, keeping the ON or OFF branch")
  .option("-k, --keep <branch>", "Branch to keep: on | off (default: on)", "on")
  .option("--dry-run", "Preview affected files without modifying them")
  .option("-d, --dir <dir>", "Target project directory")
  .action(async (flagName: string, opts: { keep?: string; dryRun?: boolean; dir?: string }) => {
    await runClean(flagName, opts);
  });

program
  .command("doctor")
  .description("Verify Node, Flagsmith server, API token, SDK keys, and Edge Proxy health")
  .option("-d, --dir <dir>", "Target project directory")
  .action(async (opts) => {
    await runDoctor(opts);
  });

await program.parseAsync(process.argv);
