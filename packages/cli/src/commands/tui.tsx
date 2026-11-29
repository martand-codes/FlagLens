import React, { useCallback, useEffect, useState } from "react";
import { render, Box, Text, useApp, useInput } from "ink";
import {
  FlagsmithAdminClient,
  loadConfig,
  type FlagLensConfig,
  type UnifiedFeature,
} from "@flaglens/core";

interface TuiProps {
  config: FlagLensConfig;
}

function FlagTuiApp({ config }: TuiProps) {
  const { exit } = useApp();
  const [features, setFeatures] = useState<UnifiedFeature[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string>("Connected");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState(0);
  const [selectedEnvIdx, setSelectedEnvIdx] = useState(0);
  const [driftOnly, setDriftOnly] = useState(false);
  const [editingValue, setEditingValue] = useState<string | null>(null);

  const client = React.useMemo(
    () => FlagsmithAdminClient.fromConfig(config),
    [config]
  );

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const data = await client.getUnifiedFeatures(
        config.projectId,
        config.environments
      );
      setFeatures(data);
      setStatusMsg(`Synced ${data.length} flag(s)`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [client, config.projectId, config.environments]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const visibleFeatures = driftOnly
    ? features.filter((f) => f.hasDrift)
    : features;

  const toggleCurrent = useCallback(async () => {
    const feat = visibleFeatures[selectedRow];
    const env = config.environments[selectedEnvIdx];
    if (!feat || !env) return;
    const snap = feat.states[env.name];
    if (!snap) return;

    const nextEnabled = !snap.enabled;
    setStatusMsg(`Toggling ${feat.name} in ${env.name}...`);

    try {
      await client.updateFeatureState(env.apiKey, snap.featureStateId, {
        enabled: nextEnabled,
      });
      setStatusMsg(
        `✔ ${feat.name} [${env.name}] → ${nextEnabled ? "ON" : "OFF"}`
      );
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, [visibleFeatures, selectedRow, config.environments, selectedEnvIdx, client, refresh]);

  const saveEditedValue = useCallback(async (newValue: string) => {
    const feat = visibleFeatures[selectedRow];
    const env = config.environments[selectedEnvIdx];
    if (!feat || !env) return;
    const snap = feat.states[env.name];
    if (!snap) return;

    setEditingValue(null);
    setStatusMsg(`Updating ${feat.name} [${env.name}] value...`);
    try {
      await client.updateFeatureState(env.apiKey, snap.featureStateId, {
        feature_state_value: newValue === "" ? null : newValue,
      });
      setStatusMsg(`✔ ${feat.name} [${env.name}] value → "${newValue}"`);
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, [visibleFeatures, selectedRow, config.environments, selectedEnvIdx, client, refresh]);

  useInput((input, key) => {
    if (editingValue !== null) {
      if (key.escape) {
        setEditingValue(null);
        setStatusMsg("Edit cancelled");
      } else if (key.return) {
        void saveEditedValue(editingValue);
      } else if (key.backspace || key.delete) {
        setEditingValue((v) => (v ? v.slice(0, -1) : ""));
      } else if (input && !key.ctrl && !key.meta) {
        setEditingValue((v) => `${v ?? ""}${input}`);
      }
      return;
    }

    if (input === "q" || key.escape) {
      exit();
      return;
    }
    if (key.upArrow) {
      setSelectedRow((r) => Math.max(0, r - 1));
    } else if (key.downArrow) {
      setSelectedRow((r) => Math.min(Math.max(0, visibleFeatures.length - 1), r + 1));
    } else if (key.leftArrow) {
      setSelectedEnvIdx((i) => Math.max(0, i - 1));
    } else if (key.rightArrow || key.tab) {
      setSelectedEnvIdx((i) => (i + 1) % config.environments.length);
    } else if (input === " " || key.return) {
      void toggleCurrent();
    } else if (input === "e") {
      const feat = visibleFeatures[selectedRow];
      const env = config.environments[selectedEnvIdx];
      const snap = feat && env ? feat.states[env.name] : undefined;
      if (snap) {
        setEditingValue(snap.value ?? "");
      }
    } else if (input === "r") {
      void refresh();
    } else if (input === "d") {
      setDriftOnly((prev) => !prev);
      setSelectedRow(0);
    }
  });

  const driftCount = features.filter((f) => f.hasDrift).length;

  return (
    <Box flexDirection="column" paddingX={1} paddingY={1}>
      <Box justifyContent="space-between" marginBottom={1}>
        <Text bold color="cyan">
          ⚡ FlagLens TUI — {config.organisationName} / {config.projectName}
        </Text>
        <Text color={driftCount > 0 ? "yellow" : "green"}>
          {driftCount > 0 ? `⚠ ${driftCount} Drift` : "✔ In Sync"}
        </Text>
      </Box>

      <Box borderStyle="round" borderColor="gray" flexDirection="column" paddingX={1}>
        <Box marginBottom={1}>
          <Box width={28}>
            <Text bold color="white">
              FLAG NAME
            </Text>
          </Box>
          {config.environments.map((env, idx) => (
            <Box key={env.id} width={22}>
              <Text
                bold
                color={idx === selectedEnvIdx ? "cyan" : "white"}
                underline={idx === selectedEnvIdx}
              >
                {env.name.toUpperCase()}
              </Text>
            </Box>
          ))}
          <Box width={10}>
            <Text bold color="white">
              STATUS
            </Text>
          </Box>
        </Box>

        {loading && features.length === 0 ? (
          <Text color="gray">Loading flags from {config.apiUrl}...</Text>
        ) : visibleFeatures.length === 0 ? (
          <Text color="gray">
            {driftOnly ? "No drifted flags found." : "No flags found in this project."}
          </Text>
        ) : (
          visibleFeatures.map((feat, rowIdx) => {
            const isRowSelected = rowIdx === selectedRow;
            return (
              <Box key={feat.featureId}>
                <Box width={28}>
                  <Text bold={isRowSelected} color={isRowSelected ? "cyan" : "white"}>
                    {isRowSelected ? "▸ " : "  "}
                    {feat.name}
                  </Text>
                </Box>
                {config.environments.map((env, envIdx) => {
                  const snap = feat.states[env.name];
                  const isCellFocused = isRowSelected && envIdx === selectedEnvIdx;
                  if (!snap) {
                    return (
                      <Box key={env.id} width={22}>
                        <Text color="gray">—</Text>
                      </Box>
                    );
                  }
                  const valSuffix = snap.value ? ` (${snap.value.slice(0, 10)})` : "";
                  return (
                    <Box key={env.id} width={22}>
                      <Text
                        inverse={isCellFocused}
                        color={snap.enabled ? "green" : "red"}
                        bold={isCellFocused}
                      >
                        {snap.enabled ? "● ON " : "○ OFF"}
                        {valSuffix}
                      </Text>
                    </Box>
                  );
                })}
                <Box width={10}>
                  <Text color={feat.hasDrift ? "yellow" : "gray"}>
                    {feat.hasDrift ? "DRIFT" : "SYNC"}
                  </Text>
                </Box>
              </Box>
            );
          })
        )}
      </Box>

      <Box marginTop={1} justifyContent="space-between">
        {editingValue !== null ? (
          <Text color="yellow">
            Edit value (Enter to save, Esc to cancel): <Text bold color="white">{editingValue}▌</Text>
          </Text>
        ) : (
          <Text color={errorMsg ? "red" : "green"}>
            {errorMsg ? `✖ ${errorMsg}` : statusMsg}
          </Text>
        )}
        <Text color="gray">
          ↑/↓ Flag · ←/→ Env · Space Toggle · E Edit · D Drift{driftOnly ? " (ON)" : ""} · R Refresh · Q Quit
        </Text>
      </Box>
    </Box>
  );
}

export async function runTui(dir?: string): Promise<void> {
  const loaded = await loadConfig(dir ?? process.cwd());
  if (!loaded) {
    console.error("No .flaglens.json found. Run `flaglens init` first.");
    process.exitCode = 1;
    return;
  }

  const { waitUntilExit } = render(<FlagTuiApp config={loaded.config} />);
  await waitUntilExit();
}
