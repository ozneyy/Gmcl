import { useEffect, useMemo, useState } from "react";
import { Button, Card, CardBody, Chip, Divider, Progress, Tooltip } from "@heroui/react";
import {
  ArrowRight,
  Clock,
  Compass,
  Database,
  DownloadSimple,
  Fire,
  HardDrive,
  Pause,
  Play,
  Stop,
} from "@phosphor-icons/react";
import { SourceBadge } from "@/components/ui/SourceBadge";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { useTranslation } from "@/lib/i18n";
import { nativeGetDiskSpace, type DiskSpaceInfo } from "@/services/tauriBridge";
import { resolveGameHeroUrl } from "@/services/catalogApi";
import {
  formatBytes,
  formatDownloadEngine,
  formatEta,
  formatPlaytime,
  formatRelativeDate,
  formatSpeed,
} from "@/lib/format";

export function HomeHeroSection() {
  const { t, locale } = useTranslation();
  const {
    games,
    downloads,
    sources,
    settings,
    launchGame,
    stopGame,
    runningGameId,
    togglePauseDownload,
  } = useAppStore();
  const { openGame, navigate } = useUiStore();
  const [diskInfo, setDiskInfo] = useState<DiskSpaceInfo | null>(null);

  const accentIconClass = "accent-icon";

  const { heroGame, isRunning } = useMemo(() => {
    if (runningGameId) {
      const running = games.find((g) => g.id === runningGameId);
      if (running) return { heroGame: running, isRunning: true };
    }
    const installed = games
      .filter((g) => g.installed)
      .sort((a, b) => (b.lastPlayed ?? "").localeCompare(a.lastPlayed ?? ""));
    return { heroGame: installed[0] ?? games[0] ?? null, isRunning: false };
  }, [games, runningGameId]);

  const { primaryDownload, queuedDownloads } = useMemo(() => {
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

    const queued = downloads.filter((d) => d.status === "queued");
    return {
      primaryDownload: active[0] ?? null,
      queuedDownloads: [...active.slice(1), ...queued],
    };
  }, [downloads]);

  const idleSummary = useMemo(() => {
    const enabledSources = sources.filter((s) => s.enabled);
    const totalEntries = enabledSources.reduce((acc, s) => acc + s.entriesCount, 0);
    const totalDiskBytes = games.reduce(
      (acc, g) => acc + (g.installed ? g.diskSizeBytes ?? 0 : 0),
      0
    );
    const installedCount = games.filter((g) => g.installed).length;
    return {
      enabledSourcesCount: enabledSources.length,
      totalEntries,
      totalDiskBytes,
      installedCount,
    };
  }, [sources, games]);

  useEffect(() => {
    let cancelled = false;
    const targetDir = settings.defaultDownloadDir;
    void nativeGetDiskSpace(targetDir).then((info) => {
      if (!cancelled) {
        setDiskInfo(info);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [settings.defaultDownloadDir, idleSummary.installedCount]);

  const storageStats = useMemo(() => {
    const gamesBytes = idleSummary.totalDiskBytes;
    if (!diskInfo || diskInfo.totalBytes <= 0) {
      return {
        hasDisk: false,
        gamesBytes,
        otherBytes: 0,
        freeBytes: 0,
        totalBytes: 0,
        gamesPct: 0,
        otherPct: 0,
        freePct: 0,
        usedPct: 0,
      };
    }

    const totalBytes = diskInfo.totalBytes;
    const freeBytes = Math.max(0, Math.min(diskInfo.freeBytes, totalBytes));
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const gamesOnDisk = Math.min(gamesBytes, usedBytes);
    const otherBytes = Math.max(0, usedBytes - gamesOnDisk);

    const gamesPct = (gamesOnDisk / totalBytes) * 100;
    const otherPct = (otherBytes / totalBytes) * 100;
    const freePct = Math.round((freeBytes / totalBytes) * 100);
    const usedPct = Math.round((usedBytes / totalBytes) * 100);

    return {
      hasDisk: true,
      gamesBytes,
      otherBytes,
      freeBytes,
      totalBytes,
      gamesPct,
      otherPct,
      freePct,
      usedPct,
    };
  }, [diskInfo, idleSummary.totalDiskBytes]);

  const dlProgress = primaryDownload
    ? primaryDownload.status === "extracting"
      ? primaryDownload.extractProgress
      : primaryDownload.totalBytes > 0
      ? Math.round(
          (primaryDownload.downloadedBytes / primaryDownload.totalBytes) * 100
        )
      : 0
    : 0;

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Hero : Continuer à jouer / Session en cours */}
      {heroGame && (
        <div className="surface-card relative overflow-hidden min-h-[250px] lg:col-span-8 flex items-end">
          {resolveGameHeroUrl(heroGame) && (
            <img
              src={resolveGameHeroUrl(heroGame)}
              alt={heroGame.title}
              className="absolute inset-0 w-full h-full object-cover object-[center_25%] opacity-70"
            />
          )}
          <div className="hero-vignette absolute inset-0" />

          <div className="relative z-10 w-full p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2 max-w-xl min-w-0">
              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`inline-flex items-center gap-1.5 font-semibold tracking-tight ${
                    isRunning ? "text-success" : "text-foreground/95"
                  }`}
                >
                  {isRunning ? (
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-60" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-success" />
                    </span>
                  ) : (
                    <Fire
                      weight="fill"
                      size="1.15em"
                      className={`${accentIconClass} shrink-0 drop-shadow-[0_1px_6px_rgba(0,0,0,0.6)]`}
                    />
                  )}
                  <span>
                    {isRunning
                      ? t("home.hero.inSession")
                      : t("home.hero.continuePlaying")}
                  </span>
                </span>
                <span className="text-default-400/50 select-none">•</span>
                <span className="text-default-500">
                  {isRunning
                    ? t("home.hero.activeSession")
                    : formatRelativeDate(heroGame.lastPlayed, locale)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground truncate">
                  {heroGame.title}
                </h1>
                <SourceBadge game={heroGame} size="sm" surface="cover" />
              </div>

              <p className="text-xs sm:text-sm text-default-500 line-clamp-2">
                {heroGame.description}
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-default-500">
                <span className="flex items-center gap-1.5 font-mono tabular-nums">
                  <Clock weight="fill" size="1.1em" className={accentIconClass} />
                  {formatPlaytime(heroGame.playtimeMinutes, locale)}
                </span>
                {heroGame.diskSizeBytes && (
                  <span className="flex items-center gap-1.5 font-mono tabular-nums">
                    <HardDrive
                      weight="fill"
                      size="1.1em"
                      className={accentIconClass}
                    />
                    {formatBytes(heroGame.diskSizeBytes, locale)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isRunning ? (
                <Button
                  color="danger"
                  variant="flat"
                  className="font-semibold px-4"
                  startContent={<Stop weight="fill" size="1.1em" />}
                  onPress={() => stopGame()}
                >
                  {t("common.stop")}
                </Button>
              ) : (
                <Button
                  color="primary"
                  className="font-semibold px-5"
                  startContent={
                    <Play
                      weight="fill"
                      size="1.15em"
                      className="text-primary-foreground"
                    />
                  }
                  onPress={() => launchGame(heroGame.id)}
                >
                  {t("common.play")}
                </Button>
              )}
              <Button
                variant="flat"
                className="bg-content2/80 backdrop-blur-md font-medium"
                onPress={() => openGame(heroGame.id)}
              >
                {t("home.hero.gameDetails")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Cockpit latéral : Téléchargement actif & File (ou Résumé système si inactif) */}
      <Card shadow="none" className="surface-card lg:col-span-4">
        <CardBody className="p-4 flex flex-col justify-between gap-4 h-full">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <DownloadSimple
                weight="fill"
                size="1.2em"
                className={accentIconClass}
              />
              <span className="text-sm font-semibold truncate">
                {primaryDownload ? t("home.hero.activeDownload") : t("home.hero.queueAndSources")}
              </span>
            </div>
            <Button
              size="sm"
              variant="light"
              className="h-7 px-2 text-xs text-default-500 hover:text-foreground shrink-0"
              endContent={
                <ArrowRight
                  weight="fill"
                  size="0.95em"
                  className={accentIconClass}
                />
              }
              onPress={() => navigate("downloads")}
            >
              {t("home.hero.queue")}
            </Button>
          </div>

          {primaryDownload ? (
            <div className="flex flex-col justify-between gap-3.5 flex-1">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => openGame(primaryDownload.gameId)}
                  className="shrink-0 rounded-lg overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <img
                    src={primaryDownload.coverUrl}
                    alt={primaryDownload.gameTitle}
                    className="w-12 h-[68px] object-cover bg-content2"
                  />
                </button>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => openGame(primaryDownload.gameId)}
                    className="text-sm font-semibold truncate block text-left w-full hover:text-primary transition-colors"
                  >
                    {primaryDownload.gameTitle}
                  </button>
                  <div className="text-[11px] text-default-500 truncate">
                    {formatDownloadEngine(primaryDownload.engine)} · {primaryDownload.sourceName}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-primary pt-0.5">
                    {primaryDownload.status === "extracting"
                      ? t("home.hero.extracting", { progress: primaryDownload.extractProgress })
                      : primaryDownload.status === "paused"
                      ? t("sidebar.paused")
                      : `${formatSpeed(primaryDownload.speedBytesPerSec, locale)} · ETA ${formatEta(
                          primaryDownload.etaSeconds
                        )}`}
                  </div>
                </div>

                {primaryDownload.status !== "extracting" && (
                  <Button
                    isIconOnly
                    size="sm"
                    variant="flat"
                    aria-label={
                      primaryDownload.status === "paused"
                        ? t("home.hero.resumeDownload")
                        : t("home.hero.pauseDownload")
                    }
                    className="bg-content2/80 shrink-0"
                    onPress={() => togglePauseDownload(primaryDownload.id)}
                  >
                    {primaryDownload.status === "paused" ? (
                      <Play weight="fill" size="1.05em" className={accentIconClass} />
                    ) : (
                      <Pause weight="fill" size="1.05em" />
                    )}
                  </Button>
                )}
              </div>

              <div className="space-y-1.5">
                <Progress
                  size="sm"
                  aria-label={t("sidebar.downloadProgress")}
                  color={
                    primaryDownload.status === "extracting"
                      ? "success"
                      : primaryDownload.status === "paused"
                      ? "warning"
                      : "primary"
                  }
                  value={dlProgress}
                />
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-default-500">
                  <span>
                    {formatBytes(primaryDownload.downloadedBytes, locale)} /{" "}
                    {formatBytes(primaryDownload.totalBytes, locale)}
                  </span>
                  <span>
                    {dlProgress}% · {primaryDownload.connections} conn.
                  </span>
                </div>
              </div>

              {queuedDownloads.length > 0 && (
                <div className="surface-subcard rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-default-500 truncate">
                    {t("home.hero.next")}{" "}
                    <span className="text-foreground font-medium">
                      {queuedDownloads[0].gameTitle}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-default-400 shrink-0">
                    +{queuedDownloads.length}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col justify-between gap-2.5 flex-1">
              <div className="surface-subcard rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <HardDrive
                      weight="fill"
                      size="1em"
                      className={`${accentIconClass} shrink-0`}
                    />
                    <span className="text-xs font-medium text-foreground truncate">
                      {t("home.hero.gameStorage")}
                    </span>
                  </div>

                  {storageStats.hasDisk ? (
                    <Chip
                      size="sm"
                      variant="flat"
                      color="default"
                      classNames={{
                        base: "h-5 px-1.5 shrink-0 bg-content2/80",
                        content:
                          "text-[11px] font-mono tabular-nums text-default-600 px-1",
                      }}
                    >
                      {t("home.hero.freeSpace", {
                        size: formatBytes(storageStats.freeBytes, locale),
                      })}
                    </Chip>
                  ) : (
                    <Chip
                      size="sm"
                      variant="flat"
                      color="default"
                      classNames={{
                        base: "h-5 px-1.5 shrink-0",
                        content:
                          "text-[11px] font-mono tabular-nums text-default-500 px-1",
                      }}
                    >
                      {t("home.hero.installedCount", {
                        count: idleSummary.installedCount,
                      })}
                    </Chip>
                  )}
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className="text-base font-semibold font-mono tabular-nums text-foreground leading-none">
                      {formatBytes(storageStats.gamesBytes, locale)}
                    </span>
                    {storageStats.hasDisk && (
                      <span className="text-[11px] text-default-500 font-mono tabular-nums truncate">
                        · {t("home.hero.installedCount", { count: idleSummary.installedCount })}
                      </span>
                    )}
                  </div>
                  {storageStats.hasDisk && (
                    <span className="text-[11px] font-mono tabular-nums text-default-400 shrink-0">
                      {storageStats.usedPct}%
                    </span>
                  )}
                </div>

                {storageStats.hasDisk && (
                  <>
                    <Tooltip
                      placement="top"
                      delay={150}
                      classNames={{
                        content:
                          "bg-content1 border border-divider px-2.5 py-2 text-[11px] font-mono tabular-nums shadow-md",
                      }}
                      content={
                        <div className="space-y-1 min-w-[160px]">
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-default-500">
                              {t("home.hero.storageGames")}
                            </span>
                            <span className="text-foreground font-medium">
                              {formatBytes(storageStats.gamesBytes, locale)} ({Math.round(storageStats.gamesPct)}%)
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-default-500">
                              {t("home.hero.storageOther")}
                            </span>
                            <span className="text-foreground">
                              {formatBytes(storageStats.otherBytes, locale)}
                            </span>
                          </div>
                          <Divider className="my-1 bg-divider/60" />
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-default-500">
                              {t("home.hero.storageFree")}
                            </span>
                            <span className="text-foreground font-medium">
                              {formatBytes(storageStats.freeBytes, locale)} ({storageStats.freePct}%)
                            </span>
                          </div>
                        </div>
                      }
                    >
                      <div className="w-full cursor-default pt-0.5">
                        <Progress
                          size="sm"
                          radius="full"
                          aria-label={t("home.hero.gameStorage")}
                          color="primary"
                          value={storageStats.usedPct}
                          classNames={{
                            track: "bg-content3/70 h-1",
                          }}
                        />
                      </div>
                    </Tooltip>

                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-default-400">
                      <span className="truncate">
                        {t("home.hero.storageGames")} {Math.round(storageStats.gamesPct)}% ·{" "}
                        {t("home.hero.storageOther")} {formatBytes(storageStats.otherBytes, locale)}
                      </span>
                      <span className="shrink-0">
                        {t("home.hero.storageOfTotal", {
                          total: formatBytes(storageStats.totalBytes, locale),
                        })}
                      </span>
                    </div>
                  </>
                )}
              </div>

              <div className="surface-subcard rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Database
                    weight="fill"
                    size="1em"
                    className={`${accentIconClass} shrink-0`}
                  />
                  <span className="text-[11px] text-default-500 truncate">
                    {t("home.hero.sourcesReady")}
                  </span>
                  <span className="text-xs font-bold font-mono tabular-nums text-foreground">
                    {idleSummary.enabledSourcesCount}
                  </span>
                </div>
                <span className="text-[10px] text-default-400 font-mono tabular-nums shrink-0">
                  {idleSummary.totalEntries > 0
                    ? `${idleSummary.totalEntries.toLocaleString(locale === "fr" ? "fr-FR" : "en-US")} ${t("common.releases")}`
                    : t("home.hero.indexingReady")}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-default-500">
                  {t("home.hero.noActiveDownload")}
                </span>
                <Button
                  size="sm"
                  color="primary"
                  variant="flat"
                  className="h-7 text-xs font-medium shrink-0"
                  startContent={<Compass weight="fill" size="1.05em" />}
                  onPress={() => navigate("catalog")}
                >
                  {t("nav.catalog")}
                </Button>
              </div>
            </div>
          )}
        </CardBody>
      </Card>
    </section>
  );
}
