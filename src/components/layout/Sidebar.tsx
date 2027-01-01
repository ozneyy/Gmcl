import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Progress, Tooltip } from "@heroui/react";
import { EASE_OUT, SPRING_SNAPPY } from "@/lib/motion";
import {
  CaretDown,
  Compass,
  DownloadSimple,
  GameController,
  GearSix,
  House,
  LinkSimple,
  Pause,
  Play,
} from "@phosphor-icons/react";
import { useUiStore } from "@/stores/useUiStore";
import { useAppStore } from "@/stores/useAppStore";
import { formatDownloadEngine, formatSpeed } from "@/lib/format";
import { useTranslation, type TranslationKey } from "@/lib/i18n";
import type { NavRoute } from "@/types/gmcl";

interface NavItem {
  id: Exclude<NavRoute, "game">;
  labelKey: TranslationKey;
  icon: typeof House;
}

const NAV_ITEMS: NavItem[] = [
  { id: "home", labelKey: "nav.home", icon: House },
  { id: "library", labelKey: "nav.library", icon: GameController },
  { id: "catalog", labelKey: "nav.catalog", icon: Compass },
  { id: "downloads", labelKey: "nav.downloads", icon: DownloadSimple },
  { id: "sources", labelKey: "nav.sources", icon: LinkSimple },
  { id: "settings", labelKey: "nav.settings", icon: GearSix },
];

function SidebarGameIcon({
  iconUrl,
  coverUrl,
  title,
}: {
  iconUrl?: string;
  coverUrl?: string;
  title: string;
}) {
  const [iconFailed, setIconFailed] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);

  useEffect(() => {
    setIconFailed(false);
  }, [iconUrl]);

  useEffect(() => {
    setCoverFailed(false);
  }, [coverUrl]);

  const useSquareIcon = Boolean(iconUrl && !iconFailed);
  const src = useSquareIcon ? iconUrl : !coverFailed ? coverUrl : undefined;

  if (!src) {
    return (
      <span className="w-6 h-6 rounded-md bg-content2 flex items-center justify-center shrink-0">
        <GameController weight="fill" size="0.85em" className="text-default-400" />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={title}
      width={64}
      height={64}
      loading="lazy"
      onError={() => {
        if (useSquareIcon) {
          setIconFailed(true);
        } else {
          setCoverFailed(true);
        }
      }}
      className={`w-6 h-6 rounded-md bg-content2 shrink-0 ${
        useSquareIcon ? "object-contain p-[1px]" : "object-cover object-top"
      }`}
    />
  );
}

