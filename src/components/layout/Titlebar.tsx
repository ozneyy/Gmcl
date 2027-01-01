import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button, Tooltip } from "@heroui/react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TitlebarSearch } from "@/components/layout/TitlebarSearch";
import { TitlebarStorage } from "@/components/layout/TitlebarStorage";
import {
  ArrowCircleUp,
  ArrowLeft,
  ArrowsClockwise,
  CornersIn,
  CornersOut,
  Minus,
  Moon,
  SidebarSimple,
  Sun,
  X,
} from "@phosphor-icons/react";
import { EASE_OUT } from "@/lib/motion";
import { useUiStore } from "@/stores/useUiStore";
import { useAppStore } from "@/stores/useAppStore";
import { useUpdateStore } from "@/stores/useUpdateStore";
import { useTranslation } from "@/lib/i18n";
import {
  isTauri,
  windowClose,
  windowIsMaximized,
  windowMinimize,
  windowToggleMaximize,
} from "@/services/tauriBridge";

export function Titlebar() {
  const {
    theme,
    toggleTheme,
    navigate,
    goBack,
    route,
    historyIndex,
    sidebarCollapsed,
    toggleSidebar,
  } = useUiStore();
  const canGoBack = historyIndex > 0 || route === "game";
  const { t } = useTranslation();
  const runningGameId = useAppStore((s) => s.runningGameId);
  const games = useAppStore((s) => s.games);
  const stopGame = useAppStore((s) => s.stopGame);
  const updateStatus = useUpdateStore((s) => s.status);
  const availableVersion = useUpdateStore((s) => s.availableVersion);
  const updateProgressPct = useUpdateStore((s) => s.progressPct);
  const checkForUpdate = useUpdateStore((s) => s.checkForUpdate);
  const openUpdateModal = useUpdateStore((s) => s.openModal);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    void windowIsMaximized().then(setMaximized).catch(() => {});
  }, []);

  const isLight = theme === "light";
  const runningGame = runningGameId ? games.find((g) => g.id === runningGameId) : null;

  return (
    <header
      data-tauri-drag-region
      className="gmcl-chrome gmcl-titlebar relative h-12 shrink-0 flex items-center justify-between px-3.5 border-b border-divider/70 bg-background/85 backdrop-blur-md select-none z-40"
    >
      {/* Gauche : Marque + Toggle Sidebar + Recherche dynamique + Statut jeu en cours */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          onClick={() => navigate("home")}
          aria-label="Gmcl"
          className="flex items-center group focus:outline-none shrink-0 active:scale-90 transition-transform duration-150"
        >
          <img
            src="/icon-192.png"
            alt="Gmcl"
            className="w-6 h-6 rounded-md object-contain transition-transform duration-200 group-hover:scale-105"
          />
        </button>

        <Tooltip
          content={
            sidebarCollapsed
              ? t("titlebar.expandSidebar")
              : t("titlebar.collapseSidebar")
          }
          placement="bottom"
          delay={250}
        >
          <Button
            isIconOnly
            size="sm"
            variant="light"
            onPress={toggleSidebar}
            aria-label={
              sidebarCollapsed
                ? t("titlebar.expandSidebar")
                : t("titlebar.collapseSidebar")
            }
            aria-pressed={sidebarCollapsed}
            className="h-7 w-7 min-w-7 text-default-500 hover:text-foreground hover:bg-content2/80 active:scale-90 transition-transform shrink-0"
          >
            <SidebarSimple
              weight={sidebarCollapsed ? "regular" : "fill"}
              size="1.2em"
            />
          </Button>
        </Tooltip>

        <Tooltip
          content={t("common.back")}
          placement="bottom"
          delay={250}
          isDisabled={!canGoBack}
        >
          <button
            type="button"
            disabled={!canGoBack}
            onClick={() => goBack("home")}
            aria-label={t("common.back")}
            className={`group h-7 w-7 rounded-lg flex items-center justify-center shrink-0 transition-all duration-150 ${
              canGoBack
                ? "text-default-500 hover:text-foreground hover:bg-content2/80 active:scale-90 cursor-pointer"
                : "text-default-300/50 cursor-default"
            }`}
          >
            <ArrowLeft
              weight="bold"
              size="1.05em"
              className={
                canGoBack
                  ? "transition-transform duration-150 group-hover:-translate-x-0.5"
                  : ""
              }
            />
          </button>
        </Tooltip>

        <TitlebarSearch />

        {runningGame && (
          <StatusBadge
            size="sm"
            tone="success"
            pulse
            onClick={stopGame}
          >
            {t("titlebar.playing", { title: runningGame.title })}
          </StatusBadge>
        )}
      </div>

      {/* Droite : Stockage disque + Mise à jour + Thème rapide + Contrôles fenêtre frameless */}
      <div className="flex items-center gap-1.5">
        <TitlebarStorage />

        {updateStatus === "available" && availableVersion ? (
          <Tooltip
            content={t("update.titlebar.availableTooltip", {
              version: availableVersion,
            })}
          >
            <Button
              size="sm"
              color="primary"
              variant="flat"
              onPress={openUpdateModal}
              startContent={
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
                </span>
              }
              endContent={<ArrowCircleUp weight="fill" size="1.1em" />}
              className="h-7 min-w-0 px-2.5 text-[11px] font-semibold"
            >
              {t("update.titlebar.available", { version: availableVersion })}
            </Button>
          </Tooltip>
        ) : updateStatus === "downloading" || updateStatus === "installing" ? (
          <Tooltip
            content={t("update.titlebar.downloading", {
              pct: updateProgressPct,
            })}
          >
            <Button
              size="sm"
              color="primary"
              variant="flat"
              onPress={openUpdateModal}
              startContent={
                <ArrowsClockwise weight="bold" size="1.05em" className="animate-spin" />
              }
              className="h-7 min-w-0 px-2.5 text-[11px] font-mono tabular-nums font-semibold"
            >
              {updateProgressPct}%
            </Button>
          </Tooltip>
        ) : (
          <Tooltip
            content={
              updateStatus === "checking"
                ? t("update.titlebar.checking")
                : t("update.titlebar.check")
            }
          >
            <Button
              isIconOnly
              size="sm"
              variant="flat"
              onPress={() => void checkForUpdate({ silent: false })}
              aria-label={t("update.titlebar.check")}
              className="h-7 w-7 min-w-7 bg-content1 hover:bg-content2 active:scale-90 transition-transform"
            >
              <ArrowsClockwise
                weight="bold"
                size="1.05em"
                className={`accent-icon ${updateStatus === "checking" ? "animate-spin" : ""}`}
              />
            </Button>
          </Tooltip>
        )}

        <Tooltip content={isLight ? t("titlebar.switchToDark") : t("titlebar.switchToLight")}>
          <Button
            isIconOnly
            size="sm"
            variant="flat"
            onPress={toggleTheme}
            aria-label={t("titlebar.toggleTheme")}
            className="h-7 w-7 min-w-7 bg-content1 hover:bg-content2 active:scale-90 transition-transform overflow-hidden"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={theme}
                initial={{ opacity: 0, rotate: -45, scale: 0.7 }}
                animate={{ opacity: 1, rotate: 0, scale: 1 }}
                exit={{ opacity: 0, rotate: 45, scale: 0.7 }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
                className="inline-flex items-center justify-center"
              >
                {isLight ? (
                  <Moon weight="fill" size="1.15em" className="accent-icon" />
                ) : (
                  <Sun weight="fill" size="1.15em" className="accent-icon" />
                )}
              </motion.span>
            </AnimatePresence>
          </Button>
        </Tooltip>

        <div className="gmcl-inline-sep h-4 w-px bg-divider mx-1" />

        <div className="flex items-center gap-0.5">
          <Tooltip content={t("titlebar.minimizeTray")}>
            <button
              type="button"
              aria-label={t("titlebar.minimize")}
              onClick={() => void windowMinimize()}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-default-500 hover:bg-content2 hover:text-foreground transition-colors"
            >
              <Minus weight="fill" size="0.95em" />
            </button>
          </Tooltip>
          <button
            type="button"
            aria-label={t("titlebar.maximize")}
            onClick={() =>
              void windowToggleMaximize()
                .then(setMaximized)
                .catch(() => {})
            }
            className="w-7 h-7 rounded-lg flex items-center justify-center text-default-500 hover:bg-content2 hover:text-foreground transition-colors"
          >
            {maximized ? (
              <CornersIn weight="fill" size="0.95em" />
            ) : (
              <CornersOut weight="fill" size="0.95em" />
            )}
          </button>
          <Tooltip content={t("titlebar.closeTray")}>
            <button
              type="button"
              aria-label={t("titlebar.close")}
              onClick={() => void windowClose()}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-default-500 hover:bg-danger/90 hover:text-white transition-colors"
            >
              <X weight="fill" size="0.95em" />
            </button>
          </Tooltip>
        </div>
      </div>
    </header>
  );
}
