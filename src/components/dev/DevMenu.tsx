import { useEffect, useState } from "react";
import {
  CheckCircle,
  CloudArrowDown,
  Code,
  Database,
  Gauge,
  Moon,
  Sun,
  X,
} from "@phosphor-icons/react";
import {
  BADGE_STYLE_META,
  BADGE_STYLE_ORDER,
  CARD_STYLE_LABEL,
  CARD_STYLE_ORDER,
  DIVIDER_STYLE_META,
  DIVIDER_STYLE_ORDER,
  FONT_FAMILY_META,
  FONT_FAMILY_ORDER,
  useUiStore,
} from "@/stores/useUiStore";
import { PulsingPlayIcon, StatusBadge } from "@/components/ui/StatusBadge";
import { useAppStore } from "@/stores/useAppStore";
import { useTranslation } from "@/lib/i18n";
import { isTauri } from "@/services/tauriBridge";
import type {
  DividerStyleMode,
  FpsOverlayFontSize,
  FpsOverlayMode,
  FpsOverlayPosition,
  FpsOverlaySettings,
} from "@/types/gmcl";

const DEV_FPS_COLORS = [
  "#74f058",
  "#f2f4f8",
  "#facc15",
  "#38bdf8",
  "#fb923c",
  "#fb7185",
] as const;

type DevTab = "fonts" | "dividers" | "badges" | "fps";
type FpsSimPreset = "144" | "60" | "30" | "stutter";

const FPS_SIM_BASE: Record<
  FpsSimPreset,
  { fps: number; jitter: number; lowOffset: number }
> = {
  "144": { fps: 144, jitter: 3, lowOffset: 16 },
  "60": { fps: 60, jitter: 1.5, lowOffset: 7 },
  "30": { fps: 30, jitter: 1, lowOffset: 5 },
  stutter: { fps: 96, jitter: 22, lowOffset: 54 },
};

