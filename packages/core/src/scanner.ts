import fs from "node:fs/promises";
import path from "node:path";
import type { FlagReference, ScanReport } from "./types.js";

const DEFAULT_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py"]);
const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  "coverage",
  "__pycache__",
  ".venv",
]);

/**
 * Matches common Flagsmith / feature flag SDK calls:
 * - flagsmith.hasFeature("flag_name")
 * - flagsmith.getValue("flag_name")
 * - useFlags(["flag_name"]) or flags.isEnabled("flag_name")
 * - isFeatureEnabled("flag_name") / getFeatureValue("flag_name")
 */
const FLAG_CALL_PATTERNS: Array<{
  regex: RegExp;
  callType: FlagReference["callType"];
}> = [
  {
    regex: /\b(?:hasFeature|isFeatureEnabled|isEnabled|has_feature)\(\s*["'`]([a-zA-Z0-9_.-]+)["'`]/g,
    callType: "hasFeature",
  },
  {
    regex: /\b(?:getValue|getFeatureValue|get_feature_value)\(\s*["'`]([a-zA-Z0-9_.-]+)["'`]/g,
    callType: "getValue",
  },
];

export function scanTextForFlags(text: string, filePath: string): FlagReference[] {
  const refs: FlagReference[] = [];
  const lines = text.split(/\r?\n/);

  lines.forEach((lineText, idx) => {
    for (const { regex, callType } of FLAG_CALL_PATTERNS) {
      regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(lineText)) !== null) {
        const flagName = match[1];
        const fullMatch = match[0];
        const nameOffset = fullMatch.lastIndexOf(flagName);
        const startCol = match.index + nameOffset;
        refs.push({
          flagName,
          filePath,
          line: idx + 1,
          column: startCol + 1,
          endColumn: startCol + flagName.length + 1,
          matchText: fullMatch,
          callType,
        });
      }
    }
  });

  return refs;
}

async function collectFiles(rootDir: string): Promise<string[]> {
  const collected: string[] = [];

  async function walk(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && DEFAULT_EXTENSIONS.has(path.extname(entry.name))) {
        collected.push(fullPath);
      }
    }
  }

  await walk(rootDir);
  return collected;
}

export async function scanWorkspace(
  rootDir: string,
  knownFlagNames: string[]
): Promise<ScanReport> {
  const files = await collectFiles(rootDir);
  const references: FlagReference[] = [];

  await Promise.all(
    files.map(async (filePath) => {
      const content = await fs.readFile(filePath, "utf8");
      const found = scanTextForFlags(content, filePath);
      references.push(...found);
    })
  );

  const knownSet = new Set(knownFlagNames);
  const usedSet = new Set(references.map((r) => r.flagName));

  const missingInFlagsmith = references.filter((r) => !knownSet.has(r.flagName));
  const unusedInCode = knownFlagNames.filter((name) => !usedSet.has(name));

  return {
    scannedFiles: files.length,
    references,
    uniqueFlagNames: [...usedSet],
    missingInFlagsmith,
    unusedInCode,
  };
}
