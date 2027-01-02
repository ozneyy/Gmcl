import { create } from "zustand";
import {
  INITIAL_DEBRID_ACCOUNTS,
  INITIAL_DOWNLOADS,
  INITIAL_GAMES,
  INITIAL_SETTINGS,
  INITIAL_SOURCES,
  INITIAL_SPEED_HISTORY,
} from "@/data/mockData";
import type {
  DebridAccount,
  DownloadSource,
  DownloadTask,
  EngineSettings,
  Game,
  GameRelease,
  GameSource,
  ReleaseProtocol,
  SourceCategory,
  SpeedPoint,
} from "@/types/gmcl";
import {
  deleteIndexedSource,
  hydrateSourcesFromDb,
  persistSourceMeta,
  syncHydraSource,
} from "@/services/sourcesService";
import { resolveMetadataForTitle } from "@/services/catalogApi";
import {
  dbDeleteGame,
  dbLoadBootstrap,
  dbSaveDebridAccount,
  dbSaveDownloads,
  dbSaveSettings,
  dbUpsertGame,
  isTauri,
  nativeCloudUploadGameSave,
  nativeDetectGameSaves,
  nativeDownloadCancel,
  nativeDownloadStart,
  nativeDownloadTogglePause,
  nativeFpsUpdateConfig,
  nativeLaunchGame,
  nativeStopGame,
  nativeUninstallGame,
  setMinimizeToTray,
  type DetectedGame,
  type GameStoppedPayload,
  type NativeDownloadCompletedPayload,
  type NativeDownloadsTickPayload,
} from "@/services/tauriBridge";

const STALE_SOURCE_MS = 1000 * 60 * 60 * 24; // 24h

interface AppState {
  games: Game[];
  catalogCache: Record<string, Game>;
  sources: DownloadSource[];
  sourcesReady: boolean;
  sourcesVersion: number;
  downloads: DownloadTask[];
  speedHistory: SpeedPoint[];
  debridAccounts: DebridAccount[];
  settings: EngineSettings;
  runningGameId: string | null;
  launchError: string | null;

  getGameById: (gameId: string | null) => Game | undefined;
  upsertCatalogGames: (items: Game[]) => Game[];
  patchCatalogGame: (gameId: string, patch: Partial<Game>) => void;

  launchGame: (gameId: string) => void;
  stopGame: () => void;
  clearLaunchError: () => void;
  applyGameStopped: (payload: GameStoppedPayload) => void;
  importScannedGames: (detected: DetectedGame[]) => number;
  toggleFavorite: (gameId: string) => void;
  addLocalGame: (payload: {
    title: string;
    exePath: string;
    diskSizeGb: number;
    source?: GameSource;
  }) => void;
  setGameLocation: (
    game: Game,
    payload: { installPath: string; exePath?: string }
  ) => void;
  setGameSavePath: (gameId: string, savePath?: string) => void;
  updateGameArtwork: (
    gameId: string,
    artwork: {
      coverUrl?: string;
      heroUrl?: string;
      logoUrl?: string;
      iconUrl?: string;
      sgdbGameId?: number;
    }
  ) => void;
  removeGame: (
    gameId: string,
    options?: { deleteFiles?: boolean }
  ) => Promise<void>;

  startDownload: (
    game: Game,
    release: GameRelease,
    options?: { uri?: string; protocol?: ReleaseProtocol }
  ) => void;
  togglePauseDownload: (downloadId: string) => void;
  cancelDownload: (downloadId: string) => void;
  tickDownloads: () => void;
  applyNativeDownloadsTick: (payload: NativeDownloadsTickPayload<DownloadTask>) => void;
  applyNativeDownloadCompleted: (payload: NativeDownloadCompletedPayload) => void;

  initApp: () => Promise<void>;
  initSources: () => Promise<void>;
  toggleSource: (sourceId: string) => void;
  addSource: (
    name: string,
    url: string,
    meta?: { id?: string; category?: SourceCategory; protocols?: ReleaseProtocol[] }
  ) => Promise<void>;
  removeSource: (sourceId: string) => void;
  syncSource: (sourceId: string, force?: boolean) => Promise<void>;
  syncAllSources: (force?: boolean) => Promise<void>;
  importSources: (items: Array<{ name: string; url: string; enabled?: boolean }>) => Promise<number>;

  updateDebrid: (id: DebridAccount["id"], patch: Partial<DebridAccount>) => void;
  updateSettings: (patch: Partial<EngineSettings>) => void;
  enrichGamesMetadata: (gameIds?: string[]) => Promise<void>;
  setDevMockGames: (mode: "empty" | "mock") => void;
}

const USE_MOCK_DEFAULTS = !isTauri() || import.meta.env.DEV;
const enrichmentInFlight = new Set<string>();
const iconEnrichmentAttempted = new Set<string>();

function needsMetadataEnrichment(g: Game): boolean {
  if (!g.installed && g.source === "source") return false;
  if (!g.coverUrl?.trim()) return true;
  if (g.installed && !g.iconUrl?.trim() && !iconEnrichmentAttempted.has(g.id)) {
    return true;
  }
  if (
    !g.description ||
    g.description.startsWith("Jeu détecté automatiquement") ||
    g.description.startsWith("Jeu importé depuis") ||
    g.description.startsWith("Jeu ajouté manuellement")
  ) {
    return true;
  }
  return false;
}

