import http from "node:http";

export interface EdgeProxyOptions {
  targetUrl: string;
  port?: number;
  ttlMs?: number;
  onLog?: (msg: string) => void;
}

interface CacheEntry {
  status: number;
  contentType: string;
  body: string;
  expiresAt: number;
}

export interface EdgeProxyStats {
  hits: number;
  misses: number;
  staleFallbacks: number;
  cachedKeys: number;
}

export function createEdgeProxyServer(options: EdgeProxyOptions) {
  const targetBase = options.targetUrl.replace(/\/+$/, "");
  const ipv4Base = targetBase.includes("://localhost")
    ? targetBase.replace("://localhost", "://127.0.0.1")
    : targetBase;
  const ttlMs = options.ttlMs ?? 30_000;
  const cache = new Map<string, CacheEntry>();
  const inflight = new Map<
    string,
    Promise<{ status: number; contentType: string; body: string }>
  >();

  const stats: EdgeProxyStats = {
    hits: 0,
    misses: 0,
    staleFallbacks: 0,
    cachedKeys: 0,
  };

  async function fetchUpstream(
    reqPath: string,
    method: string,
    headers: Record<string, string>,
    body?: string
  ): Promise<Response> {
    const init: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(6000),
    };
    if (body && method !== "GET" && method !== "HEAD") {
      init.body = body;
    }
    try {
      return await fetch(`${targetBase}${reqPath}`, init);
    } catch {
      if (ipv4Base !== targetBase) {
        return await fetch(`${ipv4Base}${reqPath}`, init);
      }
      throw new Error(`Upstream Flagsmith unreachable at ${targetBase}`);
    }
  }

  const server = http.createServer(async (req, res) => {
    const start = performance.now();
    const reqUrl = req.url ?? "/";
    const method = req.method ?? "GET";

    if (reqUrl === "/_flaglens/stats") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ...stats, cachedKeys: cache.size }));
      return;
    }

    if (reqUrl === "/_flaglens/invalidate" && method === "POST") {
      const cleared = cache.size;
      cache.clear();
      stats.cachedKeys = 0;
      options.onLog?.(`Cache invalidated (${cleared} key(s) cleared)`);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ cleared }));
      return;
    }

    if (reqUrl === "/_flaglens/webhook" && method === "POST") {
      const cleared = cache.size;
      cache.clear();
      stats.cachedKeys = 0;
      options.onLog?.(`Flagsmith webhook received — invalidated ${cleared} cached key(s)`);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, cleared }));
      return;
    }

    const envKey = String(req.headers["x-environment-key"] ?? "anon");
    const isCacheable =
      method === "GET" &&
      (reqUrl.startsWith("/api/v1/flags") || reqUrl.startsWith("/api/v1/identities"));
    const cacheKey = `${envKey}::${reqUrl}`;
    const now = Date.now();

    if (isCacheable) {
      const cached = cache.get(cacheKey);
      if (cached && cached.expiresAt > now) {
        stats.hits++;
        const elapsed = (performance.now() - start).toFixed(2);
        res.writeHead(cached.status, {
          "Content-Type": cached.contentType,
          "X-FlagLens-Cache": "HIT",
          "X-FlagLens-Latency": `${elapsed}ms`,
        });
        res.end(cached.body);
        return;
      }
    }

    // Read optional request body
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const rawBody = chunks.length > 0 ? Buffer.concat(chunks).toString("utf8") : undefined;

    const forwardHeaders: Record<string, string> = {};
    if (req.headers["x-environment-key"]) {
      forwardHeaders["x-environment-key"] = String(req.headers["x-environment-key"]);
    }
    if (req.headers["authorization"]) {
      forwardHeaders["authorization"] = String(req.headers["authorization"]);
    }
    if (req.headers["content-type"]) {
      forwardHeaders["content-type"] = String(req.headers["content-type"]);
    }

    try {
      let result: { status: number; contentType: string; body: string };

      if (isCacheable) {
        let pending = inflight.get(cacheKey);
        if (!pending) {
          pending = (async () => {
            const upstream = await fetchUpstream(reqUrl, method, forwardHeaders, rawBody);
            const text = await upstream.text();
            const contentType = upstream.headers.get("content-type") ?? "application/json";
            if (upstream.ok) {
              stats.misses++;
              cache.set(cacheKey, {
                status: upstream.status,
                contentType,
                body: text,
                expiresAt: Date.now() + ttlMs,
              });
              stats.cachedKeys = cache.size;
            }
            return { status: upstream.status, contentType, body: text };
          })();
          inflight.set(cacheKey, pending);
        }
        try {
          result = await pending;
        } finally {
          inflight.delete(cacheKey);
        }
      } else {
        const upstream = await fetchUpstream(reqUrl, method, forwardHeaders, rawBody);
        result = {
          status: upstream.status,
          contentType: upstream.headers.get("content-type") ?? "application/json",
          body: await upstream.text(),
        };
      }

      const elapsed = (performance.now() - start).toFixed(2);
      res.writeHead(result.status, {
        "Content-Type": result.contentType,
        "X-FlagLens-Cache": isCacheable ? "MISS" : "BYPASS",
        "X-FlagLens-Latency": `${elapsed}ms`,
      });
      res.end(result.body);
    } catch (err) {
      // Fail-soft fallback: serve stale cache if Flagsmith is temporarily down
      const stale = isCacheable ? cache.get(cacheKey) : undefined;
      if (stale) {
        stats.staleFallbacks++;
        const elapsed = (performance.now() - start).toFixed(2);
        options.onLog?.(`Upstream down — serving STALE-FALLBACK for ${cacheKey}`);
        res.writeHead(stale.status, {
          "Content-Type": stale.contentType,
          "X-FlagLens-Cache": "STALE-FALLBACK",
          "X-FlagLens-Latency": `${elapsed}ms`,
        });
        res.end(stale.body);
        return;
      }

      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : "Bad Gateway",
        })
      );
    }
  });

  return {
    server,
    invalidate: () => cache.clear(),
    getStats: () => ({ ...stats, cachedKeys: cache.size }),
  };
}
