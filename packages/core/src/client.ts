import type {
  EnvironmentFlagSnapshot,
  EnvironmentRef,
  FlagLensConfig,
  FlagsmithEnvironment,
  FlagsmithFeature,
  FlagsmithFeatureState,
  FlagsmithOrganisation,
  FlagsmithProject,
  UnifiedFeature,
} from "./types.js";

interface PaginatedResponse<T> {
  count?: number;
  next?: string | null;
  results: T[];
}

export class FlagsmithApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: string
  ) {
    super(message);
    this.name = "FlagsmithApiError";
  }
}

export class FlagsmithAdminClient {
  private resolvedBaseUrl: string;
  private readonly authHeader: string;
  private readonly inflightUnified = new Map<string, Promise<UnifiedFeature[]>>();

  constructor(
    apiUrl: string,
    apiToken: string,
    authScheme: "Token" | "Api-Key" = "Token"
  ) {
    this.resolvedBaseUrl = apiUrl.replace(/\/+$/, "");
    this.authHeader = `${authScheme} ${apiToken}`;
  }

  static fromConfig(config: FlagLensConfig): FlagsmithAdminClient {
    return new FlagsmithAdminClient(
      config.apiUrl,
      config.apiToken,
      config.authScheme ?? "Token"
    );
  }

