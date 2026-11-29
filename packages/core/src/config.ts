import fs from "node:fs/promises";
import path from "node:path";
import type { FlagLensConfig } from "./types.js";

export const CONFIG_FILENAME = ".flaglens.json";

export async function findConfigPath(startDir: string): Promise<string | null> {
  let current = path.resolve(startDir);
  while (true) {
    const candidate = path.join(current, CONFIG_FILENAME);
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        return null;
      }
      current = parent;
    }
  }
}

export async function loadConfig(startDir: string): Promise<{ config: FlagLensConfig; path: string } | null> {
  const configPath = await findConfigPath(startDir);
  if (!configPath) {
    return null;
  }
  const raw = await fs.readFile(configPath, "utf8");
  const parsed = JSON.parse(raw) as FlagLensConfig;
  return { config: parsed, path: configPath };
}

export async function saveConfig(targetDir: string, config: FlagLensConfig): Promise<string> {
  const configPath = path.join(path.resolve(targetDir), CONFIG_FILENAME);
  await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return configPath;
}
