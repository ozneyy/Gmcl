import { useEffect } from "react";
import { MotionConfig, motion } from "framer-motion";
import { EASE_OUT } from "@/lib/motion";
import { Titlebar } from "@/components/layout/Titlebar";
import { Sidebar } from "@/components/layout/Sidebar";
import { ReleasesModal } from "@/components/modals/ReleasesModal";
import { AddLocalGameModal } from "@/components/modals/AddLocalGameModal";
import { UpdateModal } from "@/components/modals/UpdateModal";
import { DevMenu } from "@/components/dev/DevMenu";
import { HomePage } from "@/pages/HomePage";
import { LibraryPage } from "@/pages/LibraryPage";
import { CatalogPage } from "@/pages/CatalogPage";
import { GameDetailPage } from "@/pages/GameDetailPage";
import { DownloadsPage } from "@/pages/DownloadsPage";
import { SourcesPage } from "@/pages/SourcesPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { useUiStore } from "@/stores/useUiStore";
import { useAppStore } from "@/stores/useAppStore";
import { useUpdateStore } from "@/stores/useUpdateStore";
import { getColorTheme } from "@/lib/themes";
import { getThemeOverrideKey, resolveThemeTokens } from "@/lib/themeColorUtils";
import {
  isTauri,
  onDownloadCompleted,
  onDownloadsTick,
  onGameStopped,
  onTrayPauseAll,
} from "@/services/tauriBridge";
import type { DownloadTask } from "@/types/gmcl";

function shiftHslLightness(hsl: string, delta: number): string {
  const match = hsl.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  if (!match) return hsl;
  const h = match[1];
  const s = match[2];
  const l = Math.max(0, Math.min(100, Number(match[3]) + delta));
  return `${h} ${s}% ${l}%`;
}

