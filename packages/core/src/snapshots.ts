import fs from "node:fs/promises";
import path from "node:path";
import type { FlagsmithAdminClient } from "./client.js";
import type { EnvironmentRef, UnifiedFeature } from "./types.js";

export interface PromotionDiffItem {
  featureName: string;
  fromEnabled: boolean;
  fromValue: string | null;
  toEnabled: boolean;
  toValue: string | null;
  toFeatureStateId: number;
}

export interface EnvironmentSnapshotFile {
  createdAt: string;
  projectId: number;
  projectName: string;
  environmentName: string;
  environmentApiKey: string;
  states: Array<{
    featureName: string;
    featureStateId: number;
    enabled: boolean;
    value: string | null;
  }>;
}

export function computePromotionDiff(
  features: UnifiedFeature[],
  fromEnvName: string,
  toEnvName: string
): PromotionDiffItem[] {
  const diffs: PromotionDiffItem[] = [];
  for (const feat of features) {
    const fromSnap = feat.states[fromEnvName];
    const toSnap = feat.states[toEnvName];
    if (!fromSnap || !toSnap) continue;
    if (fromSnap.enabled !== toSnap.enabled || fromSnap.value !== toSnap.value) {
      diffs.push({
        featureName: feat.name,
        fromEnabled: fromSnap.enabled,
        fromValue: fromSnap.value,
        toEnabled: toSnap.enabled,
        toValue: toSnap.value,
        toFeatureStateId: toSnap.featureStateId,
      });
    }
  }
  return diffs;
}

export async function saveEnvironmentSnapshot(
  baseDir: string,
  projectId: number,
  projectName: string,
  env: EnvironmentRef,
  features: UnifiedFeature[]
): Promise<string> {
  const snapDir = path.join(path.resolve(baseDir), ".flaglens", "snapshots");
  await fs.mkdir(snapDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `${env.name.toLowerCase()}-${timestamp}.json`;
  const fullPath = path.join(snapDir, filename);

  const payload: EnvironmentSnapshotFile = {
    createdAt: new Date().toISOString(),
    projectId,
    projectName,
    environmentName: env.name,
    environmentApiKey: env.apiKey,
    states: features
      .map((f) => {
        const s = f.states[env.name];
        if (!s) return null;
        return {
          featureName: f.name,
          featureStateId: s.featureStateId,
          enabled: s.enabled,
          value: s.value,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
  };

  await fs.writeFile(fullPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return fullPath;
}

export async function listSnapshots(
  baseDir: string
): Promise<Array<{ filename: string; fullPath: string; snapshot: EnvironmentSnapshotFile }>> {
  const snapDir = path.join(path.resolve(baseDir), ".flaglens", "snapshots");
  try {
    const entries = await fs.readdir(snapDir);
    const jsonFiles = entries.filter((e) => e.endsWith(".json")).sort().reverse();
    const out: Array<{ filename: string; fullPath: string; snapshot: EnvironmentSnapshotFile }> = [];
    for (const filename of jsonFiles) {
      const fullPath = path.join(snapDir, filename);
      const raw = await fs.readFile(fullPath, "utf8");
      out.push({
        filename,
        fullPath,
        snapshot: JSON.parse(raw) as EnvironmentSnapshotFile,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function restoreEnvironmentSnapshot(
  client: FlagsmithAdminClient,
  snapshot: EnvironmentSnapshotFile
): Promise<number> {
  let restored = 0;
  for (const state of snapshot.states) {
    await client.updateFeatureState(
      snapshot.environmentApiKey,
      state.featureStateId,
      {
        enabled: state.enabled,
        feature_state_value: state.value,
      }
    );
    restored++;
  }
  return restored;
}