export function Sidebar() {
  const { route, selectedGameId, navigate, openGame, sidebarCollapsed } =
    useUiStore();
  const { t, locale } = useTranslation();
  const games = useAppStore((s) => s.games);
  const runningGameId = useAppStore((s) => s.runningGameId);
  const downloads = useAppStore((s) => s.downloads);
  const togglePauseDownload = useAppStore((s) => s.togglePauseDownload);

  const [libraryExpanded, setLibraryExpanded] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("gmcl_sidebar_library_open") === "true";
  });

  const toggleLibraryExpanded = () => {
    setLibraryExpanded((prev) => {
      const next = !prev;
      localStorage.setItem("gmcl_sidebar_library_open", String(next));
      return next;
    });
  };

  const sortedGames = useMemo(() => {
    return [...games].sort((a, b) => {
      if (a.id === runningGameId) return -1;
      if (b.id === runningGameId) return 1;
      if (a.installed !== b.installed) return a.installed ? -1 : 1;
      return a.title.localeCompare(b.title);
    });
  }, [games, runningGameId]);

  const accentIconClass = "accent-icon";

  const primaryDownload =
    downloads.find((d) => d.status === "downloading" || d.status === "extracting") ??
    downloads.find((d) => d.status === "paused") ??
    null;

  const primaryDownloadPct = primaryDownload
    ? primaryDownload.status === "extracting"
      ? primaryDownload.extractProgress
      : primaryDownload.totalBytes > 0
      ? Math.round(
          (primaryDownload.downloadedBytes / primaryDownload.totalBytes) * 100
        )
      : 0
    : 0;

  return (
    <aside
      className={`gmcl-chrome gmcl-sidebar relative shrink-0 h-full flex flex-col justify-between border-r border-divider/70 bg-background/60 py-3 select-none transition-[width,padding] duration-200 ease-out ${
        sidebarCollapsed ? "w-[72px] px-2" : "w-[228px] px-2.5"
      }`}
    >
      {/* Navigation principale */}
      <nav
        className={`flex flex-col gap-1 min-h-0 flex-1 overflow-y-auto overflow-x-hidden ${
          sidebarCollapsed ? "no-scrollbar" : ""
        }`}
      >
        {!sidebarCollapsed && (
          <div className="px-2.5 pb-1.5 text-[11px] font-semibold text-default-400">
            {t("nav.section")}
          </div>
        )}
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isLibrary = item.id === "library";
          const isActive =
            route === item.id ||
            (route === "game" && isLibrary && !libraryExpanded);
          const label = t(item.labelKey);

          return (
            <div key={item.id} className="flex flex-col">
              <div
                className={`relative flex items-center rounded-xl transition-colors duration-150 active:scale-[0.98] ${
                  sidebarCollapsed
                    ? "w-10 h-10 mx-auto justify-center"
                    : "w-full"
                } ${
                  isActive
                    ? "text-primary-foreground"
                    : "text-default-600 hover:bg-content2/80 hover:text-foreground"
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={SPRING_SNAPPY}
                    aria-hidden
                    className="absolute inset-0 rounded-xl bg-primary shadow-sm -z-0"
                  />
                )}
                <Tooltip
                  content={label}
                  placement="right"
                  delay={150}
                  isDisabled={!sidebarCollapsed}
                >
                  <button
                    onClick={() => navigate(item.id)}
                    aria-label={label}
                    className={`relative z-10 group flex items-center text-sm font-medium min-w-0 ${
                      sidebarCollapsed
                        ? "w-10 h-10 justify-center px-0"
                        : "flex-1 gap-2.5 px-3 py-2"
                    }`}
                  >
                    <Icon
                      weight="fill"
                      size="1.2em"
                      className={`transition-transform duration-150 group-hover:scale-105 ${
                        isActive
                          ? "text-primary-foreground shrink-0"
                          : `${accentIconClass} shrink-0`
                      }`}
                    />
                    {!sidebarCollapsed && (
                      <span className="truncate">{label}</span>
                    )}
                  </button>
                </Tooltip>

                {isLibrary && !sidebarCollapsed && games.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleLibraryExpanded();
                    }}
                    aria-expanded={libraryExpanded}
                    aria-label={label}
                    className={`relative z-10 mr-1.5 w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isActive
                        ? "text-primary-foreground/80 hover:bg-white/15 hover:text-primary-foreground"
                        : "text-default-400 hover:bg-content3/70 hover:text-foreground"
                    }`}
                  >
                    <CaretDown
                      weight="bold"
                      size="0.8em"
                      className={`transition-transform duration-200 ${
                        libraryExpanded ? "rotate-0" : "-rotate-90"
                      }`}
                    />
                  </button>
                )}
              </div>

              {isLibrary && sidebarCollapsed && games.length > 0 && (
                <button
                  type="button"
                  onClick={toggleLibraryExpanded}
                  aria-expanded={libraryExpanded}
                  aria-label={label}
                  className="w-8 h-3.5 mx-auto mt-0.5 rounded-md flex items-center justify-center text-default-400/80 hover:text-foreground hover:bg-content2/70 transition-colors"
                >
                  <CaretDown
                    weight="bold"
                    size={9}
                    className={`transition-transform duration-200 ${
                      libraryExpanded ? "rotate-180" : "rotate-0"
                    }`}
                  />
                </button>
              )}

              <AnimatePresence initial={false}>
                {isLibrary && libraryExpanded && games.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2, ease: EASE_OUT }}
                    className="overflow-hidden"
                  >
                    {sidebarCollapsed ? (
                      <div className="mt-1 mb-1 w-full flex flex-col items-center gap-1 max-h-[240px] overflow-y-auto overflow-x-hidden py-1 no-scrollbar">
                        {sortedGames.map((game) => {
                          const isGameActive =
                            route === "game" && selectedGameId === game.id;
                          const isRunning = runningGameId === game.id;

                          return (
                            <Tooltip
                              key={game.id}
                              content={game.title}
                              placement="right"
                              delay={150}
                            >
                              <button
                                type="button"
                                onClick={() => openGame(game.id)}
                                aria-label={game.title}
                                className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition-all duration-150 active:scale-90 shrink-0 ${
                                  isGameActive
                                    ? "bg-content2 ring-1 ring-primary/60"
                                    : "hover:bg-content2/80 hover:scale-105"
                                }`}
                              >
                                <SidebarGameIcon
                                  iconUrl={game.iconUrl}
                                  coverUrl={game.coverUrl}
                                  title={game.title}
                                />
                                {isRunning && (
                                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-success ring-2 ring-background" />
                                )}
                              </button>
                            </Tooltip>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="ml-4 pl-2 mt-1 mb-1 border-l border-divider/60 space-y-0.5 max-h-[240px] overflow-y-auto overflow-x-hidden pr-0.5">
                        {sortedGames.map((game) => {
                          const isGameActive =
                            route === "game" && selectedGameId === game.id;
                          const isRunning = runningGameId === game.id;

                          return (
                            <button
                              key={game.id}
                              type="button"
                              onClick={() => openGame(game.id)}
                              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs transition-all duration-150 active:scale-[0.98] ${
                                isGameActive
                                  ? "bg-content2 text-foreground font-medium"
                                  : "text-default-500 hover:bg-content2/70 hover:text-foreground"
                              }`}
                            >
                              <SidebarGameIcon
                                iconUrl={game.iconUrl}
                                coverUrl={game.coverUrl}
                                title={game.title}
                              />
                              <span className="truncate flex-1 text-left">
                                {game.title}
                              </span>
                              {isRunning ? (
                                <span className="w-1.5 h-1.5 rounded-full bg-success shrink-0" />
                              ) : isGameActive ? (
                                <span className="w-1.5 h-1.5 rounded-full gmcl-tertiary-dot shrink-0" />
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </nav>

      {/* Bas de la barre latérale : version + mini-widget téléchargement */}
      <div>
        <div
          className={`pb-2 flex items-center ${
            sidebarCollapsed ? "justify-center" : "px-2.5"
          }`}
        >
          <span className="text-[11px] font-mono text-default-400">
            v0.1
          </span>
        </div>

        {/* Mini-widget téléchargement actif épinglé en bas */}
        <div className="gmcl-sidebar-sep pt-3 border-t border-divider/60">
        {sidebarCollapsed ? (
          <Tooltip
            placement="right"
            delay={150}
            content={
              primaryDownload
                ? `${primaryDownload.gameTitle} · ${primaryDownloadPct}%`
                : t("sidebar.noActiveDownloads")
            }
          >
            <button
              type="button"
              onClick={() => navigate("downloads")}
              aria-label={t("sidebar.viewDownloads")}
              className="surface-subcard w-10 h-10 mx-auto rounded-xl flex flex-col items-center justify-center gap-0.5 text-default-500 hover:text-foreground hover:bg-content2/80 transition-colors"
            >
              <DownloadSimple
                weight="fill"
                size="1.1em"
                className={primaryDownload ? accentIconClass : "text-default-400"}
              />
              {primaryDownload && (
                <span className="text-[9px] font-mono tabular-nums leading-none gmcl-tertiary-text font-semibold">
                  {primaryDownloadPct}%
                </span>
              )}
            </button>
          </Tooltip>
        ) : primaryDownload ? (
          <div
            onClick={() => navigate("downloads")}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && navigate("downloads")}
            className="surface-card p-3 cursor-pointer transition-transform hover:-translate-y-0.5"
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[11px] font-medium text-default-500 flex items-center gap-1.5">
                <DownloadSimple
                  weight="fill"
                  size="1.1em"
                  className={accentIconClass}
                />
                {primaryDownload.status === "extracting"
                  ? t("sidebar.extracting7z")
                  : primaryDownload.status === "paused"
                    ? t("sidebar.paused")
                    : formatDownloadEngine(primaryDownload.engine)}
              </span>
              <button
                type="button"
                aria-label={t("sidebar.pauseOrResume")}
                onClick={(e) => {
                  e.stopPropagation();
                  togglePauseDownload(primaryDownload.id);
                }}
                className="w-6 h-6 rounded-lg bg-content2 hover:bg-content3 flex items-center justify-center transition-colors"
              >
                {primaryDownload.status === "downloading" ? (
                  <Pause weight="fill" size="0.9em" className={accentIconClass} />
                ) : (
                  <Play weight="fill" size="0.9em" className={accentIconClass} />
                )}
              </button>
            </div>

            <div className="text-xs font-semibold text-foreground truncate mb-2">
              {primaryDownload.gameTitle}
            </div>

            <Progress
              size="sm"
              aria-label={t("sidebar.downloadProgress")}
              color={primaryDownload.status === "extracting" ? "success" : "primary"}
              value={
                primaryDownload.status === "extracting"
                  ? primaryDownload.extractProgress
                  : Math.round(
                      (primaryDownload.downloadedBytes / primaryDownload.totalBytes) * 100
                    )
              }
              className="mb-1.5"
            />

            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-default-500">
              <span>
                {primaryDownload.status === "extracting"
                  ? `${primaryDownload.extractProgress}%`
                  : formatSpeed(primaryDownload.speedBytesPerSec, locale)}
              </span>
              <span>
                {primaryDownload.status === "extracting"
                  ? t("sidebar.extracting7z")
                  : `${Math.round(
                      (primaryDownload.downloadedBytes / primaryDownload.totalBytes) * 100
                    )}%`}
              </span>
            </div>
          </div>
        ) : (
          <div className="surface-subcard rounded-xl p-3 text-xs text-default-500 flex items-center justify-between">
            <span>{t("sidebar.noActiveDownloads")}</span>
            <span className="font-mono text-[11px] text-default-400">
              {formatSpeed(0, locale)}
            </span>
          </div>
        )}
        </div>
      </div>
    </aside>
  );
}
