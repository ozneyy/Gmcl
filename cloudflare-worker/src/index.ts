export interface Env {
  SGDB_API_KEY: string;
  SGDB_RATE_LIMITER?: RateLimit;
}

const SGDB_ORIGIN = "https://www.steamgriddb.com";
const CLIENT_HEADER = "x-gmcl-client";
const EXPECTED_CLIENT = "gmcl-desktop";

const ALLOWED_PATH =
  /^\/api\/v2\/(search\/autocomplete\/[^/]{1,120}|games\/steam\/\d{1,10}|(grids|heroes|logos|icons)\/game\/\d{1,10})$/;

const ALLOWED_QUERY_PARAMS = new Set([
  "dimensions",
  "types",
  "nsfw",
  "humor",
  "styles",
]);

const CACHE_TTL_OK = 60 * 60 * 24 * 7; // 7 jours edge
const CACHE_TTL_CLIENT = 60 * 60 * 24; // 24h client
const CACHE_TTL_NOT_FOUND = 300; // 5 min pour les 404

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

function jsonError(status: number, message: string, extraHeaders?: Record<string, string>): Response {
  return Response.json(
    { success: false, errors: [message] },
    {
      status,
      headers: {
        ...SECURITY_HEADERS,
        "Cache-Control": "no-store",
        ...(extraHeaders ?? {}),
      },
    }
  );
}

function normalizeQueryString(searchParams: URLSearchParams): string {
  const entries: Array<[string, string]> = [];
  for (const [key, value] of searchParams.entries()) {
    const k = key.toLowerCase();
    if (!ALLOWED_QUERY_PARAMS.has(k)) continue;
    if (value.length > 64) continue;
    entries.push([k, value]);
  }
  entries.sort(([a], [b]) => a.localeCompare(b));
  const out = new URLSearchParams();
  for (const [k, v] of entries) {
    out.append(k, v);
  }
  const str = out.toString();
  return str ? `?${str}` : "";
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext
  ): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          ...SECURITY_HEADERS,
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Accept, X-Gmcl-Client",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    if (request.method !== "GET") {
      return jsonError(405, "Method not allowed");
    }

    const clientHeader = request.headers.get(CLIENT_HEADER)?.trim().toLowerCase();
    if (clientHeader !== EXPECTED_CLIENT) {
      return jsonError(403, "Forbidden client");
    }

    const url = new URL(request.url);
    if (!ALLOWED_PATH.test(url.pathname)) {
      return jsonError(404, "Route non autorisée");
    }

    if (!env.SGDB_API_KEY) {
      return jsonError(500, "SGDB_API_KEY manquante");
    }

    const normalizedQuery = normalizeQueryString(url.searchParams);
    const cacheKeyUrl = `${url.origin}${url.pathname}${normalizedQuery}`;
    const cache = caches.default;
    const cacheKey = new Request(cacheKeyUrl, { method: "GET" });

    // Servir depuis le cache edge avant de consommer le rate-limit
    const cached = await cache.match(cacheKey);
    if (cached) {
      return cached;
    }

    if (env.SGDB_RATE_LIMITER) {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const { success } = await env.SGDB_RATE_LIMITER.limit({ key: ip });
      if (!success) {
        return jsonError(429, "Trop de requêtes, réessaie dans une minute", {
          "Retry-After": "60",
        });
      }
    }

    const upstreamUrl = `${SGDB_ORIGIN}${url.pathname}${normalizedQuery}`;
    let upstream: Response;
    try {
      upstream = await fetch(upstreamUrl, {
        headers: {
          Authorization: `Bearer ${env.SGDB_API_KEY}`,
          Accept: "application/json",
          "User-Agent": "GMCL-SGDB-Proxy/1.1",
        },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      return jsonError(504, "Délai d'attente SteamGridDB dépassé");
    }

    const headers = new Headers();
    headers.set(
      "Content-Type",
      upstream.headers.get("Content-Type") || "application/json; charset=utf-8"
    );
    headers.set("Access-Control-Allow-Origin", "*");
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
      headers.set(k, v);
    }

    if (upstream.ok) {
      headers.set(
        "Cache-Control",
        `public, max-age=${CACHE_TTL_CLIENT}, s-maxage=${CACHE_TTL_OK}, stale-while-revalidate=${CACHE_TTL_CLIENT}`
      );
    } else if (upstream.status === 404) {
      headers.set("Cache-Control", `public, max-age=${CACHE_TTL_NOT_FOUND}`);
    } else {
      headers.set("Cache-Control", "no-store");
      const retryAfter = upstream.headers.get("Retry-After");
      if (retryAfter) headers.set("Retry-After", retryAfter);
    }

    const response = new Response(upstream.body, {
      status: upstream.status,
      headers,
    });

    if (upstream.ok || upstream.status === 404) {
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
    }

    return response;
  },
};
