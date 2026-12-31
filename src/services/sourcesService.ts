import type {
  DownloadSource,
  GameRelease,
  IndexedReleaseRecord,
  ReleaseProtocol,
  SourceCategory,
} from "@/types/gmcl";
import {
  dbDeleteSource,
  dbGetAllEntriesBuckets,
  dbGetAllSources,
  dbSaveSource,
  dbSaveSourceEntries,
  dbSaveSourcesBatch,
} from "@/services/sourceDb";
import { isTauri, netFetchSourceJson } from "@/services/tauriBridge";

export interface HydraSourcePreset {
  id: string;
  name: string;
  url: string;
  category: SourceCategory;
  description: string;
  descriptionEn: string;
  defaultEnabled: boolean;
  protocols: ReleaseProtocol[];
}

export const HYDRA_SOURCE_PRESETS: HydraSourcePreset[] = [
  {
    id: "hydra-steamrip",
    name: "SteamRIP",
    url: "https://hydralinks.cloud/sources/steamrip.json",
    category: "ddl",
    description: "Jeux pré-installés en téléchargement direct (Gofile, Buzzheavier, FuckingFast)",
    descriptionEn: "Pre-installed games via direct download (Gofile, Buzzheavier, FuckingFast)",
    defaultEnabled: true,
    protocols: ["ddl"],
  },
  {
    id: "hydra-gog",
    name: "Free GOG",
    url: "https://hydralinks.cloud/sources/gog.json",
    category: "gog",
    description: "Installeurs DRM-Free GOG via FreeGOGPCGames / RuTracker (Magnet & DDL)",
    descriptionEn: "DRM-Free GOG installers via FreeGOGPCGames / RuTracker (Magnet & DDL)",
    defaultEnabled: true,
    protocols: ["ddl", "torrent"],
  },
  {
    id: "hydra-fitgirl",
    name: "FitGirl Repacks",
    url: "https://hydralinks.cloud/sources/fitgirl.json",
    category: "repack",
    description: "Catalogue massif (~19 Mo) de repacks compressés (Magnet & DDL)",
    descriptionEn: "Massive catalog (~19 MB) of compressed repacks (Magnet & DDL)",
    defaultEnabled: false,
    protocols: ["torrent", "ddl"],
  },
  {
    id: "hydra-dodi",
    name: "DODI Repacks",
    url: "https://hydralinks.cloud/sources/dodi.json",
    category: "repack",
    description: "Repacks rapides à installer (Magnet & miroirs)",
    descriptionEn: "Fast-installing repacks (Magnet & mirrors)",
    defaultEnabled: false,
    protocols: ["torrent", "ddl"],
  },
  {
    id: "hydra-onlinefix",
    name: "OnlineFix",
    url: "https://hydralinks.cloud/sources/onlinefix.json",
    category: "online",
    description: "Releases pré-patchées pour le multijoueur / coop",
    descriptionEn: "Pre-patched releases for multiplayer / co-op",
    defaultEnabled: false,
    protocols: ["torrent", "ddl"],
  },
];

let workerInstance: Worker | null = null;
let rpcSeq = 1;
const pendingRpcs = new Map<
  number,
  { resolve: (val: unknown) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(
      new URL("../workers/sourceIndex.worker.ts", import.meta.url),
      { type: "module" }
    );
    workerInstance.onmessage = (e: MessageEvent<{ id: number; ok: boolean; data?: unknown; error?: string }>) => {
      const { id, ok, data, error } = e.data;
      const entry = pendingRpcs.get(id);
      if (!entry) return;
      pendingRpcs.delete(id);
      if (ok) entry.resolve(data);
      else entry.reject(new Error(error || "Erreur worker"));
    };
    workerInstance.onerror = (err) => {
      for (const [, p] of pendingRpcs) {
        p.reject(new Error(err.message || "Worker crash"));
      }
      pendingRpcs.clear();
      workerInstance = null;
    };
  }
  return workerInstance;
}

function callWorker<T>(payload: Record<string, unknown>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = rpcSeq++;
    pendingRpcs.set(id, {
      resolve: resolve as (v: unknown) => void,
      reject,
    });
    getWorker().postMessage({ ...payload, id });
  });
}

