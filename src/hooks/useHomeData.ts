import { useEffect, useMemo, useRef, useState } from "react";
import { queryCatalogGames, type CatalogSort } from "@/services/catalogApi";
import { batchQueryGameSources } from "@/services/sourcesService";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { isGameFreeToPlay } from "@/lib/freeToPlay";
import type { Game } from "@/types/gmcl";

export type HomeCatalogTab = Extract<CatalogSort, "trending" | "recent" | "popular">;

export function useHomeData(maxCatalog = 12) {
  const {
    games,
    downloads,
    sources,
    sourcesVersion,
    runningGameId,
    launchGame,
    stopGame,
    toggleFavorite,
    togglePauseDownload,
    upsertCatalogGames,
  } = useAppStore();

  const {
    openGame,
    navigate,
    openReleasesModal,
    setCommandOpen,
    setAddGameModalOpen,
    deprioritizeFreeToPlay,
    hideFreeToPlayInTrending,
  } = useUiStore();

  const [catalogTab, setCatalogTab] = useState<HomeCatalogTab>("trending");
  const [remoteGames, setRemoteGames] = useState<Game[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, string[]>>({});
  const sourcesCacheRef = useRef<Map<string, string[]>>(new Map());

  const installedGames = useMemo(
    () =>
      games
        .filter((g) => g.installed)
        .sort((a, b) => (b.lastPlayed ?? "").localeCompare(a.lastPlayed ?? "")),
    [games]
  );

  const favoriteGames = useMemo(
    () =>
      games
        .filter((g) => g.favorite)
        .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes),
    [games]
  );

  const { heroGame, isRunning } = useMemo(() => {
    if (runningGameId) {
      const running = games.find((g) => g.id === runningGameId);
      if (running) return { heroGame: running, isRunning: true };
    }
    return { heroGame: installedGames[0] ?? games[0] ?? null, isRunning: false };
  }, [games, installedGames, runningGameId]);

  const { primaryDownload, queuedDownloads, dlProgress } = useMemo(() => {
    const priority: Record<string, number> = {
      downloading: 0,
      extracting: 1,
      paused: 2,
    };
    const active = downloads
      .filter(
        (d) =>
          d.status === "downloading" ||
          d.status === "extracting" ||
          d.status === "paused"
      )
      .sort((a, b) => (priority[a.status] ?? 9) - (priority[b.status] ?? 9));

    const primary = active[0] ?? null;
    const queued = [
      ...active.slice(1),
      ...downloads.filter((d) => d.status === "queued"),
    ];

    const progress = primary
      ? primary.status === "extracting"
        ? primary.extractProgress
        : primary.totalBytes > 0
        ? Math.round((primary.downloadedBytes / primary.totalBytes) * 100)
        : 0
      : 0;

    return { primaryDownload: primary, queuedDownloads: queued, dlProgress: progress };
  }, [downloads]);

  const installedIds = useMemo(
    () => new Set(installedGames.map((g) => g.id)),
    [installedGames]
  );

  const installedSteamIds = useMemo(
    () =>
      new Set(
        installedGames.filter((g) => g.steamAppId > 0).map((g) => g.steamAppId)
      ),
    [installedGames]
  );

  const activeSources = useMemo(() => sources.filter((s) => s.enabled), [sources]);
  const enabledSourceIds = useMemo(
    () => activeSources.map((s) => s.id),
    [activeSources]
  );
  const enabledSourcesKey = useMemo(
    () => `${sourcesVersion}:${enabledSourceIds.join(",")}`,
    [sourcesVersion, enabledSourceIds]
  );
  const hasSyncedSources = useMemo(
    () => activeSources.some((s) => s.entriesCount > 0),
    [activeSources]
  );

  useEffect(() => {
    const controller = new AbortController();
    setCatalogLoading(true);

    void queryCatalogGames({
      sort: catalogTab,
      limit: 24,
      offset: 0,
      hideFreeToPlay: hideFreeToPlayInTrending,
      deprioritizeFreeToPlay,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const merged = upsertCatalogGames(res.games);
        setRemoteGames(merged);
      })
      .catch((err) => {
        if ((err as Error).name === "AbortError") return;
        setRemoteGames([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setCatalogLoading(false);
      });

    return () => controller.abort();
  }, [catalogTab, hideFreeToPlayInTrending, deprioritizeFreeToPlay, upsertCatalogGames]);

  const catalogGames = useMemo(() => {
    const shouldHideF2P =
      hideFreeToPlayInTrending &&
      (catalogTab === "trending" || catalogTab === "popular");

    const applyF2PRules = (list: Game[]): Game[] => {
      let next = shouldHideF2P ? list.filter((g) => !isGameFreeToPlay(g)) : list;
      if (deprioritizeFreeToPlay && !shouldHideF2P) {
        const nonFree: Game[] = [];
        const free: Game[] = [];
        for (const g of next) {
          if (isGameFreeToPlay(g)) free.push(g);
          else nonFree.push(g);
        }
        next = [...nonFree, ...free];
      }
      return next;
    };

    const notInstalledRemote = remoteGames.filter(
      (g) =>
        !installedIds.has(g.id) &&
        !(g.steamAppId > 0 && installedSteamIds.has(g.steamAppId))
    );

    if (notInstalledRemote.length > 0) {
      return applyF2PRules(notInstalledRemote).slice(0, maxCatalog);
    }
    if (remoteGames.length > 0) {
      return applyF2PRules(remoteGames).slice(0, maxCatalog);
    }
    return applyF2PRules(games.filter((g) => !g.installed)).slice(0, maxCatalog);
  }, [
    remoteGames,
    installedIds,
    installedSteamIds,
    games,
    catalogTab,
    deprioritizeFreeToPlay,
    hideFreeToPlayInTrending,
    maxCatalog,
  ]);

  useEffect(() => {
    sourcesCacheRef.current.clear();
    setAvailabilityMap({});
  }, [enabledSourcesKey]);

  useEffect(() => {
    if (!hasSyncedSources || catalogGames.length === 0) return;

    const missing: Array<{ id: string; title: string }> = [];
    const fromCache: Record<string, string[]> = {};

    for (const g of catalogGames) {
      const cached = sourcesCacheRef.current.get(g.id);
      if (cached !== undefined) fromCache[g.id] = cached;
      else missing.push({ id: g.id, title: g.title });
    }

    if (Object.keys(fromCache).length > 0) {
      setAvailabilityMap((prev) => ({ ...prev, ...fromCache }));
    }
    if (missing.length === 0) return;

    let cancelled = false;
    void batchQueryGameSources(missing, enabledSourceIds)
      .then((res) => {
        if (cancelled) return;
        for (const [id, list] of Object.entries(res)) {
          sourcesCacheRef.current.set(id, list);
        }
        setAvailabilityMap((prev) => ({ ...prev, ...res }));
      })
      .catch(() => {
        // ignore worker cancellation
      });

    return () => {
      cancelled = true;
    };
  }, [catalogGames, enabledSourceIds, hasSyncedSources, enabledSourcesKey]);

  const stats = useMemo(() => {
    const totalDiskBytes = installedGames.reduce(
      (acc, g) => acc + (g.diskSizeBytes ?? 0),
      0
    );
    const totalPlaytimeMinutes = games.reduce(
      (acc, g) => acc + g.playtimeMinutes,
      0
    );
    const totalEntries = activeSources.reduce((acc, s) => acc + s.entriesCount, 0);
    return {
      installedCount: installedGames.length,
      totalDiskBytes,
      totalPlaytimeMinutes,
      enabledSourcesCount: activeSources.length,
      totalEntries,
    };
  }, [installedGames, games, activeSources]);

  return {
    games,
    heroGame,
    isRunning,
    runningGameId,
    installedGames,
    favoriteGames,
    primaryDownload,
    queuedDownloads,
    dlProgress,
    catalogTab,
    setCatalogTab,
    catalogGames,
    catalogLoading,
    availabilityMap,
    hasSyncedSources,
    stats,
    launchGame,
    stopGame,
    openGame,
    navigate,
    toggleFavorite,
    togglePauseDownload,
    openReleasesModal,
    setCommandOpen,
    setAddGameModalOpen,
  };
}