function DividerPreview({ style }: { style: DividerStyleMode }) {
  return (
    <div
      data-divider-style={style}
      className="gmcl-shell h-9 w-full rounded-lg overflow-hidden flex flex-col bg-background border border-divider/40 pointer-events-none"
    >
      <div className="gmcl-chrome gmcl-titlebar h-2.5 w-full shrink-0 border-b border-divider/70 bg-background/85 flex items-center px-1.5 gap-1">
        <span className="w-1 h-1 rounded-full bg-default-400/70" />
        <span className="w-1 h-1 rounded-full bg-default-400/40" />
      </div>
      <div className="flex-1 flex min-h-0">
        <div className="gmcl-chrome gmcl-sidebar relative w-11 shrink-0 border-r border-divider/70 bg-background/60 p-1 flex flex-col gap-0.5">
          <span className="h-1 w-6 rounded-full bg-primary/70" />
          <span className="h-1 w-4 rounded-full bg-default-400/35" />
        </div>
        <div className="gmcl-canvas relative flex-1 min-w-0 flex overflow-hidden">
          <div className="gmcl-main flex-1 min-w-0 p-1 flex items-center gap-1">
            <span className="h-3 w-7 rounded bg-content2/80" />
            <span className="h-3 w-5 rounded bg-content2/50" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function DevMenu() {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<DevTab>("fonts");
  const [fpsPreviewPinned, setFpsPreviewPinned] = useState(false);
  const [fpsPreviewTimed, setFpsPreviewTimed] = useState(false);
  const [fpsPreset, setFpsPreset] = useState<FpsSimPreset>("144");
  const [simMetrics, setSimMetrics] = useState({
    fps: 144,
    onePercentLow: 128,
    frametimeMs: 6.9,
  });
  const { games, settings, updateSettings, setDevMockGames } = useAppStore();
  const {
    devMenuOpen,
    setDevMenuOpen,
    toggleDevMenu,
    fontFamily,
    setFontFamily,
    badgeStyle,
    setBadgeStyle,
    dividerStyle,
    setDividerStyle,
    cardStyle,
    setCardStyle,
    theme,
    toggleTheme,
  } = useUiStore();

  const webOnly = !isTauri();
  const fpsCfg: FpsOverlaySettings = settings.fpsOverlay;
  const fpsVisible = fpsPreviewPinned || fpsPreviewTimed;

  const patchFpsOverlay = (patch: Partial<FpsOverlaySettings>) => {
    updateSettings({ fpsOverlay: { ...fpsCfg, ...patch } });
  };

  useEffect(() => {
    if (!webOnly) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        toggleDevMenu();
      } else if (e.altKey && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFpsPreviewPinned((prev) => !prev);
      }
    };
    let previewTimer: number | undefined;
    const onTimedPreview = () => {
      setFpsPreviewTimed(true);
      if (previewTimer) window.clearTimeout(previewTimer);
      previewTimer = window.setTimeout(() => setFpsPreviewTimed(false), 4000);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("gmcl:dev-fps-preview", onTimedPreview);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("gmcl:dev-fps-preview", onTimedPreview);
      if (previewTimer) window.clearTimeout(previewTimer);
    };
  }, [toggleDevMenu, webOnly]);

  useEffect(() => {
    if (!webOnly || !fpsVisible) return;
    const tick = () => {
      const base = FPS_SIM_BASE[fpsPreset];
      const delta = (Math.random() - 0.5) * 2 * base.jitter;
      const fps = Math.max(12, Math.round(base.fps + delta));
      const onePercentLow = Math.max(
        8,
        Math.round(fps - base.lowOffset + (Math.random() - 0.5) * 4)
      );
      const frametimeMs = Number((1000 / fps).toFixed(1));
      setSimMetrics({ fps, onePercentLow, frametimeMs });
    };
    tick();
    const id = window.setInterval(tick, 330);
    return () => window.clearInterval(id);
  }, [webOnly, fpsVisible, fpsPreset]);

  if (!webOnly) return null;

  const overlayPosClass: Record<FpsOverlayPosition, string> = {
    "top-left": "top-3.5 left-3.5",
    "top-right": "top-3.5 right-3.5",
    "bottom-left": "bottom-3.5 left-3.5",
    "bottom-right": "bottom-3.5 right-3.5",
  };
  const overlayBgAlpha = Math.round(
    (Math.min(100, Math.max(25, fpsCfg.opacity)) / 100) * 0.85 * 100
  ) / 100;
  const overlayFontPx: Record<FpsOverlayFontSize, number> = {
    sm: 11.5,
    md: 13.5,
    lg: 16.5,
  };

  return (
    <>
      {/* Aperçu HUD FPS fidèle à la fenêtre Win32 native */}
      {fpsVisible && (
        <div
          className={`fixed ${overlayPosClass[fpsCfg.position]} z-[9999] pointer-events-none select-none flex items-center justify-center rounded-[7px] font-sans tabular-nums tracking-tight ${
            fpsCfg.showBackground ? "px-2.5 py-1" : "px-1 py-0.5"
          }`}
          style={{
            backgroundColor: fpsCfg.showBackground
              ? `rgba(11, 14, 20, ${overlayBgAlpha})`
              : "transparent",
            border: fpsCfg.showBackground
              ? "1px solid rgba(255, 255, 255, 0.16)"
              : "1px solid transparent",
            color: fpsCfg.textColor,
            fontSize: `${overlayFontPx[fpsCfg.fontSize]}px`,
            fontWeight: fpsCfg.mode === "minimal" ? 700 : 600,
            textShadow: fpsCfg.showBackground
              ? undefined
              : "0 1px 2px rgba(0, 0, 0, 0.92), 0 0 4px rgba(0, 0, 0, 0.7)",
          }}
        >
          {fpsCfg.mode === "minimal"
            ? `${simMetrics.fps} FPS`
            : `${simMetrics.fps} FPS  ·  1% ${simMetrics.onePercentLow}  ·  ${simMetrics.frametimeMs.toFixed(1)} ms`}
        </div>
      )}

      <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2">
      {devMenuOpen && (
        <div className="surface-card w-80 p-3.5 shadow-2xl space-y-3.5">
          {/* Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Code weight="fill" size="1.05em" className="accent-icon" />
              <span className="text-xs font-semibold tracking-tight">
                Dev Menu · UI Switcher
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <kbd className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-content2 text-default-500">
                Ctrl+Shift+D
              </kbd>
              <button
                type="button"
                aria-label={t("dev.close")}
                onClick={() => setDevMenuOpen(false)}
                className="w-6 h-6 rounded-lg flex items-center justify-center text-default-500 hover:bg-content2 hover:text-foreground transition-colors"
              >
                <X weight="bold" size="0.85em" />
              </button>
            </div>
          </div>

          {/* Onglets : Polices / Séparateurs / Badges / FPS */}
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-content2/70">
            <button
              type="button"
              onClick={() => setActiveTab("fonts")}
              className={`py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                activeTab === "fonts"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-default-500 hover:text-foreground"
              }`}
            >
              {t("dev.fonts", { count: FONT_FAMILY_ORDER.length })}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("dividers")}
              className={`py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                activeTab === "dividers"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-default-500 hover:text-foreground"
              }`}
            >
              {t("dev.dividers", { count: DIVIDER_STYLE_ORDER.length })}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("badges")}
              className={`py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                activeTab === "badges"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-default-500 hover:text-foreground"
              }`}
            >
              {t("dev.badges", { count: BADGE_STYLE_ORDER.length })}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("fps")}
              className={`py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                activeTab === "fps"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-default-500 hover:text-foreground"
              }`}
            >
              FPS
            </button>
          </div>

          {activeTab === "fonts" ? (
            <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-0.5">
              {FONT_FAMILY_ORDER.map((font) => {
                const active = fontFamily === font;
                const meta = FONT_FAMILY_META[font];
                return (
                  <button
                    key={font}
                    type="button"
                    onClick={() => setFontFamily(font)}
                    style={{ fontFamily: meta.stack }}
                    className={`w-full text-left p-2.5 rounded-xl transition-all space-y-1 ${
                      active
                        ? "bg-primary/15 ring-1 ring-primary"
                        : "bg-content2/60 hover:bg-content2"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {meta.label}
                      </span>
                      <span className="text-[10px] text-default-500 truncate">
                        {meta.subtitle}
                      </span>
                    </div>
                    <p className="text-[11px] text-default-600 leading-snug">
                      Cyberpunk 2077 · 142,8 Go · Installé
                    </p>
                  </button>
                );
              })}
            </div>
          ) : activeTab === "dividers" ? (
            <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-0.5">
              {DIVIDER_STYLE_ORDER.map((style) => {
                const active = dividerStyle === style;
                const meta = DIVIDER_STYLE_META[style];
                return (
                  <button
                    key={style}
                    type="button"
                    onClick={() => setDividerStyle(style)}
                    className={`w-full text-left p-2 rounded-xl transition-all space-y-1.5 ${
                      active
                        ? "bg-primary/15 ring-1 ring-primary"
                        : "bg-content2/60 hover:bg-content2"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {meta.label}
                      </span>
                      <span className="text-[10px] text-default-500 truncate">
                        {meta.subtitle}
                      </span>
                    </div>
                    <DividerPreview style={style} />
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-0.5">
              {BADGE_STYLE_ORDER.map((style) => {
                const active = badgeStyle === style;
                const meta = BADGE_STYLE_META[style];
                return (
                  <button
                    key={style}
                    type="button"
                    onClick={() => setBadgeStyle(style)}
                    className={`w-full text-left p-2 rounded-xl transition-all space-y-1.5 ${
                      active
                        ? "bg-primary/15 ring-1 ring-primary"
                        : "bg-content2/60 hover:bg-content2"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {meta.label}
                      </span>
                      <span className="text-[10px] text-default-500 truncate">
                        {meta.subtitle}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge
                        styleOverride={style}
                        tone="success"
                        icon={<CheckCircle weight="fill" size="0.95em" />}
                      >
                        {t("common.installed")}
                      </StatusBadge>
                      <StatusBadge
                        styleOverride={style}
                        tone="primary"
                        pulse
                        icon={<PulsingPlayIcon size="1em" />}
                      >
                        {t("card.running")}
                      </StatusBadge>
                      <StatusBadge
                        styleOverride={style}
                        tone="default"
                        mono
                        icon={<CloudArrowDown weight="fill" size="0.95em" />}
                        tooltip={t("card.notInstalledSources", { count: 3, unit: t("common.sources") })}
                      >
                        3 {t("common.sources")}
                      </StatusBadge>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Onglet FPS Overlay Preview */}
          {activeTab === "fps" && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-content2/50 border border-divider/60">
                <div className="flex items-center gap-2">
                  <Gauge weight="fill" size="1.1em" className="accent-icon" />
                  <div>
                    <div className="text-[11px] font-semibold">Preview HUD FPS</div>
                    <div className="text-[9.5px] text-default-500">
                      Alt+Shift+F pour toggle
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFpsPreviewPinned((p) => !p)}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold transition-colors ${
                    fpsVisible
                      ? "bg-primary text-primary-foreground"
                      : "bg-content2 text-default-500 hover:text-foreground"
                  }`}
                >
                  {fpsVisible ? "Actif" : "Afficher"}
                </button>
              </div>

              {/* Profil simulé */}
              <div className="space-y-1">
                <div className="text-[10px] font-medium text-default-500">
                  Cadence simulée
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(["144", "60", "30", "stutter"] as FpsSimPreset[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setFpsPreset(p);
                        setFpsPreviewPinned(true);
                      }}
                      className={`py-1 rounded-lg text-[10px] font-mono font-semibold transition-colors ${
                        fpsPreset === p
                          ? "bg-primary text-primary-foreground"
                          : "bg-content2 text-default-500 hover:text-foreground"
                      }`}
                    >
                      {p === "stutter" ? "Stutter" : `${p}`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Style & Contraste */}
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: "minimal" as FpsOverlayMode, label: "Minimal" },
                    { id: "detailed" as FpsOverlayMode, label: "Détaillé" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      patchFpsOverlay({ mode: m.id });
                      setFpsPreviewPinned(true);
                    }}
                    className={`py-1.5 rounded-lg text-[10.5px] font-semibold transition-colors ${
                      fpsCfg.mode === m.id
                        ? "bg-primary text-primary-foreground"
                        : "bg-content2 text-default-500 hover:text-foreground"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* Position 4 coins */}
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: "top-left" as FpsOverlayPosition, label: "Haut-Gauche" },
                    { id: "top-right" as FpsOverlayPosition, label: "Haut-Droite" },
                    { id: "bottom-left" as FpsOverlayPosition, label: "Bas-Gauche" },
                    { id: "bottom-right" as FpsOverlayPosition, label: "Bas-Droite" },
                  ] as const
                ).map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => {
                      patchFpsOverlay({ position: pos.id });
                      setFpsPreviewPinned(true);
                    }}
                    className={`py-1 rounded-lg text-[10px] font-medium transition-colors ${
                      fpsCfg.position === pos.id
                        ? "bg-primary/20 text-primary border border-primary/50"
                        : "bg-content2/70 text-default-500 hover:text-foreground border border-transparent"
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>

              {/* Taille */}
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: "sm" as FpsOverlayFontSize, label: "Petit" },
                    { id: "md" as FpsOverlayFontSize, label: "Moyen" },
                    { id: "lg" as FpsOverlayFontSize, label: "Grand" },
                  ] as const
                ).map((sz) => (
                  <button
                    key={sz.id}
                    type="button"
                    onClick={() => {
                      patchFpsOverlay({ fontSize: sz.id });
                      setFpsPreviewPinned(true);
                    }}
                    className={`py-1 rounded-lg text-[10px] font-medium transition-colors ${
                      fpsCfg.fontSize === sz.id
                        ? "bg-primary text-primary-foreground"
                        : "bg-content2 text-default-500 hover:text-foreground"
                    }`}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>

              {/* Couleurs */}
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  {DEV_FPS_COLORS.map((hex) => {
                    const active =
                      fpsCfg.textColor.toLowerCase() === hex.toLowerCase();
                    return (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => {
                          patchFpsOverlay({
                            textColor: hex,
                            highContrast: hex === "#74f058",
                          });
                          setFpsPreviewPinned(true);
                        }}
                        className={`w-5 h-5 rounded-full border-2 transition-transform ${
                          active
                            ? "scale-110 border-primary"
                            : "border-white/20 hover:scale-105"
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
                <label className="w-5 h-5 rounded-full border border-divider overflow-hidden cursor-pointer bg-content2">
                  <input
                    type="color"
                    value={fpsCfg.textColor}
                    onChange={(e) => {
                      patchFpsOverlay({
                        textColor: e.target.value,
                        highContrast: false,
                      });
                      setFpsPreviewPinned(true);
                    }}
                    className="w-7 h-7 cursor-pointer border-0 p-0 bg-transparent"
                  />
                </label>
              </div>

              {/* Fond & Opacité */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    patchFpsOverlay({ showBackground: !fpsCfg.showBackground });
                    setFpsPreviewPinned(true);
                  }}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold transition-colors shrink-0 ${
                    fpsCfg.showBackground
                      ? "bg-primary/20 text-primary border border-primary/40"
                      : "bg-content2 text-default-500 border border-transparent"
                  }`}
                >
                  {fpsCfg.showBackground ? "Fond : Oui" : "Sans fond"}
                </button>
                <div className="flex items-center gap-1.5 flex-1">
                  <input
                    type="range"
                    min={25}
                    max={100}
                    step={5}
                    disabled={!fpsCfg.showBackground}
                    value={fpsCfg.opacity}
                    onChange={(e) => {
                      patchFpsOverlay({ opacity: Number(e.target.value) });
                      setFpsPreviewPinned(true);
                    }}
                    className="w-full accent-primary cursor-pointer disabled:opacity-40"
                  />
                  <span className="font-mono text-[10px] text-default-500 w-7 text-right">
                    {fpsCfg.opacity}%
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Données mock : bibliothèque */}
          <div className="pt-2 border-t border-divider flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10px] font-medium text-default-500">
              <Database weight="fill" size="1.05em" className="accent-icon" />
              <span>Mock jeux</span>
              <span className="font-mono tabular-nums opacity-70">
                ({games.length})
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDevMockGames("mock")}
                className={`px-2 py-1 rounded-lg text-[10px] font-medium transition-colors ${
                  games.length > 0
                    ? "bg-primary text-primary-foreground"
                    : "bg-content2 text-default-500 hover:text-foreground"
                }`}
              >
                Mock
              </button>
              <button
                type="button"
                onClick={() => setDevMockGames("empty")}
                className={`px-2 py-1 rounded-lg text-[10px] font-medium transition-colors ${
                  games.length === 0
                    ? "bg-primary text-primary-foreground"
                    : "bg-content2 text-default-500 hover:text-foreground"
                }`}
              >
                Aucun jeu
              </button>
            </div>
          </div>

          {/* Raccourcis rapides : Cartes & Thème */}
          <div className="pt-2 border-t border-divider flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {CARD_STYLE_ORDER.map((cs) => (
                <button
                  key={cs}
                  type="button"
                  onClick={() => setCardStyle(cs)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-medium transition-colors ${
                    cardStyle === cs
                      ? "bg-primary text-primary-foreground"
                      : "bg-content2 text-default-500 hover:text-foreground"
                  }`}
                >
                  {CARD_STYLE_LABEL[cs]}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              className="px-2 py-1 rounded-lg bg-content2 hover:bg-content3 text-[10px] font-medium text-foreground flex items-center gap-1 transition-colors"
            >
              {theme === "dark" ? (
                <>
                  <Sun weight="fill" size="1em" className="accent-icon" />
                  {t("settings.mode.light")}
                </>
              ) : (
                <>
                  <Moon weight="fill" size="1em" className="accent-icon" />
                  {t("settings.mode.dark")}
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Bouton flottant discret */}
      <button
        type="button"
        onClick={toggleDevMenu}
        className={`h-8 px-3 rounded-full text-[11px] font-mono font-semibold flex items-center gap-1.5 backdrop-blur-md border shadow-lg transition-all ${
          devMenuOpen
            ? "bg-primary text-primary-foreground border-primary"
            : "bg-content1/90 hover:bg-content2 text-foreground border-divider"
        }`}
      >
        <Code weight="fill" size="1.05em" />
        <span>DEV</span>
        <span className="opacity-65">· {FONT_FAMILY_META[fontFamily].label}</span>
      </button>
      </div>
    </>
  );
}