async function fetchSourceResponse(
  url: string,
  headers: Record<string, string>,
  signal?: AbortSignal
): Promise<Response> {
  // 0. En mode desktop Tauri, passer directement par reqwest côté Rust (aucune limite CORS)
  if (isTauri()) {
    const native = await netFetchSourceJson(url, {
      etag: headers["If-None-Match"],
      lastModified: headers["If-Modified-Since"],
    });
    const resHeaders = new Headers();
    if (native.etag) resHeaders.set("ETag", native.etag);
    if (native.lastModified) resHeaders.set("Last-Modified", native.lastModified);
    if (native.byteSize > 0) resHeaders.set("Content-Length", String(native.byteSize));
    if (native.status === 304) {
      return new Response(null, { status: 304, headers: resHeaders });
    }
    resHeaders.set("Content-Type", "application/json");
    return new Response(native.body, { status: native.status, headers: resHeaders });
  }

  // 1. Tentative directe (hydralinks.cloud / GitHub Raw autorisent CORS *)
  try {
    const res = await fetch(url, { headers, signal });
    if (res.ok || res.status === 304) return res;
    if (res.status >= 400 && res.status < 500) {
      throw new Error(`HTTP ${res.status} (${res.statusText || "Erreur client"})`);
    }
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    // Continue vers le proxy local si échec réseau / CORS
  }

  // 2. Fallback via proxy Vite dev server (/api/source-proxy)
  const proxyUrl = `/api/source-proxy?url=${encodeURIComponent(url)}`;
  const proxyRes = await fetch(proxyUrl, { headers, signal });
  if (!proxyRes.ok && proxyRes.status !== 304) {
    throw new Error(`HTTP ${proxyRes.status} lors du téléchargement de la source`);
  }
  return proxyRes;
}

async function readTextWithProgress(
  res: Response,
  onProgress?: (pct: number, loadedBytes: number) => void
): Promise<{ text: string; byteSize: number }> {
  const totalHeader = Number(res.headers.get("content-length") || 0);
  if (!res.body) {
    const text = await res.text();
    const byteSize = new TextEncoder().encode(text).byteLength;
    onProgress?.(90, byteSize);
    return { text, byteSize };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (totalHeader > 0) {
      const pct = Math.min(85, Math.round((loaded / totalHeader) * 85));
      onProgress?.(pct, loaded);
    } else {
      onProgress?.(Math.min(75, Math.round(loaded / (250 * 1024))), loaded);
    }
  }

  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const text = new TextDecoder("utf-8").decode(merged);
  onProgress?.(90, loaded);
  return { text, byteSize: loaded };
}

export async function hydrateSourcesFromDb(
  defaultSources: DownloadSource[]
): Promise<{ sources: DownloadSource[]; totalIndexedEntries: number }> {
  const [storedSources, buckets] = await Promise.all([
    dbGetAllSources(),
    dbGetAllEntriesBuckets(),
  ]);

  let sources = storedSources;
  if (sources.length === 0) {
    sources = defaultSources;
    await dbSaveSourcesBatch(sources);
  }

  const entryCountBySource = new Map<string, number>();
  for (const b of buckets) {
    entryCountBySource.set(b.sourceId, b.entries.length);
  }

  let needsMigrationSave = false;
  sources = sources.map((s) => {
    const isLegacyGog = s.id === "hydra-gog" && s.name === "GOG";
    if (isLegacyGog) needsMigrationSave = true;
    return {
      ...s,
      name: isLegacyGog ? "Free GOG" : s.name,
      status: s.status === "syncing" ? "ok" : s.status,
      syncProgress: undefined,
      entriesCount: entryCountBySource.get(s.id) ?? s.entriesCount ?? 0,
    };
  });
  if (needsMigrationSave) {
    await dbSaveSourcesBatch(sources);
  }

  const stats = await callWorker<{ sourcesCount: number; totalEntries: number }>({
    type: "HYDRATE_BUCKETS",
    buckets,
  });

  return {
    sources,
    totalIndexedEntries: stats.totalEntries,
  };
}

