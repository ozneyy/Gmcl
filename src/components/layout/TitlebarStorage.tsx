import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, HardDrive } from "@phosphor-icons/react";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { useTranslation } from "@/lib/i18n";
import { nativeGetDiskSpace, type DiskSpaceInfo } from "@/services/tauriBridge";
import { formatBytes } from "@/lib/format";

function extractDriveLabel(dirPath: string): string {
  const trimmed = dirPath.trim();
  if (!trimmed) return "";
  const winMatch = trimmed.match(/^([A-Za-z]:\\?)/);
  if (winMatch) return winMatch[1].replace(/\\$/, "");
  return trimmed;
}

export function TitlebarStorage() {
  const { t, locale } = useTranslation();
  const games = useAppStore((s) => s.games);
  const defaultDownloadDir = useAppStore((s) => s.settings.defaultDownloadDir);
  const navigate = useUiStore((s) => s.navigate);
  const openGame = useUiStore((s) => s.openGame);

  const [open, setOpen] = useState(false);
  const [diskInfo, setDiskInfo] = useState<DiskSpaceInfo | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const { installedCount, totalGamesBytes, topGames, maxGameBytes } = useMemo(() => {
    const installed = games.filter((g) => g.installed);
    const bytes = installed.reduce((acc, g) => acc + (g.diskSizeBytes ?? 0), 0);
    const sorted = [...installed]
      .filter((g) => (g.diskSizeBytes ?? 0) > 0)
      .sort((a, b) => (b.diskSizeBytes ?? 0) - (a.diskSizeBytes ?? 0));
    const top = sorted.slice(0, 3);
    return {
      installedCount: installed.length,
      totalGamesBytes: bytes,
      topGames: top,
      maxGameBytes: top[0]?.diskSizeBytes ?? 1,
    };
  }, [games]);

  useEffect(() => {
    let cancelled = false;
    void nativeGetDiskSpace(defaultDownloadDir).then((info) => {
      if (!cancelled) setDiskInfo(info);
    });
    return () => {
      cancelled = true;
    };
  }, [defaultDownloadDir, installedCount]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const stats = useMemo(() => {
    if (!diskInfo || diskInfo.totalBytes <= 0) {
      return {
        hasDisk: false,
        totalBytes: 0,
        freeBytes: 0,
        otherBytes: 0,
        gamesPct: 0,
        otherPct: 0,
        freePct: 0,
        usedPct: 0,
        isLowSpace: false,
      };
    }

    const totalBytes = diskInfo.totalBytes;
    const freeBytes = Math.max(0, Math.min(diskInfo.freeBytes, totalBytes));
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const gamesOnDisk = Math.min(totalGamesBytes, usedBytes);
    const otherBytes = Math.max(0, usedBytes - gamesOnDisk);

    const gamesPct = (gamesOnDisk / totalBytes) * 100;
    const otherPct = (otherBytes / totalBytes) * 100;
    const freePct = Math.round((freeBytes / totalBytes) * 100);
    const usedPct = Math.round((usedBytes / totalBytes) * 100);

    return {
      hasDisk: true,
      totalBytes,
      freeBytes,
      otherBytes,
      gamesPct,
      otherPct,
      freePct,
      usedPct,
      isLowSpace: freePct < 15,
    };
  }, [diskInfo, totalGamesBytes]);

  const driveLabel = extractDriveLabel(defaultDownloadDir);

  const handleOpen = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setOpen(true);
  };

  const handleScheduleClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 140);
  };

  return (
    <div
      className="relative"
      onMouseEnter={handleOpen}
      onMouseLeave={handleScheduleClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      {/* Déclencheur compact dans la Titlebar */}
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          navigate("library");
        }}
        onFocus={handleOpen}
        onBlur={handleScheduleClose}
        aria-expanded={open}
        aria-label={t("home.hero.gameStorage")}
        className={`h-7 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums transition-all duration-150 active:scale-95 shrink-0 ${
          open
            ? "bg-content2 text-foreground"
            : "bg-content1 hover:bg-content2 text-foreground/90"
        }`}
      >
        <HardDrive weight="fill" size="1.15em" className="accent-icon shrink-0" />
        <span className="font-medium leading-none">
          {formatBytes(totalGamesBytes, locale)}
        </span>
        {stats.hasDisk && stats.isLowSpace && (
          <span
            aria-hidden
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              stats.freePct < 8 ? "bg-danger" : "bg-warning"
            }`}
          />
        )}
      </button>

      {/* Popover animé au survol */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="absolute right-0 top-full pt-2 z-50 w-[296px]"
          >
            <div className="surface-card p-3.5 shadow-2xl space-y-3">
              {/* En-tête */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <HardDrive
                      weight="fill"
                      size="1em"
                      className="accent-icon shrink-0"
                    />
                    <span className="text-xs font-semibold text-foreground truncate">
                      {t("home.hero.gameStorage")}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-default-500 mt-0.5 truncate">
                    {t("home.hero.installedCount", { count: installedCount })}
                    {driveLabel ? ` · ${driveLabel}` : ""}
                  </div>
                </div>

                {stats.hasDisk && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-medium shrink-0 ${
                      stats.freePct < 8
                        ? "bg-danger/15 text-danger"
                        : stats.isLowSpace
                        ? "bg-warning/15 text-warning"
                        : "bg-content2/80 text-default-600"
                    }`}
                  >
                    {t("home.hero.freeSpace", {
                      size: formatBytes(stats.freeBytes, locale),
                    })}
                  </span>
                )}
              </div>

              {/* Barre segmentée (Jeux / Autres / Libre) */}
              {stats.hasDisk && (
                <div className="space-y-2">
                  <div className="h-2 w-full rounded-full bg-content3/60 overflow-hidden flex gap-[1.5px]">
                    {stats.gamesPct > 0 && (
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.max(2, stats.gamesPct)}%` }}
                        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                        className="h-full bg-primary rounded-l-full"
                      />
                    )}
                    {stats.otherPct > 0 && (
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.max(2, stats.otherPct)}%` }}
                        transition={{
                          duration: 0.35,
                          delay: 0.04,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        className="h-full bg-default-400/50"
                      />
                    )}
                  </div>

                  {/* Détails 3 colonnes */}
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="surface-subcard rounded-lg px-2 py-1.5 space-y-0.5">
                      <div className="flex items-center gap-1 text-[10px] text-default-500">
                        <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                        <span className="truncate">{t("home.hero.storageGames")}</span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums font-semibold text-foreground">
                        {formatBytes(totalGamesBytes, locale)}
                      </div>
                      <div className="text-[9px] font-mono tabular-nums text-default-400">
                        {Math.round(stats.gamesPct)}%
                      </div>
                    </div>

                    <div className="surface-subcard rounded-lg px-2 py-1.5 space-y-0.5">
                      <div className="flex items-center gap-1 text-[10px] text-default-500">
                        <span className="w-1.5 h-1.5 rounded-full bg-default-400/60 shrink-0" />
                        <span className="truncate">{t("home.hero.storageOther")}</span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums font-semibold text-foreground">
                        {formatBytes(stats.otherBytes, locale)}
                      </div>
                      <div className="text-[9px] font-mono tabular-nums text-default-400">
                        {Math.round(stats.otherPct)}%
                      </div>
                    </div>

                    <div className="surface-subcard rounded-lg px-2 py-1.5 space-y-0.5">
                      <div className="flex items-center gap-1 text-[10px] text-default-500">
                        <span className="w-1.5 h-1.5 rounded-full bg-content3 shrink-0 ring-1 ring-default-400/40" />
                        <span className="truncate">{t("home.hero.storageFree")}</span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums font-semibold text-foreground">
                        {formatBytes(stats.freeBytes, locale)}
                      </div>
                      <div className="text-[9px] font-mono tabular-nums text-default-400">
                        {stats.freePct}%
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Top 3 des jeux les plus lourds */}
              {topGames.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-divider/50">
                  <div className="flex items-center justify-between text-[10px] text-default-500 font-medium">
                    <span>{t("titlebar.storageTopGames")}</span>
                    {stats.hasDisk && (
                      <span className="font-mono tabular-nums text-default-400">
                        {stats.usedPct}% · {t("home.hero.storageOfTotal", { total: formatBytes(stats.totalBytes, locale) })}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    {topGames.map((game) => {
                      const size = game.diskSizeBytes ?? 0;
                      const ratio = Math.max(8, Math.round((size / maxGameBytes) * 100));
                      return (
                        <button
                          key={game.id}
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            openGame(game.id);
                          }}
                          className="w-full rounded-lg p-1.5 -mx-1 hover:bg-content2/70 active:scale-[0.98] transition-all duration-150 flex items-center gap-2 text-left"
                        >
                          <img
                            src={game.coverUrl}
                            alt={game.title}
                            className="w-6 h-8 rounded object-cover bg-content2 shrink-0"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-medium text-foreground truncate">
                                {game.title}
                              </span>
                              <span className="text-[10px] font-mono tabular-nums text-default-500 shrink-0">
                                {formatBytes(size, locale)}
                              </span>
                            </div>
                            <div className="h-1 w-full rounded-full bg-content3/70 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-primary/85"
                                style={{ width: `${ratio}%` }}
                              />
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Pied de popover */}
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  navigate("library");
                }}
                className="group w-full pt-2 border-t border-divider/50 flex items-center justify-between text-[11px] font-medium text-default-500 hover:text-foreground active:scale-[0.98] transition-all"
              >
                <span>{t("titlebar.storageOpenLibrary")}</span>
                <ArrowRight
                  weight="bold"
                  size="0.95em"
                  className="accent-icon transition-transform duration-150 group-hover:translate-x-0.5"
                />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
