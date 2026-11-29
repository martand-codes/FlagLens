import { FlagsmithAdminClient, loadConfig } from "@flaglens/core";

const DEMO_FLAGS = [
  {
    name: "hero_banner",
    default_enabled: true,
    initial_value: "Cyberpunk Sale 50% OFF",
    description: "Top announcement banner text",
  },
  {
    name: "pricing_config",
    default_enabled: true,
    initial_value: JSON.stringify({ proPrice: 19, badge: "LAUNCH DEAL", discountPct: 25 }),
    description: "JSON remote config for Pro plan pricing",
  },
  {
    name: "ai_copilot_beta",
    default_enabled: true,
    initial_value: null,
    description: "Unlocks the AI Copilot card in Acme Cloud",
  },
  {
    name: "maintenance_mode",
    default_enabled: false,
    initial_value: null,
    description: "Global maintenance kill-switch",
  },
];

const loaded = await loadConfig(process.cwd());
if (!loaded) {
  console.error("No .flaglens.json found. Run `flaglens init` first.");
  process.exit(1);
}

const client = FlagsmithAdminClient.fromConfig(loaded.config);
const existing = await client.listFeatures(loaded.config.projectId);
const existingNames = new Set(existing.map((f) => f.name));

for (const flag of DEMO_FLAGS) {
  if (existingNames.has(flag.name)) {
    console.log(`  • Skipping "${flag.name}" (already exists)`);
    continue;
  }
  await client.createFeature(loaded.config.projectId, flag);
  console.log(`  ✔ Created "${flag.name}" (enabled=${flag.default_enabled})`);
}

console.log("\nDone! Run `npm start` and open http://localhost:4000");