export default function App() {
  const {
    locale,
    fontFamily,
    theme,
    colorTheme,
    customThemeOverrides,
    cardStyle,
    badgeStyle,
    dividerStyle,
    route,
    selectedGameId,
    initHistory,
    applyHistoryState,
  } = useUiStore();
  const hasActiveDownloads = useAppStore((s) =>
    s.downloads.some((d) => d.status === "downloading" || d.status === "extracting")
  );
  const tickDownloads = useAppStore((s) => s.tickDownloads);
  const initApp = useAppStore((s) => s.initApp);
  const initSources = useAppStore((s) => s.initSources);
  const applyGameStopped = useAppStore((s) => s.applyGameStopped);
  const applyNativeDownloadsTick = useAppStore((s) => s.applyNativeDownloadsTick);
  const applyNativeDownloadCompleted = useAppStore((s) => s.applyNativeDownloadCompleted);
  const togglePauseDownload = useAppStore((s) => s.togglePauseDownload);
  const launchError = useAppStore((s) => s.launchError);
  const clearLaunchError = useAppStore((s) => s.clearLaunchError);
  const initUpdateVersion = useUpdateStore((s) => s.initVersion);
  const checkForUpdate = useUpdateStore((s) => s.checkForUpdate);

  useEffect(() => {
    void initUpdateVersion();
    if (!isTauri() || !useUpdateStore.getState().autoCheck) return;
    const timer = window.setTimeout(() => {
      void checkForUpdate({ silent: true, openModalOnAvailable: false });
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [initUpdateVersion, checkForUpdate]);

  useEffect(() => {
    if (!launchError) return;
    const timer = window.setTimeout(() => clearLaunchError(), 7000);
    return () => window.clearTimeout(timer);
  }, [launchError, clearLaunchError]);

  // Hydratation SQLite (Tauri) + IndexedDB / sources Hydra + événements natifs
  useEffect(() => {
    void initApp();
    void initSources();

    let unlistenGame: (() => void) | null = null;
    let unlistenTray: (() => void) | null = null;
    let unlistenDlTick: (() => void) | null = null;
    let unlistenDlDone: (() => void) | null = null;

    void onGameStopped((payload) => {
      applyGameStopped(payload);
    }).then((fn) => {
      unlistenGame = fn;
    });

    void onDownloadsTick<DownloadTask>((payload) => {
      applyNativeDownloadsTick(payload);
    }).then((fn) => {
      unlistenDlTick = fn;
    });

    void onDownloadCompleted((payload) => {
      applyNativeDownloadCompleted(payload);
    }).then((fn) => {
      unlistenDlDone = fn;
    });

    void onTrayPauseAll(() => {
      const active = useAppStore
        .getState()
        .downloads.filter((d) => d.status === "downloading");
      for (const dl of active) {
        togglePauseDownload(dl.id);
      }
    }).then((fn) => {
      unlistenTray = fn;
    });

    return () => {
      unlistenGame?.();
      unlistenTray?.();
      unlistenDlTick?.();
      unlistenDlDone?.();
    };
  }, [
    initApp,
    initSources,
    applyGameStopped,
    applyNativeDownloadsTick,
    applyNativeDownloadCompleted,
    togglePauseDownload,
  ]);

  // Synchronisation de l'historique navigateur (bouton Retour UI + boutons latéraux souris)
  useEffect(() => {
    initHistory();
    const handlePopState = (event: PopStateEvent) => {
      applyHistoryState(event.state);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [initHistory, applyHistoryState]);

  // Synchronisation du thème (dark / light) + palette de couleur + surfaces de cartes sur <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("dark", "light");
    root.classList.add(theme);

    const themeDef = getColorTheme(colorTheme);
    const override = customThemeOverrides[getThemeOverrideKey(colorTheme, theme)];
    const tokens = resolveThemeTokens(themeDef, theme, override);
    const linearBg = tokens.cardTop.startsWith("linear-gradient")
      ? tokens.cardTop
      : tokens.cardTop === tokens.cardBottom
        ? tokens.cardTop
        : `linear-gradient(180deg, ${tokens.cardTop} 0%, ${tokens.cardBottom} 100%)`;
    const content4Hsl = shiftHslLightness(
      tokens.content3Hsl,
      theme === "dark" ? 5 : -6
    );
    const tertiaryHex = tokens.tertiaryHex ?? tokens.iconHex;
    const tertiaryHsl = tokens.tertiaryHsl ?? tokens.primaryHsl;

    root.style.setProperty("--heroui-primary", tokens.primaryHsl);
    root.style.setProperty("--heroui-primary-500", tokens.primaryHsl);
    root.style.setProperty("--heroui-primary-600", tokens.primary600Hsl);
    root.style.setProperty("--heroui-primary-foreground", tokens.primaryFgHsl);
    root.style.setProperty("--heroui-secondary", tokens.secondaryHsl);
    root.style.setProperty("--heroui-secondary-foreground", tokens.secondaryFgHsl);
    root.style.setProperty("--heroui-focus", tokens.primaryHsl);
    root.style.setProperty("--heroui-background", tokens.bgHsl);
    root.style.setProperty("--heroui-content1", tokens.content1Hsl);
    root.style.setProperty("--heroui-content2", tokens.content2Hsl);
    root.style.setProperty("--heroui-content3", tokens.content3Hsl);
    root.style.setProperty("--heroui-content4", content4Hsl);

    if (tokens.foregroundHsl) {
      root.style.setProperty("--heroui-foreground", tokens.foregroundHsl);
    } else {
      root.style.removeProperty("--heroui-foreground");
    }
    if (tokens.muted400Hsl) {
      root.style.setProperty("--heroui-default-400", tokens.muted400Hsl);
      root.style.setProperty("--heroui-default-500", tokens.muted500Hsl ?? tokens.muted400Hsl);
      root.style.setProperty("--heroui-default-600", tokens.muted600Hsl ?? tokens.muted400Hsl);
    } else {
      root.style.removeProperty("--heroui-default-400");
      root.style.removeProperty("--heroui-default-500");
      root.style.removeProperty("--heroui-default-600");
    }

    // Override des surfaces HeroUI `default-*` (Input flat, Switch off, Chip flat, Button flat)
    root.style.setProperty("--heroui-default-50", tokens.content1Hsl);
    root.style.setProperty("--heroui-default-100", tokens.content2Hsl);
    root.style.setProperty("--heroui-default-200", tokens.content3Hsl);
    root.style.setProperty("--heroui-default-300", content4Hsl);
    root.style.setProperty("--heroui-default", tokens.content3Hsl);

    root.style.setProperty("--gmcl-card-top", linearBg);
    root.style.setProperty("--gmcl-card-bottom", tokens.cardBottom);
    root.style.setProperty("--gmcl-card-bezel-bg", tokens.cardBezelBg);
    root.style.setProperty("--gmcl-card-bezel-border", tokens.cardBezelBorder);
    root.style.setProperty("--gmcl-card-spec", tokens.cardSpec);
    root.style.setProperty("--gmcl-card-ring", tokens.cardRing);
    root.style.setProperty("--gmcl-card-accent-bar", tokens.cardAccentBar);
    root.style.setProperty("--gmcl-subcard-bg", tokens.subcardBg);
    root.style.setProperty("--gmcl-accent", tokens.iconHex);
    root.style.setProperty("--gmcl-tertiary", tertiaryHex);
    root.style.setProperty("--gmcl-tertiary-hsl", tertiaryHsl);
    root.style.setProperty("--gmcl-bg-rgb", tokens.bgRgb);

    root.setAttribute(
      "data-has-accent-bar",
      tokens.cardAccentBar !== "none" ? "true" : "false"
    );
    root.setAttribute("data-theme-category", themeDef.category);
    root.setAttribute("data-split-chrome", tokens.splitChrome ?? "none");
    root.setAttribute("data-surface-style", tokens.surfaceStyle ?? "default");
    root.removeAttribute("data-card-invert");
  }, [theme, colorTheme, customThemeOverrides]);

  // Synchronisation de la langue sur <html lang="...">
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Synchronisation de la police sur <html> (Geist par défaut, commutable en web via DevMenu)
  useEffect(() => {
    document.documentElement.setAttribute(
      "data-font",
      isTauri() ? "geist" : fontFamily
    );
  }, [fontFamily]);

  // Synchronisation du style de carte (linear | bezel | tonal) sur <html>
  useEffect(() => {
    document.documentElement.setAttribute("data-card-style", cardStyle);
  }, [cardStyle]);

  // Synchronisation du style de badge (dot | hairline | squircle | glass | pill) sur <html>
  useEffect(() => {
    document.documentElement.setAttribute("data-badge-style", badgeStyle);
  }, [badgeStyle]);

  // Synchronisation du style de séparateurs (default | canvas | tonal | fade | groove | shadow | accent) sur <html>
  useEffect(() => {
    document.documentElement.setAttribute("data-divider-style", dividerStyle);
  }, [dividerStyle]);

  // Simulateur léger 2 Hz actif uniquement hors Tauri (mode navigateur dev)
  useEffect(() => {
    if (isTauri() || !hasActiveDownloads) return;
    const id = window.setInterval(() => {
      tickDownloads();
    }, 500);
    return () => window.clearInterval(id);
  }, [hasActiveDownloads, tickDownloads]);

  return (
    <MotionConfig reducedMotion="user">
    <div className="gmcl-shell h-screen w-screen flex flex-col bg-background text-foreground overflow-hidden">
      <Titlebar />

      <div className="flex-1 flex min-h-0">
        <Sidebar />

        <div className="gmcl-canvas relative flex-1 min-w-0 flex flex-col overflow-hidden">
          <main className="gmcl-main flex-1 min-w-0 overflow-y-auto px-5 sm:px-7 pt-5">
            <motion.div
              key={route === "game" ? `game-${selectedGameId ?? ""}` : route}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              className="max-w-[1440px] mx-auto"
            >
              {route === "home" && <HomePage />}
              {route === "library" && <LibraryPage />}
              {route === "catalog" && <CatalogPage />}
              {route === "game" && <GameDetailPage />}
              {route === "downloads" && <DownloadsPage />}
              {route === "sources" && <SourcesPage />}
              {route === "settings" && <SettingsPage />}
            </motion.div>
          </main>
        </div>
      </div>

      {/* Notification d'erreur de lancement */}
      {launchError && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-50 max-w-md rounded-xl border border-danger/40 bg-content1/95 backdrop-blur-md px-4 py-3 shadow-lg flex items-start gap-3 text-xs text-foreground"
        >
          <span className="mt-0.5 h-2 w-2 rounded-full bg-danger shrink-0" />
          <p className="flex-1 leading-relaxed break-words">{launchError}</p>
          <button
            type="button"
            onClick={clearLaunchError}
            className="text-default-400 hover:text-foreground font-semibold px-1"
            aria-label="Fermer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Modales globales */}
      <ReleasesModal />
      <AddLocalGameModal />
      <UpdateModal />
      {!isTauri() && <DevMenu />}
    </div>
    </MotionConfig>
  );
}