  private async request<T>(endpoint: string, init?: RequestInit): Promise<T> {
    const pathPart = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    const url = `${this.resolvedBaseUrl}${pathPart}`;
    const headers = {
      Authorization: this.authHeader,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    };

    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers,
        signal: init?.signal ?? AbortSignal.timeout(8000),
      });
    } catch (err) {
      // On Windows/Electron extension host, `localhost` can resolve to ::1 while Docker binds IPv4.
      // Cache the working IPv4 base URL so subsequent calls pay zero retry overhead.
      if (this.resolvedBaseUrl.includes("://localhost")) {
        const ipv4Base = this.resolvedBaseUrl.replace("://localhost", "://127.0.0.1");
        res = await fetch(`${ipv4Base}${pathPart}`, {
          ...init,
          headers,
          signal: init?.signal ?? AbortSignal.timeout(8000),
        });
        this.resolvedBaseUrl = ipv4Base;
      } else {
        throw err;
      }
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new FlagsmithApiError(
        `Flagsmith API ${init?.method ?? "GET"} ${endpoint} failed (${res.status})`,
        res.status,
        body
      );
    }

    if (res.status === 204) {
      return undefined as T;
    }

    return (await res.json()) as T;
  }

  async ping(): Promise<boolean> {
    const tryHealth = async (base: string): Promise<boolean> => {
      const res = await fetch(`${base}/health`, {
        method: "GET",
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) return true;
      const apiRes = await fetch(`${base}/api/v1/`, {
        method: "GET",
        signal: AbortSignal.timeout(2000),
      });
      return apiRes.status < 500;
    };

    try {
      return await tryHealth(this.resolvedBaseUrl);
    } catch {
      if (this.resolvedBaseUrl.includes("://localhost")) {
        try {
          const ipv4Base = this.resolvedBaseUrl.replace("://localhost", "://127.0.0.1");
          const ok = await tryHealth(ipv4Base);
          if (ok) this.resolvedBaseUrl = ipv4Base;
          return ok;
        } catch {
          return false;
        }
      }
      return false;
    }
  }

  async listOrganisations(): Promise<FlagsmithOrganisation[]> {
    const data = await this.request<PaginatedResponse<FlagsmithOrganisation> | FlagsmithOrganisation[]>(
      "/api/v1/organisations/"
    );
    return Array.isArray(data) ? data : data.results;
  }

  async listProjects(organisationId?: number): Promise<FlagsmithProject[]> {
    const query = organisationId ? `?organisation=${organisationId}` : "";
    const data = await this.request<PaginatedResponse<FlagsmithProject> | FlagsmithProject[]>(
      `/api/v1/projects/${query}`
    );
    const list = Array.isArray(data) ? data : data.results;
    return organisationId ? list.filter((p) => p.organisation === organisationId) : list;
  }

  async listEnvironments(projectId: number): Promise<FlagsmithEnvironment[]> {
    const data = await this.request<PaginatedResponse<FlagsmithEnvironment> | FlagsmithEnvironment[]>(
      `/api/v1/environments/?project=${projectId}`
    );
    const list = Array.isArray(data) ? data : data.results;
    // Put Development first, Production last for predictable left-to-right diffing
    return [...list].sort((a, b) => {
      if (a.name.toLowerCase().includes("dev")) return -1;
      if (b.name.toLowerCase().includes("dev")) return 1;
      return a.name.localeCompare(b.name);
    });
  }

  async listFeatures(projectId: number): Promise<FlagsmithFeature[]> {
    const data = await this.request<PaginatedResponse<FlagsmithFeature> | FlagsmithFeature[]>(
      `/api/v1/projects/${projectId}/features/`
    );
    return Array.isArray(data) ? data : data.results;
  }

  async listFeatureStates(environmentApiKey: string): Promise<FlagsmithFeatureState[]> {
    const data = await this.request<PaginatedResponse<FlagsmithFeatureState> | FlagsmithFeatureState[]>(
      `/api/v1/environments/${encodeURIComponent(environmentApiKey)}/featurestates/`
    );
    return Array.isArray(data) ? data : data.results;
  }

  async getUnifiedFeatures(
    projectId: number,
    environments: EnvironmentRef[]
  ): Promise<UnifiedFeature[]> {
    const dedupKey = `${projectId}:${environments.map((e) => e.id).join(",")}`;
    const existing = this.inflightUnified.get(dedupKey);
    if (existing) {
      return existing;
    }

    const promise = (async () => {
      const [features, ...envStatesList] = await Promise.all([
        this.listFeatures(projectId),
        ...environments.map((env) => this.listFeatureStates(env.apiKey)),
      ]);

      return features.map((feat) => {
        const states: Record<string, EnvironmentFlagSnapshot> = {};
        environments.forEach((env, idx) => {
          const match = envStatesList[idx]?.find(
            (fs) => fs.feature === feat.id
          );
          if (match) {
            states[env.name] = {
              environmentId: env.id,
              environmentName: env.name,
              environmentApiKey: env.apiKey,
              featureStateId: match.id,
              enabled: match.enabled,
              value:
                match.feature_state_value === null ||
                match.feature_state_value === undefined
                  ? null
                  : String(match.feature_state_value),
              updatedAt: match.updated_at,
            };
          }
        });

        const snapshots = Object.values(states);
        const hasDrift =
          snapshots.length > 1 &&
          snapshots.some(
            (s) =>
              s.enabled !== snapshots[0].enabled ||
              s.value !== snapshots[0].value
          );

        return {
          featureId: feat.id,
          name: feat.name,
          description: feat.description ?? null,
          states,
          hasDrift,
        };
      });
    })();

    this.inflightUnified.set(dedupKey, promise);
    try {
      return await promise;
    } finally {
      this.inflightUnified.delete(dedupKey);
    }
  }

  async updateFeatureState(
    environmentApiKey: string,
    featureStateId: number,
    patch: { enabled?: boolean; feature_state_value?: string | null }
  ): Promise<FlagsmithFeatureState> {
    const updated = await this.request<FlagsmithFeatureState>(
      `/api/v1/environments/${encodeURIComponent(environmentApiKey)}/featurestates/${featureStateId}/`,
      {
        method: "PATCH",
        body: JSON.stringify(patch),
      }
    );

    // Best-effort auto-invalidation of local FlagLens Edge Proxy if running
    const proxyUrl = process.env.FLAGLENS_PROXY_URL ?? "http://127.0.0.1:8085";
    fetch(`${proxyUrl}/_flaglens/invalidate`, {
      method: "POST",
      signal: AbortSignal.timeout(300),
    }).catch(() => {});

    return updated;
  }

  async createFeature(
    projectId: number,
    input: {
      name: string;
      default_enabled?: boolean;
      initial_value?: string | null;
      description?: string;
    }
  ): Promise<FlagsmithFeature> {
    return this.request<FlagsmithFeature>(
      `/api/v1/projects/${projectId}/features/`,
      {
        method: "POST",
        body: JSON.stringify({
          name: input.name,
          type: "STANDARD",
          default_enabled: input.default_enabled ?? false,
          initial_value: input.initial_value ?? null,
          description: input.description ?? "",
        }),
      }
    );
  }
}
