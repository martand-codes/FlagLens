export interface FlagLensConfig {
  /** Base URL of self-hosted or cloud Flagsmith instance (e.g. http://localhost:8000) */
  apiUrl: string;
  /** Personal Account Token (Token ...) or Master API Key (Api-Key ...) */
  apiToken: string;
  /** Auth header prefix: "Token" for personal API keys, "Api-Key" for org master keys */
  authScheme?: "Token" | "Api-Key";
  organisationId: number;
  organisationName: string;
  projectId: number;
  projectName: string;
  /** Ordered list of environments for diffing/display (e.g. Development, Production) */
  environments: EnvironmentRef[];
}

export interface EnvironmentRef {
  id: number;
  name: string;
  apiKey: string;
}

export interface FlagsmithOrganisation {
  id: number;
  name: string;
}

export interface FlagsmithProject {
  id: number;
  name: string;
  organisation: number;
}

export interface FlagsmithEnvironment {
  id: number;
  name: string;
  api_key: string;
  project: number;
}

export interface FlagsmithFeature {
  id: number;
  name: string;
  type?: string;
  description?: string | null;
  default_enabled?: boolean;
  initial_value?: string | null;
}

export interface FlagsmithFeatureState {
  id: number;
  feature: number;
  environment: number;
  enabled: boolean;
  feature_state_value: string | number | boolean | null;
  updated_at?: string;
}

export interface EnvironmentFlagSnapshot {
  environmentId: number;
  environmentName: string;
  environmentApiKey: string;
  featureStateId: number;
  enabled: boolean;
  value: string | null;
  updatedAt?: string;
}

export interface UnifiedFeature {
  featureId: number;
  name: string;
  description: string | null;
  /** Keyed by environment name (e.g. "Development", "Production") */
  states: Record<string, EnvironmentFlagSnapshot>;
  /** True when enabled state or value differs across configured environments */
  hasDrift: boolean;
}

export interface FlagReference {
  flagName: string;
  filePath: string;
  line: number;
  column: number;
  endColumn: number;
  matchText: string;
  callType: "hasFeature" | "getValue" | "generic";
}

export interface ScanReport {
  scannedFiles: number;
  references: FlagReference[];
  uniqueFlagNames: string[];
  /** Flags referenced in code that do not exist in Flagsmith */
  missingInFlagsmith: FlagReference[];
  /** Flags defined in Flagsmith that were never found in code */
  unusedInCode: string[];
}