export async function syncHydraSource(
  source: DownloadSource,
  options?: {
    force?: boolean;
    signal?: AbortSignal;
    onProgress?: (pct: number) => void;
  }
): Promise<DownloadSource> {
  const headers: Record<string, string> = {};
  if (!options?.force && source.etag && source.entriesCount > 0) {
    headers["If-None-Match"] = source.etag;
  }
  if (!options?.force && source.lastModified && source.entriesCount > 0) {
    headers["If-Modified-Since"] = source.lastModified;
  }

  options?.onProgress?.(5);
  const res = await fetchSourceResponse(source.url, headers, options?.signal);

  // 304 Not Modified : pas besoin de re-parser 19 Mo !
  if (res.status === 304) {
    const unchanged: DownloadSource = {
      ...source,
      status: "ok",
      errorMessage: undefined,
      syncProgress: 100,
      lastSyncedAt: new Date().toISOString(),
    };
    await dbSaveSource(unchanged);
    options?.onProgress?.(100);
    return unchanged;
  }

  const { text, byteSize } = await readTextWithProgress(res, (pct) =>
    options?.onProgress?.(pct)
  );

  const indexed = await callWorker<{
    sourceName: string;
    entries: IndexedReleaseRecord[];
    protocols: ReleaseProtocol[];
  }>({
    type: "INDEX_JSON",
    sourceId: source.id,
    sourceNameOverride: source.name,
    jsonText: text,
  });

  options?.onProgress?.(96);
  await dbSaveSourceEntries(source.id, indexed.entries);

  const updated: DownloadSource = {
    ...source,
    name: source.name.trim() || indexed.sourceName,
    entriesCount: indexed.entries.length,
    lastSyncedAt: new Date().toISOString(),
    status: "ok",
    errorMessage: undefined,
    etag: res.headers.get("etag") ?? source.etag,
    lastModified: res.headers.get("last-modified") ?? source.lastModified,
    byteSize,
    protocols: indexed.protocols,
    syncProgress: 100,
  };

  await dbSaveSource(updated);
  options?.onProgress?.(100);
  return updated;
}

export async function persistSourceMeta(source: DownloadSource): Promise<void> {
  await dbSaveSource(source);
}

export async function deleteIndexedSource(sourceId: string): Promise<void> {
  await Promise.all([
    dbDeleteSource(sourceId),
    callWorker({ type: "REMOVE_SOURCE", sourceId }),
  ]);
}

export async function queryReleasesForGame(
  gameTitle: string,
  enabledSourceIds: string[],
  hasActiveDebrid: boolean,
  limit = 40
): Promise<GameRelease[]> {
  if (!gameTitle.trim() || enabledSourceIds.length === 0) return [];
  return callWorker<GameRelease[]>({
    type: "MATCH_GAME",
    gameTitle,
    enabledSourceIds,
    hasActiveDebrid,
    limit,
  });
}

export async function batchQueryGameSources(
  games: Array<{ id: string; title: string }>,
  enabledSourceIds: string[]
): Promise<Record<string, string[]>> {
  if (games.length === 0 || enabledSourceIds.length === 0) return {};
  return callWorker<Record<string, string[]>>({
    type: "BATCH_MATCH_SOURCES",
    games,
    enabledSourceIds,
  });
}

export async function searchSourceEntries(
  query: string,
  options?: { sourceId?: string; enabledSourceIds?: string[]; limit?: number }
): Promise<IndexedReleaseRecord[]> {
  return callWorker<IndexedReleaseRecord[]>({
    type: "SEARCH_SOURCE",
    query,
    sourceId: options?.sourceId,
    enabledSourceIds: options?.enabledSourceIds,
    limit: options?.limit ?? 30,
  });
}

export async function inspectSourceUrl(
  url: string
): Promise<{ name: string; count: number }> {
  const res = await fetchSourceResponse(url, {});
  const text = await res.text();
  const parsed = JSON.parse(text) as { name?: unknown; downloads?: unknown };
  if (!Array.isArray(parsed?.downloads)) {
    throw new Error("Format Hydra invalide : 'downloads[]' manquant.");
  }
  return {
    name:
      typeof parsed.name === "string" && parsed.name.trim()
        ? parsed.name.trim()
        : new URL(url).hostname,
    count: parsed.downloads.length,
  };
}
