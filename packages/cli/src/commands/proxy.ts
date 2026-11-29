import path from "node:path";
import chalk from "chalk";
import { createEdgeProxyServer, loadConfig } from "@flaglens/core";

export interface ProxyOptions {
  port?: string;
  ttl?: string;
  target?: string;
  dir?: string;
}

export async function runProxy(options: ProxyOptions): Promise<void> {
  const targetDir = path.resolve(options.dir ?? process.cwd());
  const loaded = await loadConfig(targetDir);
  const targetUrl =
    options.target ?? loaded?.config.apiUrl ?? "http://localhost:8000";
  const port = Number(options.port ?? 8085);
  const ttlSec = Number(options.ttl ?? 30);

  const { server } = createEdgeProxyServer({
    targetUrl,
    port,
    ttlMs: ttlSec * 1000,
    onLog: (msg) => console.log(chalk.gray(`  [${new Date().toLocaleTimeString()}] ${msg}`)),
  });

  await new Promise<void>((resolve) => {
    server.listen(port, () => {
      console.log("");
      console.log(
        chalk.cyan.bold("  ⚡ FlagLens Edge Cache Proxy") +
          chalk.gray(` (TTL: ${ttlSec}s · Fail-soft enabled)`)
      );
      console.log(`  Listening: ${chalk.green(`http://localhost:${port}`)}`);
      console.log(`  Upstream:  ${chalk.white(targetUrl)}`);
      console.log(`  Stats:     ${chalk.gray(`http://localhost:${port}/_flaglens/stats`)}`);
      console.log(
        chalk.gray(
          `\n  Point your Flagsmith SDK \`apiUrl\` to http://localhost:${port}/api/v1/ for <1ms reads.\n`
        )
      );
    });

    process.on("SIGINT", () => {
      server.close();
      console.log(chalk.gray("\n  Edge proxy stopped.\n"));
      resolve();
    });
  });
}
