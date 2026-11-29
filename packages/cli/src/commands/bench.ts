import path from "node:path";
import chalk from "chalk";
import { loadConfig } from "@flaglens/core";

export interface BenchOptions {
  requests?: string;
  proxyUrl?: string;
  dir?: string;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function measureEndpoint(url: string, envKey: string, count: number) {
  const times: number[] = [];
  // 1 warmup request
  await fetch(url, { headers: { "X-Environment-Key": envKey } });

  for (let i = 0; i < count; i++) {
    const start = performance.now();
    const res = await fetch(url, { headers: { "X-Environment-Key": envKey } });
    await res.text();
    times.push(performance.now() - start);
  }

  const sorted = [...times].sort((a, b) => a - b);
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  return {
    avg,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
  };
}

export async function runBench(options: BenchOptions): Promise<void> {
  const targetDir = path.resolve(options.dir ?? process.cwd());
  const loaded = await loadConfig(targetDir);
  if (!loaded || loaded.config.environments.length === 0) {
    console.error(chalk.red("  ✖ No .flaglens.json found. Run `flaglens init` first."));
    process.exitCode = 1;
    return;
  }

  const count = Math.max(5, Number(options.requests ?? 50));
  const directBase = loaded.config.apiUrl.replace("://localhost", "://127.0.0.1");
  const proxyBase = (options.proxyUrl ?? "http://127.0.0.1:8085").replace("://localhost", "://127.0.0.1");
  const envKey = loaded.config.environments[0].apiKey;

  console.log("");
  console.log(
    chalk.cyan.bold(`  ⚡ FlagLens Latency Benchmark`) +
      chalk.gray(` (${count} requests · ${loaded.config.environments[0].name})`)
  );
  console.log("");

  const direct = await measureEndpoint(`${directBase}/api/v1/flags/`, envKey, count);
  console.log(
    `  Direct Flagsmith (${directBase}):  avg ${chalk.yellow(`${direct.avg.toFixed(2)}ms`)}  | p50 ${direct.p50.toFixed(2)}ms | p95 ${direct.p95.toFixed(2)}ms`
  );

  try {
    const proxied = await measureEndpoint(`${proxyBase}/api/v1/flags/`, envKey, count);
    const speedup = direct.avg / Math.max(0.01, proxied.avg);
    console.log(
      `  FlagLens Edge Proxy (${proxyBase}): avg ${chalk.green.bold(`${proxied.avg.toFixed(2)}ms`)}  | p50 ${proxied.p50.toFixed(2)}ms | p95 ${proxied.p95.toFixed(2)}ms`
    );
    console.log("");
    console.log(
      chalk.green.bold(`  🚀 Edge Proxy is ${speedup.toFixed(1)}x faster`) +
        chalk.gray(` (${direct.avg.toFixed(2)}ms → ${proxied.avg.toFixed(2)}ms)`)
    );
  } catch {
    console.log(
      chalk.yellow(`\n  ℹ Edge Proxy not running at ${proxyBase}. Start it in another terminal with \`flaglens proxy\` to compare!`)
    );
  }
  console.log("");
}
