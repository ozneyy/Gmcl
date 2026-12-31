/// <reference lib="webworker" />
import {
  buildTokenIndex,
  indexHydraManifest,
  matchReleasesForGame,
  matchSourceNamesForGame,
  normalizeGameTitle,
  searchIndexedReleases,
  type TokenIndex,
} from "@/services/hydraParser";
import type { GameRelease, IndexedReleaseRecord, ReleaseProtocol } from "@/types/gmcl";

type WorkerRequest =
  | {
      id: number;
      type: "HYDRATE_BUCKETS";
      buckets: Array<{ sourceId: string; entries: IndexedReleaseRecord[] }>;
    }
  | {
      id: number;
      type: "INDEX_JSON";
      sourceId: string;
      sourceNameOverride?: string;
      jsonText: string;
    }
  | {
      id: number;
      type: "REMOVE_SOURCE";
      sourceId: string;
    }
  | {
      id: number;
      type: "MATCH_GAME";
      gameTitle: string;
      enabledSourceIds: string[];
      hasActiveDebrid: boolean;
      limit?: number;
    }
  | {
      id: number;
      type: "BATCH_MATCH_SOURCES";
      games: Array<{ id: string; title: string }>;
      enabledSourceIds: string[];
    }
  | {
      id: number;
      type: "SEARCH_SOURCE";
      query: string;
      sourceId?: string;
      enabledSourceIds?: string[];
      limit?: number;
    };

type WorkerResponse =
  | { id: number; ok: true; data: unknown }
  | { id: number; ok: false; error: string };

const bucketsMap = new Map<string, IndexedReleaseRecord[]>();
let tokenIndex: TokenIndex = { byToken: new Map(), byExact: new Map() };

function rebuildIndex() {
  const buckets: Array<{ sourceId: string; entries: IndexedReleaseRecord[] }> = [];
  for (const [sourceId, entries] of bucketsMap.entries()) {
    buckets.push({ sourceId, entries });
  }
  tokenIndex = buildTokenIndex(buckets);
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    switch (msg.type) {
      case "HYDRATE_BUCKETS": {
        bucketsMap.clear();
        for (const b of msg.buckets) {
          // Répare à la volée les anciens caches IndexedDB (ex: "R.E.P.O.", "S.T.A.L.K.E.R.")
          const repaired = b.entries.map((rec) => {
            if (rec.tokens.length === 0 || /\b(?:[a-z]\.){2,}/i.test(rec.title)) {
              const norm = normalizeGameTitle(rec.title);
              return {
                ...rec,
                normalizedTitle: norm.clean,
                tokens: norm.tokens,
              };
            }
            return rec;
          });
          bucketsMap.set(b.sourceId, repaired);
        }
        rebuildIndex();
        const res: WorkerResponse = {
          id: msg.id,
          ok: true,
          data: {
            sourcesCount: bucketsMap.size,
            totalEntries: Array.from(bucketsMap.values()).reduce(
              (acc, list) => acc + list.length,
              0
            ),
          },
        };
        self.postMessage(res);
        break;
      }

      case "INDEX_JSON": {
        let parsed: unknown;
        try {
          parsed = JSON.parse(msg.jsonText);
        } catch {
          throw new Error("JSON invalide ou tronqué.");
        }
        const indexed = indexHydraManifest(
          msg.sourceId,
          msg.sourceNameOverride,
          parsed
        );
        bucketsMap.set(msg.sourceId, indexed.entries);
        rebuildIndex();
        const res: WorkerResponse = {
          id: msg.id,
          ok: true,
          data: indexed as {
            sourceName: string;
            entries: IndexedReleaseRecord[];
            protocols: ReleaseProtocol[];
          },
        };
        self.postMessage(res);
        break;
      }

      case "REMOVE_SOURCE": {
        bucketsMap.delete(msg.sourceId);
        rebuildIndex();
        const res: WorkerResponse = { id: msg.id, ok: true, data: true };
        self.postMessage(res);
        break;
      }

      case "MATCH_GAME": {
        const releases: GameRelease[] = matchReleasesForGame(
          msg.gameTitle,
          tokenIndex,
          new Set(msg.enabledSourceIds),
          {
            limit: msg.limit ?? 40,
            hasActiveDebrid: msg.hasActiveDebrid,
          }
        );
        const res: WorkerResponse = { id: msg.id, ok: true, data: releases };
        self.postMessage(res);
        break;
      }

      case "BATCH_MATCH_SOURCES": {
        const enabledSet = new Set(msg.enabledSourceIds);
        const result: Record<string, string[]> = {};
        for (const g of msg.games) {
          result[g.id] = matchSourceNamesForGame(g.title, tokenIndex, enabledSet);
        }
        const res: WorkerResponse = { id: msg.id, ok: true, data: result };
        self.postMessage(res);
        break;
      }

      case "SEARCH_SOURCE": {
        const buckets: Array<{ sourceId: string; entries: IndexedReleaseRecord[] }> = [];
        for (const [sourceId, entries] of bucketsMap.entries()) {
          buckets.push({ sourceId, entries });
        }
        const hits = searchIndexedReleases(msg.query, buckets, {
          sourceId: msg.sourceId,
          enabledSourceIds: msg.enabledSourceIds
            ? new Set(msg.enabledSourceIds)
            : undefined,
          limit: msg.limit ?? 30,
        });
        const res: WorkerResponse = { id: msg.id, ok: true, data: hits };
        self.postMessage(res);
        break;
      }
    }
  } catch (err) {
    const res: WorkerResponse = {
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : "Erreur worker indexation",
    };
    self.postMessage(res);
  }
};
