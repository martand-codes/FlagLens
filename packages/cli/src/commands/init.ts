import { input, select, password } from "@inquirer/prompts";
import chalk from "chalk";
import {
  FlagsmithAdminClient,
  saveConfig,
  type FlagLensConfig,
} from "@flaglens/core";

export interface InitOptions {
  url?: string;
  token?: string;
  dir?: string;
}

export async function runInit(options: InitOptions): Promise<void> {
  const targetDir = options.dir ?? process.cwd();

  console.log("");
  console.log(chalk.cyan.bold("  ⚡ FlagLens Setup Wizard"));
  console.log(chalk.gray("  Connect your codebase to self-hosted Flagsmith in 30 seconds.\n"));

  const apiUrl =
    options.url ??
    (await input({
      message: "Flagsmith URL:",
      default: "http://localhost:8000",
    }));

  // 1. Verify Flagsmith is reachable
  const probeClient = new FlagsmithAdminClient(apiUrl, "probe");
  const alive = await probeClient.ping();
  if (!alive) {
    console.log(chalk.red(`\n  ✖ Could not reach Flagsmith at ${apiUrl}`));
    console.log(
      chalk.yellow(
        "  Tip: Start self-hosted Flagsmith with:\n    curl -o docker-compose.yml https://raw.githubusercontent.com/Flagsmith/flagsmith/main/docker-compose.yml\n    docker compose up -d\n"
      )
    );
    process.exitCode = 1;
    return;
  }
  console.log(chalk.green(`  ✔ Connected to Flagsmith at ${apiUrl}\n`));

  // 2. Ask for Personal API Key (explain clearly!)
  console.log(
    chalk.gray(
      "  Where to find your Personal API Key:\n  Flagsmith UI → Top-right 'Account' → 'API Keys' → Copy token\n"
    )
  );

  const apiToken =
    options.token ??
    (await password({
      message: "Paste your Personal API Key:",
      mask: "*",
      validate: (val) => (val.trim().length > 5 ? true : "Please paste a valid API token"),
    }));

  const client = new FlagsmithAdminClient(apiUrl, apiToken.trim(), "Token");

  // 3. Auto-discover Organisations
  const orgs = await client.listOrganisations();
  if (orgs.length === 0) {
    console.log(chalk.red("  ✖ No organisations found for this API key."));
    process.exitCode = 1;
    return;
  }

  const org =
    orgs.length === 1
      ? orgs[0]
      : await select({
          message: "Select Organisation:",
          choices: orgs.map((o) => ({ name: o.name, value: o })),
        });

  // 4. Auto-discover Projects
  const projects = await client.listProjects(org.id);
  if (projects.length === 0) {
    console.log(
      chalk.red(
        `  ✖ No projects found in "${org.name}". Create one in Flagsmith UI first.`
      )
    );
    process.exitCode = 1;
    return;
  }

  const project =
    projects.length === 1
      ? projects[0]
      : await select({
          message: "Select Project:",
          choices: projects.map((p) => ({ name: p.name, value: p })),
        });

  // 5. Auto-discover Environments
  const envs = await client.listEnvironments(project.id);
  if (envs.length === 0) {
    console.log(chalk.red(`  ✖ No environments found in project "${project.name}".`));
    process.exitCode = 1;
    return;
  }

  const config: FlagLensConfig = {
    apiUrl: apiUrl.replace(/\/+$/, ""),
    apiToken: apiToken.trim(),
    authScheme: "Token",
    organisationId: org.id,
    organisationName: org.name,
    projectId: project.id,
    projectName: project.name,
    environments: envs.map((e) => ({
      id: e.id,
      name: e.name,
      apiKey: e.api_key,
    })),
  };

  const savedPath = await saveConfig(targetDir, config);

  console.log("");
  console.log(chalk.green.bold(`  ✔ Saved ${savedPath}`));
  console.log("");
  console.log(chalk.white.bold("  Discovered Environments (SDK Keys for your app):"));
  for (const env of config.environments) {
    console.log(`    ${chalk.cyan(env.name.padEnd(14))} ${chalk.gray(env.apiKey)}`);
  }
  console.log("");
  console.log(chalk.white.bold("  Next steps:"));
  console.log(`    ${chalk.cyan("flaglens tui")}    Open interactive Dev/Prod toggle dashboard`);
  console.log(`    ${chalk.cyan("flaglens scan")}   Check your codebase for missing/typo flags`);
  console.log("");
}