export const useAppStore = create<AppState>((set, get) => ({
  games: USE_MOCK_DEFAULTS ? INITIAL_GAMES : [],
  catalogCache: {},
  sources: INITIAL_SOURCES,
  sourcesReady: false,
  sourcesVersion: 0,
  downloads: USE_MOCK_DEFAULTS ? INITIAL_DOWNLOADS : [],
  speedHistory: USE_MOCK_DEFAULTS ? INITIAL_SPEED_HISTORY : [],
  debridAccounts: INITIAL_DEBRID_ACCOUNTS.map((a) =>
    USE_MOCK_DEFAULTS ? a : { ...a, apiKey: "", enabled: false, status: "disconnected", planLabel: "Non configuré" }
  ),
  settings: INITIAL_SETTINGS,
  runningGameId: null,
  launchError: null,

  initApp: async () => {
    if (!isTauri()) return;
    try {
      const boot = await dbLoadBootstrap<Game, DownloadTask, EngineSettings, DebridAccount>();
      if (!boot) return;

      const mergedSettings: EngineSettings = boot.settings
        ? {
            ...INITIAL_SETTINGS,
            ...boot.settings,
            fpsOverlay: {
              ...INITIAL_SETTINGS.fpsOverlay,
              ...(boot.settings.fpsOverlay ?? {}),
            },
            cloudSaves: {
              enabled: false,
              remoteName: "gmcl_cloud",
              rootFolder: "GmclSaves",
              useSystemRcloneConfig: false,
              autoBackupOnExit: true,
              maxSnapshotsPerGame: 5,
              deviceName: "",
              syncMode: "selected",
              selectedGameIds: [],
              ...(boot.settings.cloudSaves ?? {}),
            },
          }
        : get().settings;

      const mergedDebrid = INITIAL_DEBRID_ACCOUNTS.map((def) => {
        const saved = boot.debridAccounts.find((d) => d.id === def.id);
        return saved
          ? { ...def, ...saved }
          : { ...def, apiKey: "", enabled: false, status: "disconnected" as const, planLabel: "Non configuré" };
      });

      set({
        games: boot.games,
        downloads: boot.downloads,
        settings: mergedSettings,
        debridAccounts: mergedDebrid,
      });

      void setMinimizeToTray(mergedSettings.minimizeToTray);
      void nativeFpsUpdateConfig(mergedSettings.fpsOverlay);
      const missingIds = boot.games.filter(needsMetadataEnrichment).map((g) => g.id);
      if (missingIds.length > 0) {
        void get().enrichGamesMetadata(missingIds);
      }
    } catch {
      // Ignore bootstrap errors if DB is initializing
    }
  },

  getGameById: (gameId) => {
    if (!gameId) return undefined;
    const state = get();
    return state.games.find((g) => g.id === gameId) ?? state.catalogCache[gameId];
  },

  upsertCatalogGames: (items) => {
    const state = get();
    const nextCache = { ...state.catalogCache };
    const merged = items.map((remote) => {
      const normalizedTitle = remote.title.trim().toLowerCase();
      const existing = state.games.find(
        (local) =>
          local.id === remote.id ||
          (remote.steamAppId > 0 && local.steamAppId === remote.steamAppId) ||
          local.title.trim().toLowerCase() === normalizedTitle
      );
      if (existing) {
        const combined: Game = {
          ...existing,
          rating: existing.rating ?? remote.rating,
          isFree: existing.isFree ?? remote.isFree,
          storeUrl: existing.storeUrl ?? remote.storeUrl,
          coverUrl: existing.coverUrl || remote.coverUrl,
          heroUrl: existing.heroUrl || remote.heroUrl,
          genres: existing.genres.length > 0 ? existing.genres : remote.genres,
        };
        nextCache[combined.id] = combined;
        return combined;
      }
      const cached = nextCache[remote.id];
      const finalGame = cached
        ? {
            ...remote,
            favorite: cached.favorite,
            isFree: cached.isFree ?? remote.isFree,
            storeUrl: cached.storeUrl ?? remote.storeUrl,
            description: cached.description || remote.description,
            developer:
              cached.developer && cached.developer !== "Steam"
                ? cached.developer
                : remote.developer,
            genres: cached.genres.length > 0 ? cached.genres : remote.genres,
            releaseYear: cached.description ? cached.releaseYear : remote.releaseYear,
            heroUrl: cached.heroUrl || remote.heroUrl,
            screenshots: cached.screenshots ?? remote.screenshots,
            movies: cached.movies ?? remote.movies,
          }
        : remote;
      nextCache[finalGame.id] = finalGame;
      return finalGame;
    });
    set({ catalogCache: nextCache });
    return merged;
  },

  patchCatalogGame: (gameId, patch) =>
    set((state) => {
      const current = state.catalogCache[gameId];
      const nextCache = current
        ? {
            ...state.catalogCache,
            [gameId]: {
              ...current,
              ...Object.fromEntries(
                Object.entries(patch).filter(([, v]) => v !== undefined && v !== "")
              ),
            },
          }
        : state.catalogCache;

      const nextGames = state.games.map((g) =>
        g.id === gameId
          ? {
              ...g,
              ...Object.fromEntries(
                Object.entries(patch).filter(([, v]) => v !== undefined && v !== "")
              ),
            }
          : g
      );

      return { catalogCache: nextCache, games: nextGames };
    }),

  launchGame: (gameId) => {
    const game = get().getGameById(gameId);
    if (!game) return;
    if (isTauri()) {
      set({ runningGameId: gameId, launchError: null });
      void nativeLaunchGame({
        gameId,
        exePath: game.exePath,
        installPath: game.installPath,
        source: game.source,
        steamAppId: game.steamAppId > 0 ? game.steamAppId : undefined,
        launchUri: game.launchUri,
        title: game.title,
      }).catch((err: unknown) => {
        const msg =
          typeof err === "string"
            ? err
            : err instanceof Error
            ? err.message
            : "Impossible de lancer le jeu.";
        console.error("[Gmcl] launch_game failed:", err);
        set((s) => ({
          runningGameId: s.runningGameId === gameId ? null : s.runningGameId,
          launchError: `${game.title} — ${msg}`,
        }));
      });
      return;
    }
    set((state) => ({
      runningGameId: gameId,
      launchError: null,
      games: state.games.map((g) =>
        g.id === gameId
          ? {
              ...g,
              lastPlayed: new Date().toISOString(),
              playtimeMinutes: g.playtimeMinutes + 1,
            }
          : g
      ),
    }));
  },

  stopGame: () => {
    if (isTauri()) {
      void nativeStopGame().catch(() => {});
    }
    set({ runningGameId: null });
  },

  clearLaunchError: () => set({ launchError: null }),

  applyGameStopped: (payload) => {
    const prevState = get();
    const stoppedGame = prevState.games.find((g) => g.id === payload.gameId);
    const cloudCfg = prevState.settings.cloudSaves;

    set((state) => ({
      runningGameId: state.runningGameId === payload.gameId ? null : state.runningGameId,
      games: state.games.map((g) =>
        g.id === payload.gameId
          ? {
              ...g,
              playtimeMinutes: payload.playtimeMinutes,
              lastPlayed: payload.lastPlayed,
              weeklyActivity:
                payload.weeklyActivity.length > 0 ? payload.weeklyActivity : g.weeklyActivity,
            }
          : g
      ),
    }));

    // Auto-backup Cloud Save non bloquant à la fermeture du jeu (uniquement si le jeu est sélectionné)
    const isSelectedForCloud =
      cloudCfg?.syncMode === "all" ||
      (cloudCfg?.selectedGameIds ?? []).includes(payload.gameId);

    if (
      isTauri() &&
      stoppedGame &&
      cloudCfg?.enabled &&
      cloudCfg.autoBackupOnExit &&
      cloudCfg.remoteName &&
      isSelectedForCloud
    ) {
      void (async () => {
        try {
          let targetPath = stoppedGame.savePath;
          let sourceLabel = "Dossier personnalisé";
          if (!targetPath) {
            const detected = await nativeDetectGameSaves({
              title: stoppedGame.title,
              steamAppId: stoppedGame.steamAppId,
              developer: stoppedGame.developer,
              installPath: stoppedGame.installPath,
              customSavePath: stoppedGame.savePath,
            });
            const best = detected.find((d) => d.exists && d.fileCount > 0);
            if (!best) return;
            targetPath = best.path;
            sourceLabel = best.label;
          }
          await nativeCloudUploadGameSave({
            config: cloudCfg,
            gameId: stoppedGame.id,
            gameTitle: stoppedGame.title,
            localSavePath: targetPath,
            sourceLabel,
            force: false,
          });
        } catch {
          // Échec silencieux (journalisé côté Rust)
        }
      })();
    }
  },

  importScannedGames: (detected) => {
    let addedCount = 0;
    const newlyAdded: Game[] = [];
    set((state) => {
      const existingExes = new Set(
        state.games.map((g) => g.exePath?.toLowerCase()).filter(Boolean)
      );
      const existingTitles = new Set(
        state.games.map((g) => g.title.trim().toLowerCase())
      );

      for (const item of detected) {
        if (
          existingExes.has(item.exePath.toLowerCase()) ||
          existingTitles.has(item.title.trim().toLowerCase())
        ) {
          continue;
        }
        const source: GameSource = item.source ?? "local";
        const steamAppId = item.steamAppId ?? 0;
        const sourceLabels: Record<GameSource, string> = {
          steam: "Steam",
          gog: "GOG",
          epic: "Epic Games",
          riot: "Riot Games",
          ubisoft: "Ubisoft Connect",
          ea: "EA App",
          rockstar: "Rockstar Games",
          source: "Source externe",
          local: "Jeu local",
        };
        const coverUrl =
          steamAppId > 0
            ? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/library_600x900_2x.jpg`
            : "";
        const heroUrl =
          steamAppId > 0
            ? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/library_hero.jpg`
            : "";
        const game: Game = {
          id: steamAppId > 0 ? `steam-${steamAppId}` : `${source}-${Date.now()}-${addedCount}`,
          steamAppId,
          source,
          title: item.title,
          developer: sourceLabels[source],
          releaseYear: new Date().getFullYear(),
          genres: [source === "local" ? "Local" : sourceLabels[source]],
          description:
            source === "local"
              ? "Jeu détecté automatiquement sur le disque local."
              : `Jeu importé depuis ${sourceLabels[source]}.`,
          coverUrl,
          heroUrl,
          installed: true,
          favorite: false,
          installPath: item.installPath,
          exePath: item.exePath,
          launchUri: item.launchUri,
          diskSizeBytes: item.diskSizeBytes,
          playtimeMinutes: 0,
          weeklyActivity: [
            { day: "Lun", minutes: 0 },
            { day: "Mar", minutes: 0 },
            { day: "Mer", minutes: 0 },
            { day: "Jeu", minutes: 0 },
            { day: "Ven", minutes: 0 },
            { day: "Sam", minutes: 0 },
            { day: "Dim", minutes: 0 },
          ],
          releases: [],
        };
        newlyAdded.push(game);
        addedCount++;
      }

      if (newlyAdded.length === 0) return state;
      return { games: [...newlyAdded, ...state.games] };
    });

    for (const g of newlyAdded) {
      void dbUpsertGame(g);
    }
    if (newlyAdded.length > 0) {
      void get().enrichGamesMetadata(newlyAdded.map((g) => g.id));
    }
    return addedCount;
  },

  toggleFavorite: (gameId) => {
    let persisted: Game | undefined;
    set((state) => {
      const existsInLibrary = state.games.some((g) => g.id === gameId);
      if (existsInLibrary) {
        const games = state.games.map((g) => {
          if (g.id !== gameId) return g;
          persisted = { ...g, favorite: !g.favorite };
          return persisted;
        });
        return {
          games,
          catalogCache: state.catalogCache[gameId]
            ? {
                ...state.catalogCache,
                [gameId]: {
                  ...state.catalogCache[gameId],
                  favorite: !state.catalogCache[gameId].favorite,
                },
              }
            : state.catalogCache,
        };
      }
      const cached = state.catalogCache[gameId];
      if (!cached) return state;
      const updated = { ...cached, favorite: !cached.favorite };
      persisted = updated;
      return {
        games: [updated, ...state.games],
        catalogCache: { ...state.catalogCache, [gameId]: updated },
      };
    });
    if (persisted) void dbUpsertGame(persisted);
  },

  addLocalGame: ({ title, exePath, diskSizeGb, source = "local" }) => {
    let created: Game | undefined;
    set((state) => {
      const id = `local-${Date.now()}`;
      const folder = exePath.replace(/[\\/][^\\/]+$/, "") || `${state.settings.defaultDownloadDir}\\${title}`;
      const newGame: Game = {
        id,
        steamAppId: 0,
        source,
        title,
        developer: "Jeu local",
        releaseYear: new Date().getFullYear(),
        genres: ["Local"],
        description: "Jeu ajouté manuellement depuis le disque local.",
        coverUrl: "",
        heroUrl: "",
        installed: true,
        favorite: false,
        installPath: folder,
        exePath,
        diskSizeBytes: diskSizeGb * 1024 ** 3,
        playtimeMinutes: 0,
        weeklyActivity: [
          { day: "Lun", minutes: 0 },
          { day: "Mar", minutes: 0 },
          { day: "Mer", minutes: 0 },
          { day: "Jeu", minutes: 0 },
          { day: "Ven", minutes: 0 },
          { day: "Sam", minutes: 0 },
          { day: "Dim", minutes: 0 },
        ],
        releases: [],
      };
      created = newGame;
      return { games: [newGame, ...state.games] };
    });
    if (created) {
      void dbUpsertGame(created);
      void get().enrichGamesMetadata([created.id]);
    }
  },

  removeGame: async (gameId, options) => {
    const deleteFiles = Boolean(options?.deleteFiles);
    const target = get().games.find((g) => g.id === gameId);
    if (!target) return;

    if (isTauri()) {
      await nativeUninstallGame(gameId, target.installPath, deleteFiles);
    }

    set((state) => ({
      games: state.games.filter((g) => g.id !== gameId),
      runningGameId: state.runningGameId === gameId ? null : state.runningGameId,
    }));
    await dbDeleteGame(gameId);
  },

  setGameLocation: (game, { installPath, exePath }) => {
    let persisted: Game | undefined;
    set((state) => {
      const cleanInstall = installPath.trim();
      const cleanExe = exePath?.trim() || undefined;
      const derivedFolder =
        cleanInstall ||
        (cleanExe ? cleanExe.replace(/[\\/][^\\/]+$/, "") : "");
      if (!derivedFolder && !cleanExe) return state;

      const updated: Game = {
        ...game,
        installed: true,
        installPath: derivedFolder || game.installPath,
        exePath: cleanExe || game.exePath,
        weeklyActivity:
          game.weeklyActivity.length > 0
            ? game.weeklyActivity
            : [
                { day: "Lun", minutes: 0 },
                { day: "Mar", minutes: 0 },
                { day: "Mer", minutes: 0 },
                { day: "Jeu", minutes: 0 },
                { day: "Ven", minutes: 0 },
                { day: "Sam", minutes: 0 },
                { day: "Dim", minutes: 0 },
              ],
      };
      persisted = updated;

      const existsInLibrary = state.games.some((g) => g.id === game.id);
      return {
        games: existsInLibrary
          ? state.games.map((g) => (g.id === game.id ? updated : g))
          : [updated, ...state.games],
        catalogCache: {
          ...state.catalogCache,
          [game.id]: updated,
        },
      };
    });
    if (persisted) void dbUpsertGame(persisted);
  },

  setGameSavePath: (gameId, savePath) => {
    let persisted: Game | undefined;
    const clean = savePath?.trim() || undefined;
    set((state) => {
      const updatedGames = state.games.map((g) => {
        if (g.id !== gameId) return g;
        const next = { ...g, savePath: clean };
        persisted = next;
        return next;
      });
      const cached = state.catalogCache[gameId];
      const nextCache = cached
        ? { ...state.catalogCache, [gameId]: { ...cached, savePath: clean } }
        : state.catalogCache;
      return {
        games: updatedGames,
        catalogCache: nextCache,
      };
    });
    if (persisted) void dbUpsertGame(persisted);
  },

  startDownload: (game, release, options) => {
    const { debridAccounts, settings } = get();
    const activeDebrid = debridAccounts.find((d) => d.enabled && d.status === "connected");
    const chosenProtocol = options?.protocol ?? release.protocol;
    const chosenUri = options?.uri ?? release.uri;
    const useDebrid =
      chosenProtocol === "debrid" ||
      (chosenProtocol === "torrent" && Boolean(release.cachedDebrid) && Boolean(activeDebrid) && !options?.protocol);

    const effectiveProtocol: ReleaseProtocol = useDebrid ? "debrid" : chosenProtocol;
    const engine: DownloadTask["engine"] = useDebrid
      ? activeDebrid?.id === "realdebrid"
        ? "aria2c (Real-Debrid)"
        : "aria2c (TorBox)"
      : effectiveProtocol === "ddl"
        ? "aria2c (DDL)"
        : "librqbit (P2P)";

    const safeTotalBytes =
      release.fileSizeBytes > 0 ? release.fileSizeBytes : 12 * 1024 ** 3;

    if (isTauri()) {
      void nativeDownloadStart<DownloadTask>({
        gameId: game.id,
        gameTitle: game.title,
        coverUrl: game.coverUrl,
        releaseTitle: release.title,
        sourceName: release.sourceName,
        uri: chosenUri,
        protocol: effectiveProtocol,
        totalBytes: safeTotalBytes,
        destinationDir: settings.defaultDownloadDir,
        debridProviderId: useDebrid ? activeDebrid?.id ?? null : null,
        debridApiKey: useDebrid ? activeDebrid?.apiKey ?? null : null,
        aria2Connections: settings.aria2Connections,
        speedLimitMbps: settings.speedLimitMbps,
        autoExtract: settings.autoExtract,
        deleteArchiveAfterExtract: settings.deleteArchiveAfterExtract,
      }).then((nativeTask) => {
        set((state) => {
          // Ne pas écraser une mise à jour déjà reçue via gmcl://downloads-tick (ex: erreur rapide ou progression)
          if (state.downloads.some((d) => d.id === nativeTask.id)) {
            return state;
          }
          return {
            downloads: [
              nativeTask,
              ...state.downloads.filter((d) => d.gameId !== game.id),
            ],
          };
        });
        void dbSaveDownloads(get().downloads);
      }).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        const failedTask: DownloadTask = {
          id: `dl-${Date.now()}`,
          gameId: game.id,
          gameTitle: game.title,
          coverUrl: game.coverUrl,
          releaseTitle: `${release.title} · [Erreur: ${msg}]`,
          sourceName: release.sourceName,
          uri: chosenUri,
          engine,
          protocol: effectiveProtocol,
          status: "error",
          totalBytes: safeTotalBytes,
          downloadedBytes: 0,
          speedBytesPerSec: 0,
          etaSeconds: 0,
          extractProgress: 0,
          connections: 0,
          destinationPath: settings.defaultDownloadDir,
          startedAt: new Date().toISOString(),
        };
        set((state) => ({
          downloads: [
            failedTask,
            ...state.downloads.filter((d) => d.gameId !== game.id),
          ],
        }));
      });
      return;
    }

    const initialSpeed = useDebrid
      ? 118 * 1024 * 1024
      : effectiveProtocol === "ddl"
        ? 72 * 1024 * 1024
        : 48 * 1024 * 1024;

    const task: DownloadTask = {
      id: `dl-${Date.now()}`,
      gameId: game.id,
      gameTitle: game.title,
      coverUrl: game.coverUrl,
      releaseTitle: release.title,
      sourceName: release.sourceName,
      uri: chosenUri,
      engine,
      protocol: effectiveProtocol,
      status: "downloading",
      totalBytes: safeTotalBytes,
      downloadedBytes: 0,
      speedBytesPerSec: initialSpeed,
      etaSeconds: Math.max(1, Math.round(safeTotalBytes / initialSpeed)),
      extractProgress: 0,
      connections: useDebrid || effectiveProtocol === "ddl" ? settings.aria2Connections : 24,
      destinationPath: `${settings.defaultDownloadDir}\\${game.title.replace(/[:*?"<>|]/g, "")}`,
      startedAt: new Date().toISOString(),
    };

    set((state) => ({
      downloads: [task, ...state.downloads.filter((d) => d.gameId !== game.id)],
    }));
  },

  togglePauseDownload: (downloadId) => {
    if (isTauri()) {
      void nativeDownloadTogglePause(downloadId);
      return;
    }
    set((state) => ({
      downloads: state.downloads.map((d) => {
        if (d.id !== downloadId) return d;
        if (d.status === "downloading") {
          return { ...d, status: "paused", speedBytesPerSec: 0, connections: 0 };
        }
        if (d.status === "paused" || d.status === "queued") {
          return {
            ...d,
            status: "downloading",
            speedBytesPerSec: 108 * 1024 * 1024,
            connections: state.settings.aria2Connections,
          };
        }
        return d;
      }),
    }));
  },

  cancelDownload: (downloadId) => {
    if (isTauri()) {
      void nativeDownloadCancel(downloadId);
    }
    let nextDownloads: DownloadTask[] = [];
    set((state) => {
      nextDownloads = state.downloads.filter((d) => d.id !== downloadId);
      return { downloads: nextDownloads };
    });
    void dbSaveDownloads(nextDownloads);
  },

  applyNativeDownloadsTick: ({ downloads, totalSpeedMbps }) => {
    const now = new Date();
    const label = `${String(now.getMinutes()).padStart(2, "0")}:${String(
      now.getSeconds()
    ).padStart(2, "0")}`;
    set((state) => ({
      downloads,
      speedHistory: [
        ...state.speedHistory.slice(-23),
        { time: label, mbps: totalSpeedMbps },
      ],
    }));
  },

  applyNativeDownloadCompleted: ({
    gameId,
    installPath,
    exePath,
    diskSizeBytes,
    sourceName,
  }) => {
    let persistedGame: Game | undefined;
    set((state) => {
      const exists = state.games.some((g) => g.id === gameId);
      if (exists) {
        const games = state.games.map((g) => {
          if (g.id !== gameId) return g;
          persistedGame = {
            ...g,
            installed: true,
            installPath,
            exePath: exePath || g.exePath,
            diskSizeBytes: diskSizeBytes || g.diskSizeBytes,
            source: g.source ?? "source",
            sourceName: g.sourceName ?? sourceName,
          };
          return persistedGame;
        });
        return { games };
      }
      const cached = state.catalogCache[gameId];
      if (!cached) return state;
      persistedGame = {
        ...cached,
        installed: true,
        installPath,
        exePath: exePath || undefined,
        diskSizeBytes,
        source: "source",
        sourceName,
      };
      return {
        games: [persistedGame, ...state.games],
        catalogCache: { ...state.catalogCache, [gameId]: persistedGame },
      };
    });
    if (persistedGame) void dbUpsertGame(persistedGame);
    void dbSaveDownloads(get().downloads);
  },

  tickDownloads: () => {
    const { downloads, settings } = get();
    const hasActive = downloads.some((d) => d.status === "downloading" || d.status === "extracting");
    if (!hasActive) return;

    let totalSpeedBytes = 0;
    const completedGameIds: {
      gameId: string;
      path: string;
      size: number;
      sourceName: string;
    }[] = [];

    const nextDownloads = downloads.map((d) => {
      if (d.status === "downloading") {
        const capBytes =
          settings.speedLimitMbps > 0
            ? settings.speedLimitMbps * 1024 * 1024
            : d.protocol === "debrid"
              ? 135 * 1024 * 1024
              : 72 * 1024 * 1024;
        const jitter = (Math.random() - 0.45) * 18 * 1024 * 1024;
        const speed = Math.max(12 * 1024 * 1024, Math.min(capBytes, (d.speedBytesPerSec || capBytes * 0.8) + jitter));
        const delta = speed * 0.5; // 2 Hz tick
        const downloaded = Math.min(d.totalBytes, d.downloadedBytes + delta);
        totalSpeedBytes += speed;

        if (downloaded >= d.totalBytes) {
          if (settings.autoExtract) {
            return {
              ...d,
              downloadedBytes: d.totalBytes,
              speedBytesPerSec: 0,
              etaSeconds: 0,
              status: "extracting" as const,
              extractProgress: 8,
            };
          }
          completedGameIds.push({
            gameId: d.gameId,
            path: d.destinationPath,
            size: d.totalBytes,
            sourceName: d.sourceName,
          });
          return {
            ...d,
            downloadedBytes: d.totalBytes,
            speedBytesPerSec: 0,
            etaSeconds: 0,
            status: "completed" as const,
          };
        }

        return {
          ...d,
          downloadedBytes: downloaded,
          speedBytesPerSec: speed,
          etaSeconds: Math.round((d.totalBytes - downloaded) / speed),
        };
      }

      if (d.status === "extracting") {
        const nextExtract = Math.min(100, d.extractProgress + 12);
        if (nextExtract >= 100) {
          completedGameIds.push({
            gameId: d.gameId,
            path: d.destinationPath,
            size: d.totalBytes,
            sourceName: d.sourceName,
          });
          return { ...d, extractProgress: 100, status: "completed" as const };
        }
        return { ...d, extractProgress: nextExtract };
      }

      return d;
    });

    const nowLabel = new Date().toLocaleTimeString("fr-FR", {
      minute: "2-digit",
      second: "2-digit",
    });

    set((state) => {
      let nextGames = state.games;
      if (completedGameIds.length > 0) {
        const updatedIds = new Set<string>();
        nextGames = state.games.map((g) => {
          const hit = completedGameIds.find((c) => c.gameId === g.id);
          if (!hit) return g;
          updatedIds.add(g.id);
          return {
            ...g,
            source: "source" as const,
            sourceName: hit.sourceName,
            installed: true,
            installPath: hit.path,
            exePath: `${hit.path}\\game.exe`,
            diskSizeBytes: hit.size,
          };
        });

        for (const hit of completedGameIds) {
          if (updatedIds.has(hit.gameId)) continue;
          const cached = state.catalogCache[hit.gameId];
          if (cached) {
            nextGames = [
              {
                ...cached,
                source: "source" as const,
                sourceName: hit.sourceName,
                installed: true,
                installPath: hit.path,
                exePath: `${hit.path}\\game.exe`,
                diskSizeBytes: hit.size,
              },
              ...nextGames,
            ];
          }
        }
      }

      return {
        downloads: nextDownloads,
        speedHistory: [
          ...state.speedHistory.slice(-29),
          {
            time: nowLabel,
            mbps: Number((totalSpeedBytes / (1024 * 1024)).toFixed(1)),
          },
        ],
        games: nextGames,
      };
    });
  },

  initSources: async () => {
    if (get().sourcesReady) return;
    try {
      const { sources } = await hydrateSourcesFromDb(INITIAL_SOURCES);
      set((state) => ({
        sources,
        sourcesReady: true,
        sourcesVersion: state.sourcesVersion + 1,
      }));

      // Auto-sync les sources actives jamais synchronisées ou périmées (> 24h)
      const now = Date.now();
      const stale = sources.filter((s) => {
        if (!s.enabled) return false;
        const last = new Date(s.lastSyncedAt).getTime();
        return s.entriesCount === 0 || Number.isNaN(last) || now - last > STALE_SOURCE_MS;
      });
      for (const s of stale) {
        void get().syncSource(s.id, false);
      }
    } catch {
      set({ sourcesReady: true });
    }
  },

  toggleSource: (sourceId) => {
    let updated: DownloadSource | undefined;
    set((state) => ({
      sources: state.sources.map((s) => {
        if (s.id !== sourceId) return s;
        updated = { ...s, enabled: !s.enabled };
        return updated;
      }),
      sourcesVersion: state.sourcesVersion + 1,
    }));
    if (updated) {
      void persistSourceMeta(updated);
      if (updated.enabled && updated.entriesCount === 0) {
        void get().syncSource(updated.id, false);
      }
    }
  },

  addSource: async (name, url, meta) => {
    const cleanUrl = url.trim();
    const existing = get().sources.find(
      (s) => s.url.toLowerCase() === cleanUrl.toLowerCase()
    );
    if (existing) {
      if (!existing.enabled) get().toggleSource(existing.id);
      await get().syncSource(existing.id, true);
      return;
    }

    const newSource: DownloadSource = {
      id: meta?.id ?? `src-${Date.now()}`,
      name: name.trim() || "Source Hydra",
      url: cleanUrl,
      enabled: true,
      entriesCount: 0,
      lastSyncedAt: new Date(0).toISOString(),
      status: "syncing",
      syncProgress: 0,
      category: meta?.category ?? "custom",
      protocols: meta?.protocols,
    };

    set((state) => ({
      sources: [newSource, ...state.sources],
      sourcesVersion: state.sourcesVersion + 1,
    }));
    await persistSourceMeta(newSource);
    await get().syncSource(newSource.id, true);
  },

  removeSource: (sourceId) => {
    set((state) => ({
      sources: state.sources.filter((s) => s.id !== sourceId),
      sourcesVersion: state.sourcesVersion + 1,
    }));
    void deleteIndexedSource(sourceId);
  },

  syncSource: async (sourceId, force = false) => {
    const target = get().sources.find((s) => s.id === sourceId);
    if (!target) return;

    set((state) => ({
      sources: state.sources.map((s) =>
        s.id === sourceId
          ? { ...s, status: "syncing", errorMessage: undefined, syncProgress: 5 }
          : s
      ),
    }));

    try {
      const synced = await syncHydraSource(target, {
        force,
        onProgress: (pct) => {
          set((state) => ({
            sources: state.sources.map((s) =>
              s.id === sourceId ? { ...s, syncProgress: pct } : s
            ),
          }));
        },
      });

      set((state) => ({
        sources: state.sources.map((s) =>
          s.id === sourceId ? { ...synced, syncProgress: undefined } : s
        ),
        sourcesVersion: state.sourcesVersion + 1,
      }));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Échec de la synchronisation JSON";
      const failedSource: DownloadSource = {
        ...target,
        status: "error",
        errorMessage: msg,
        syncProgress: undefined,
      };
      void persistSourceMeta(failedSource);
      set((state) => ({
        sources: state.sources.map((s) =>
          s.id === sourceId ? failedSource : s
        ),
      }));
    }
  },

  syncAllSources: async (force = false) => {
    const active = get().sources.filter((s) => s.enabled);
    await Promise.allSettled(active.map((s) => get().syncSource(s.id, force)));
  },

  importSources: async (items) => {
    let added = 0;
    for (const item of items) {
      if (!item?.url || typeof item.url !== "string") continue;
      const cleanUrl = item.url.trim();
      if (!/^https?:\/\//i.test(cleanUrl)) continue;
      const exists = get().sources.some(
        (s) => s.url.toLowerCase() === cleanUrl.toLowerCase()
      );
      if (exists) continue;
      added++;
      void get().addSource(item.name || "Source importée", cleanUrl);
    }
    return added;
  },

  updateDebrid: (id, patch) => {
    let updatedAccount: DebridAccount | undefined;
    set((state) => {
      const debridAccounts = state.debridAccounts.map((acc) => {
        if (acc.id !== id) return acc;
        updatedAccount = { ...acc, ...patch };
        return updatedAccount;
      });
      return { debridAccounts };
    });
    if (updatedAccount) {
      void dbSaveDebridAccount(updatedAccount);
    }
  },

  updateSettings: (patch) => {
    let nextSettings: EngineSettings | undefined;
    set((state) => {
      nextSettings = { ...state.settings, ...patch };
      return { settings: nextSettings };
    });
    if (nextSettings) {
      void dbSaveSettings(nextSettings);
      if (patch.minimizeToTray !== undefined) {
        void setMinimizeToTray(nextSettings.minimizeToTray);
      }
      if (patch.fpsOverlay !== undefined) {
        void nativeFpsUpdateConfig(nextSettings.fpsOverlay);
      }
    }
  },

  enrichGamesMetadata: async (gameIds) => {
    const state = get();
    const targets = state.games.filter((g) => {
      if (enrichmentInFlight.has(g.id)) return false;
      if (gameIds && !gameIds.includes(g.id)) return false;
      return needsMetadataEnrichment(g);
    });
    if (targets.length === 0) return;

    for (const target of targets) {
      enrichmentInFlight.add(target.id);
      iconEnrichmentAttempted.add(target.id);
      try {
        const currentSettings = get().settings;
        const patch = await resolveMetadataForTitle(
          target.title,
          target.source,
          target.steamAppId > 0 ? target.steamAppId : undefined,
          undefined,
          {
            proxyUrl: currentSettings.sgdbProxyUrl,
            animated: currentSettings.sgdbPreferAnimated,
          }
        );
        if (!patch) continue;

        let persisted: Game | undefined;
        set((curr) => ({
          games: curr.games.map((g) => {
            if (g.id !== target.id) return g;
            const merged: Game = {
              ...g,
              coverUrl: patch.coverUrl || g.coverUrl,
              heroUrl: patch.heroUrl || g.heroUrl,
              logoUrl: patch.logoUrl || g.logoUrl,
              iconUrl: patch.iconUrl || g.iconUrl,
              sgdbGameId: patch.sgdbGameId ?? g.sgdbGameId,
              developer: patch.developer || g.developer,
              releaseYear: patch.releaseYear || g.releaseYear,
              genres: patch.genres?.length ? patch.genres : g.genres,
              description: patch.description || g.description,
              rating: patch.rating ?? g.rating,
              isFree: patch.isFree ?? g.isFree,
              storeUrl: patch.storeUrl ?? g.storeUrl,
              steamAppId: patch.steamAppId || g.steamAppId,
              screenshots: patch.screenshots?.length ? patch.screenshots : g.screenshots,
              movies: patch.movies?.length ? patch.movies : g.movies,
            };
            persisted = merged;
            return merged;
          }),
        }));

        if (persisted) {
          void dbUpsertGame(persisted);
        }
      } catch {
        // Ignore network errors for individual game enrichment
      } finally {
        enrichmentInFlight.delete(target.id);
      }
    }
  },

  setDevMockGames: (mode) => {
    set({
      games: mode === "empty" ? [] : INITIAL_GAMES,
      runningGameId: null,
    });
  },

  updateGameArtwork: (gameId, artwork) => {
    let persisted: Game | undefined;
    set((state) => {
      const nextGames = state.games.map((g) => {
        if (g.id !== gameId) return g;
        const merged: Game = {
          ...g,
          ...(artwork.coverUrl !== undefined ? { coverUrl: artwork.coverUrl } : {}),
          ...(artwork.heroUrl !== undefined ? { heroUrl: artwork.heroUrl } : {}),
          ...(artwork.logoUrl !== undefined ? { logoUrl: artwork.logoUrl } : {}),
          ...(artwork.iconUrl !== undefined ? { iconUrl: artwork.iconUrl } : {}),
          ...(artwork.sgdbGameId !== undefined ? { sgdbGameId: artwork.sgdbGameId } : {}),
        };
        persisted = merged;
        return merged;
      });
      const cached = state.catalogCache[gameId];
      const nextCache = cached
        ? {
            ...state.catalogCache,
            [gameId]: {
              ...cached,
              ...(artwork.coverUrl !== undefined ? { coverUrl: artwork.coverUrl } : {}),
              ...(artwork.heroUrl !== undefined ? { heroUrl: artwork.heroUrl } : {}),
              ...(artwork.logoUrl !== undefined ? { logoUrl: artwork.logoUrl } : {}),
              ...(artwork.iconUrl !== undefined ? { iconUrl: artwork.iconUrl } : {}),
              ...(artwork.sgdbGameId !== undefined ? { sgdbGameId: artwork.sgdbGameId } : {}),
            },
          }
        : state.catalogCache;
      return { games: nextGames, catalogCache: nextCache };
    });
    if (persisted) {
      void dbUpsertGame(persisted);
    }
  },
}));
