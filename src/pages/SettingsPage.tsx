import { useEffect, useState } from "react";
import {
  Button,
  Card,
  CardBody,
  Chip,
  Input,
  Progress,
  Select,
  SelectItem,
  Switch,
  Tab,
  Tabs,
} from "@heroui/react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CloudSavesSettingsCard } from "@/components/settings/CloudSavesSettingsCard";
import { LogsCard } from "@/components/settings/LogsCard";
import {
  ArrowCircleUp,
  ArrowSquareOut,
  ArrowsClockwise,
  CheckCircle,
  DownloadSimple,
  Eye,
  Gauge,
  Globe,
  Images,
  Layout,
  Lightning,
  Moon,
  Palette,
  ShieldCheck,
  Stack,
  Sun,
} from "@phosphor-icons/react";
import { useAppStore } from "@/stores/useAppStore";
import { CARD_STYLE_ORDER, useUiStore } from "@/stores/useUiStore";
import { RELEASES_PAGE_URL, useUpdateStore } from "@/stores/useUpdateStore";
import { useTranslation } from "@/lib/i18n";
import { formatBytes } from "@/lib/format";
import {
  isTauri,
  nativeDebridTestAccount,
  nativeFpsGetStatus,
  nativeFpsGrantEtwPermission,
  nativeFpsPreviewOverlay,
  openExternal,
  pickDirectory,
  sgdbGetStatus,
  sgdbSaveApiKey,
  sgdbTestConnection,
  type FpsMonitorStatus,
  type SgdbStatus,
} from "@/services/tauriBridge";
import {
  COLOR_THEMES,
  getColorTheme,
  type ColorThemeId,
  type ThemeCategory,
} from "@/lib/themes";
import { getThemeOverrideKey, resolveThemeTokens } from "@/lib/themeColorUtils";
import { ThemeColorEditor } from "@/components/settings/ThemeColorEditor";
import type {
  FpsOverlayFontSize,
  FpsOverlayMode,
  FpsOverlayPosition,
  FpsOverlayScope,
  FpsOverlaySettings,
  Locale,
} from "@/types/gmcl";

const FPS_COLOR_PRESETS = [
  { hex: "#74f058", label: "Steam" },
  { hex: "#f2f4f8", label: "Blanc" },
  { hex: "#facc15", label: "Jaune" },
  { hex: "#38bdf8", label: "Cyan" },
  { hex: "#fb923c", label: "Orange" },
  { hex: "#fb7185", label: "Corail" },
] as const;

export function SettingsPage() {
  const { debridAccounts, updateDebrid, settings, updateSettings } =
    useAppStore();
  const {
    theme,
    setTheme,
    colorTheme,
    setColorTheme,
    customThemeOverrides,
    cardStyle,
    setCardStyle,
    dividerStyle,
    setDividerStyle,
    dimFreeToPlay,
    setDimFreeToPlay,
    dimUnavailable,
    setDimUnavailable,
    deprioritizeFreeToPlay,
    setDeprioritizeFreeToPlay,
    hideFreeToPlayInTrending,
    setHideFreeToPlayInTrending,
  } = useUiStore();
  const { t, locale, setLocale } = useTranslation();
  const {
    status: updateStatus,
    currentVersion,
    availableVersion,
    downloadedBytes,
    totalBytes,
    progressPct: updateProgressPct,
    lastCheckedAt,
    error: updateError,
    autoCheck: autoCheckUpdates,
    checkForUpdate,
    downloadAndInstall,
    openModal: openUpdateModal,
    setAutoCheck: setAutoCheckUpdates,
  } = useUpdateStore();
  const [themeFilter, setThemeFilter] = useState<"all" | ThemeCategory>("all");
  const [testingDebridId, setTestingDebridId] = useState<string | null>(null);
  const [fpsStatus, setFpsStatus] = useState<FpsMonitorStatus | null>(null);
  const [etwFeedback, setEtwFeedback] = useState<string | null>(null);
  const [grantingEtw, setGrantingEtw] = useState(false);
  const [sgdbStatus, setSgdbStatus] = useState<SgdbStatus | null>(null);
  const [sgdbApiKeyInput, setSgdbApiKeyInput] = useState("");
  const [sgdbTesting, setSgdbTesting] = useState(false);
  const [sgdbFeedback, setSgdbFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void sgdbGetStatus(settings.sgdbProxyUrl).then(setSgdbStatus);
  }, [settings.sgdbProxyUrl]);

  useEffect(() => {
    void nativeFpsGetStatus().then((st) => {
      if (st) setFpsStatus(st);
    });
  }, []);

  const fpsCfg: FpsOverlaySettings = settings.fpsOverlay;
  const patchFpsOverlay = (patch: Partial<FpsOverlaySettings>) => {
    updateSettings({ fpsOverlay: { ...fpsCfg, ...patch } });
  };

  const themeCategoryLabels: Record<"all" | ThemeCategory, string> = {
    all: t("settings.themes.cat.all"),
    classic: t("settings.themes.cat.classic"),
    bw: t("settings.themes.cat.bw"),
    bicolor: t("settings.themes.cat.bicolor"),
    tricolor: t("settings.themes.cat.tricolor"),
  };

  const cardStyleLabels = {
    linear: t("settings.cardStyle.linear"),
    bezel: t("settings.cardStyle.bezel"),
    tonal: t("settings.cardStyle.tonal"),
  } as const;

  const accentIconClass = "accent-icon";
  const visibleThemes =
    themeFilter === "all"
      ? COLOR_THEMES
      : COLOR_THEMES.filter((t) => t.category === themeFilter);
  const activeThemeDef = getColorTheme(colorTheme);
  const activeThemePreview = resolveThemeTokens(
    activeThemeDef,
    theme,
    customThemeOverrides[getThemeOverrideKey(activeThemeDef.id, theme)]
  );

  return (
    <div className="space-y-5 pb-8 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t("settings.title")}</h1>
          <p className="text-xs text-default-500">
            {t("settings.subtitle")}
          </p>
        </div>

        {/* Sélecteur rapide de langue toujours accessible */}
        <div className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-content2/90">
          <Globe weight="fill" size="1em" className={`${accentIconClass} ml-1.5`} />
          {(
            [
              { id: "en" as Locale, label: "English" },
              { id: "fr" as Locale, label: "Français" },
            ] as const
          ).map((lang) => (
            <button
              key={lang.id}
              type="button"
              onClick={() => setLocale(lang.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                locale === lang.id
                  ? "bg-primary text-primary-foreground"
                  : "text-default-500 hover:text-foreground"
              }`}
            >
              {lang.label}
            </button>
          ))}
        </div>
      </div>

      <Tabs
        size="sm"
        classNames={{
          tabList: "bg-content2/90 p-1 rounded-xl",
          cursor: "!bg-primary shadow-none",
          tabContent: "group-data-[selected=true]:!text-primary-foreground font-medium",
        }}
      >
        {/* Onglet Débrideurs */}
        <Tab key="debrid" title={t("settings.tab.debrid")}>
          <div className="space-y-3 pt-2">
            {debridAccounts.map((acc) => (
              <Card key={acc.id} shadow="none" className="surface-card">
                <CardBody className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Lightning weight="fill" size="1.2em" className={accentIconClass} />
                      <div>
                        <div className="text-sm font-semibold">{acc.name}</div>
                        <div className="text-[11px] text-default-500">
                          {acc.planLabel}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <StatusBadge
                        tone={acc.status === "connected" ? "success" : "default"}
                      >
                        {acc.status === "connected"
                          ? t("settings.debrid.connected")
                          : t("settings.debrid.disconnected")}
                      </StatusBadge>
                      <Switch
                        size="sm"
                        isSelected={acc.enabled}
                        onValueChange={(v) => updateDebrid(acc.id, { enabled: v })}
                        aria-label={t("settings.debrid.enable", { name: acc.name })}
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      size="sm"
                      variant="flat"
                      type="password"
                      placeholder={t("settings.debrid.apiKeyPlaceholder", { name: acc.name })}
                      value={acc.apiKey}
                      onValueChange={(v) => updateDebrid(acc.id, { apiKey: v })}
                      classNames={{ input: "font-mono text-xs" }}
                    />
                    <Button
                      size="sm"
                      color="primary"
                      className="shrink-0"
                      isLoading={testingDebridId === acc.id}
                      onPress={async () => {
                        if (isTauri()) {
                          setTestingDebridId(acc.id);
                          try {
                            const res = await nativeDebridTestAccount(acc.id, acc.apiKey);
                            updateDebrid(acc.id, {
                              status: res.connected ? "connected" : "disconnected",
                              planLabel: res.error
                                ? `${res.planLabel} (${res.error})`
                                : res.planLabel,
                              enabled: res.connected,
                            });
                          } catch (err) {
                            updateDebrid(acc.id, {
                              status: "disconnected",
                              planLabel:
                                err instanceof Error ? err.message : "Erreur de connexion",
                              enabled: false,
                            });
                          } finally {
                            setTestingDebridId(null);
                          }
                          return;
                        }
                        updateDebrid(acc.id, {
                          status: acc.apiKey.trim() ? "connected" : "disconnected",
                          planLabel: acc.apiKey.trim()
                            ? t("settings.debrid.proConnected")
                            : t("settings.debrid.notConfigured"),
                          enabled: Boolean(acc.apiKey.trim()),
                        });
                      }}
                    >
                      {t("settings.debrid.test")}
                    </Button>
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>
        </Tab>

        {/* Onglet Moteur */}
        <Tab key="engine" title={t("settings.tab.engine")}>
          <Card shadow="none" className="surface-card mt-2">
            <CardBody className="p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-end gap-2">
                  <Input
                    size="sm"
                    label={t("settings.engine.downloadDir")}
                    variant="flat"
                    value={settings.defaultDownloadDir}
                    onValueChange={(v) => updateSettings({ defaultDownloadDir: v })}
                    className="flex-1"
                    classNames={{ input: "font-mono text-xs" }}
                  />
                  {isTauri() && (
                    <Button
                      size="sm"
                      variant="flat"
                      className="h-12 shrink-0"
                      onPress={() => {
                        void pickDirectory(settings.defaultDownloadDir || undefined).then(
                          (dir) => {
                            if (dir) updateSettings({ defaultDownloadDir: dir });
                          }
                        );
                      }}
                    >
                      Parcourir
                    </Button>
                  )}
                </div>
                <Input
                  size="sm"
                  type="number"
                  label={t("settings.engine.connections")}
                  variant="flat"
                  value={String(settings.aria2Connections)}
                  onValueChange={(v) =>
                    updateSettings({
                      aria2Connections: Math.max(1, Math.min(32, Number(v) || 16)),
                    })
                  }
                  classNames={{ input: "font-mono tabular-nums" }}
                />
                <Input
                  size="sm"
                  type="number"
                  label={t("settings.engine.speedLimit")}
                  variant="flat"
                  value={String(settings.speedLimitMbps)}
                  onValueChange={(v) =>
                    updateSettings({ speedLimitMbps: Math.max(0, Number(v) || 0) })
                  }
                  classNames={{ input: "font-mono tabular-nums" }}
                />
              </div>

              <div className="space-y-2 pt-1">
                {[
                  {
                    key: "autoExtract" as const,
                    title: t("settings.engine.autoExtract.title"),
                    desc: t("settings.engine.autoExtract.desc"),
                  },
                  {
                    key: "deleteArchiveAfterExtract" as const,
                    title: t("settings.engine.deleteArchive.title"),
                    desc: t("settings.engine.deleteArchive.desc"),
                  },
                  {
                    key: "minimizeToTray" as const,
                    title: t("settings.engine.minimizeToTray.title"),
                    desc: t("settings.engine.minimizeToTray.desc"),
                  },
                ].map((opt) => (
                  <div
                    key={opt.key}
                    className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-4"
                  >
                    <div>
                      <div className="text-xs font-semibold flex items-center gap-1.5">
                        <DownloadSimple
                          weight="fill"
                          size="1.05em"
                          className={accentIconClass}
                        />
                        {opt.title}
                      </div>
                      <div className="text-[11px] text-default-500">{opt.desc}</div>
                    </div>
                    <Switch
                      size="sm"
                      isSelected={settings[opt.key]}
                      onValueChange={(v) => updateSettings({ [opt.key]: v })}
                    />
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>
        </Tab>

        {/* Onglet Cloud Saves */}
        <Tab key="cloud" title={t("settings.tab.cloud")}>
          <CloudSavesSettingsCard accentIconClass={accentIconClass} />
        </Tab>

        {/* Onglet Apparence */}
        <Tab key="appearance" title={t("settings.tab.appearance")}>
          <div className="space-y-4 pt-2">
            <Card shadow="none" className="surface-card">
              <CardBody className="p-4 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-sm font-semibold flex items-center gap-2">
                    <Palette weight="fill" size="1.15em" className={accentIconClass} />
                    {t("settings.themes.title")}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {(["all", "classic", "bw", "bicolor", "tricolor"] as const).map(
                      (cat) => (
                        <Chip
                          key={cat}
                          size="sm"
                          variant={themeFilter === cat ? "solid" : "flat"}
                          color={themeFilter === cat ? "primary" : "default"}
                          className="cursor-pointer h-6 text-[11px]"
                          onClick={() => setThemeFilter(cat)}
                        >
                          {themeCategoryLabels[cat]}
                        </Chip>
                      )
                    )}
                  </div>
                </div>

                <Select
                  aria-label={t("settings.themes.title")}
                  placeholder={t("settings.themes.title")}
                  selectedKeys={
                    visibleThemes.some((ct) => ct.id === colorTheme)
                      ? [colorTheme]
                      : []
                  }
                  onSelectionChange={(keys) => {
                    const first = Array.from(keys)[0];
                    if (typeof first === "string") {
                      setColorTheme(first as ColorThemeId);
                    }
                  }}
                  variant="bordered"
                  size="sm"
                  classNames={{
                    trigger: "surface-subcard h-12 rounded-xl border-default-200/40",
                    popoverContent: "surface-card rounded-xl border border-default-200/40",
                  }}
                  renderValue={() => (
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex items-center gap-1 shrink-0">
                        <span
                          className="w-3 h-3 rounded-full ring-1 ring-black/15"
                          style={{ backgroundColor: `hsl(${activeThemePreview.primaryHsl})` }}
                        />
                        <span
                          className="w-3 h-3 rounded-full ring-1 ring-black/15"
                          style={{ backgroundColor: activeThemePreview.iconHex }}
                        />
                        {activeThemePreview.tertiaryHex && (
                          <span
                            className="w-3 h-3 rounded-full ring-1 ring-black/15"
                            style={{ backgroundColor: activeThemePreview.tertiaryHex }}
                          />
                        )}
                      </span>
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground truncate">
                          {activeThemeDef.name}
                        </span>
                        <span className="text-[11px] text-default-500 truncate hidden sm:inline">
                          {activeThemeDef.tagline}
                        </span>
                      </div>
                    </div>
                  )}
                >
                  {visibleThemes.map((ct) => {
                    const preview = resolveThemeTokens(
                      ct,
                      theme,
                      customThemeOverrides[getThemeOverrideKey(ct.id, theme)]
                    );
                    const chromeBg =
                      preview.splitChrome === "dark-chrome"
                        ? "#111113"
                        : preview.splitChrome === "obsidian-chrome"
                          ? "#070709"
                          : `hsl(${preview.content2Hsl})`;
                    return (
                      <SelectItem key={ct.id} textValue={`${ct.name} ${ct.tagline}`}>
                        <div className="flex items-center justify-between gap-3 py-0.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-8 h-5 rounded-md shrink-0 flex overflow-hidden"
                              style={{
                                backgroundColor: `rgb(${preview.bgRgb})`,
                                boxShadow: `0 0 0 1px ${preview.cardRing}`,
                              }}
                            >
                              <span
                                className="w-2.5 h-full shrink-0"
                                style={{ backgroundColor: chromeBg }}
                              />
                              <span className="flex-1 flex items-center justify-center gap-0.5 px-0.5">
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: `hsl(${preview.primaryHsl})` }}
                                />
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: preview.iconHex }}
                                />
                              </span>
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-foreground truncate">
                                {ct.name}
                              </div>
                              <div className="text-[10px] text-default-500 truncate">
                                {ct.tagline}
                              </div>
                            </div>
                          </div>
                          {colorTheme === ct.id && (
                            <CheckCircle
                              weight="fill"
                              size="1em"
                              className="text-primary shrink-0"
                            />
                          )}
                        </div>
                      </SelectItem>
                    );
                  })}
                </Select>

                <ThemeColorEditor accentIconClass={accentIconClass} />
              </CardBody>
            </Card>

            <Card shadow="none" className="surface-card">
              <CardBody className="p-4 space-y-3">
                <div className="text-sm font-semibold">{t("settings.mode.title")}</div>
                <div className="grid grid-cols-2 gap-3">
                  {(["dark", "light"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setTheme(mode)}
                      className={`surface-subcard rounded-xl p-3 flex items-center justify-between text-sm font-medium transition-all ${
                        theme === mode ? "ring-2 ring-primary" : ""
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        {mode === "dark" ? (
                          <Moon weight="fill" size="1.15em" className={accentIconClass} />
                        ) : (
                          <Sun weight="fill" size="1.15em" className={accentIconClass} />
                        )}
                        {mode === "dark" ? t("settings.mode.dark") : t("settings.mode.light")}
                      </span>
                      {theme === mode && (
                        <CheckCircle weight="fill" size="1.15em" className="text-primary" />
                      )}
                    </button>
                  ))}
                </div>
              </CardBody>
            </Card>

            <Card shadow="none" className="surface-card">
              <CardBody className="p-4 space-y-3">
                <div className="text-sm font-semibold flex items-center gap-2">
                  <Stack weight="fill" size="1.15em" className={accentIconClass} />
                  {t("settings.cardStyle.title")}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {CARD_STYLE_ORDER.map((style) => (
                    <button
                      key={style}
                      type="button"
                      onClick={() => setCardStyle(style)}
                      className={`surface-subcard rounded-xl p-3.5 text-left transition-all ${
                        cardStyle === style ? "ring-2 ring-primary" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm font-semibold">
                          {cardStyleLabels[style]}
                        </span>
                        {cardStyle === style && (
                          <CheckCircle weight="fill" size="1.1em" className="text-primary" />
                        )}
                      </div>
                      <p className="text-[11px] text-default-500">
                        {style === "linear"
                          ? t("settings.cardStyle.linearDesc")
                          : style === "bezel"
                            ? t("settings.cardStyle.bezelDesc")
                            : t("settings.cardStyle.tonalDesc")}
                      </p>
                    </button>
                  ))}
                </div>
              </CardBody>
            </Card>

            <Card shadow="none" className="surface-card">
              <CardBody className="p-4 space-y-3">
                <div className="text-sm font-semibold flex items-center gap-2">
                  <Layout weight="fill" size="1.15em" className={accentIconClass} />
                  {t("settings.divider.title")}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        id: "canvas" as const,
                        label: t("settings.divider.canvas"),
                        desc: t("settings.divider.canvasDesc"),
                      },
                      {
                        id: "default" as const,
                        label: t("settings.divider.default"),
                        desc: t("settings.divider.defaultDesc"),
                      },
                    ] as const
                  ).map((opt) => {
                    const active = dividerStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDividerStyle(opt.id)}
                        className={`surface-subcard rounded-xl p-3.5 text-left transition-all space-y-2.5 ${
                          active ? "ring-2 ring-primary" : ""
                        }`}
                      >
                        <div
                          data-divider-style={opt.id}
                          className="gmcl-shell h-11 w-full rounded-lg overflow-hidden flex flex-col bg-background border border-divider/40 pointer-events-none"
                        >
                          <div className="gmcl-chrome gmcl-titlebar h-3 w-full shrink-0 border-b border-divider/70 bg-background/85 flex items-center px-2 gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-default-400/70" />
                            <span className="w-1.5 h-1.5 rounded-full bg-default-400/40" />
                          </div>
                          <div className="flex-1 flex min-h-0">
                            <div className="gmcl-chrome gmcl-sidebar relative w-12 shrink-0 border-r border-divider/70 bg-background/60 p-1.5 flex flex-col gap-1">
                              <span className="h-1 w-7 rounded-full bg-primary/75" />
                              <span className="h-1 w-5 rounded-full bg-default-400/35" />
                            </div>
                            <div className="gmcl-canvas relative flex-1 min-w-0 flex overflow-hidden">
                              <div className="gmcl-main flex-1 min-w-0 p-1.5 flex items-center gap-1">
                                <span className="h-3.5 w-8 rounded bg-content2/80" />
                                <span className="h-3.5 w-6 rounded bg-content2/50" />
                              </div>
                            </div>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-0.5">
                            <span className="text-sm font-semibold">{opt.label}</span>
                            {active && (
                              <CheckCircle
                                weight="fill"
                                size="1.1em"
                                className="text-primary"
                              />
                            )}
                          </div>
                          <p className="text-[11px] text-default-500">{opt.desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </CardBody>
            </Card>

            <Card shadow="none" className="surface-card">
              <CardBody className="p-4 space-y-3">
                <div className="text-sm font-semibold flex items-center gap-2">
                  <Eye weight="fill" size="1.15em" className={accentIconClass} />
                  {t("settings.cards.title")}
                </div>
                <div className="space-y-2">
                  <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold">
                        {t("settings.cards.dimF2p.title")}
                      </div>
                      <div className="text-[11px] text-default-500">
                        {t("settings.cards.dimF2p.desc")}
                      </div>
                    </div>
                    <Switch
                      size="sm"
                      isSelected={dimFreeToPlay}
                      onValueChange={setDimFreeToPlay}
                      aria-label={t("settings.cards.dimF2p.title")}
                    />
                  </div>
                  <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold">
                        {t("settings.cards.dimUnavailable.title")}
                      </div>
                      <div className="text-[11px] text-default-500">
                        {t("settings.cards.dimUnavailable.desc")}
                      </div>
                    </div>
                    <Switch
                      size="sm"
                      isSelected={dimUnavailable}
                      onValueChange={setDimUnavailable}
                      aria-label={t("settings.cards.dimUnavailable.title")}
                    />
                  </div>
                  <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold">
                        {t("settings.cards.deprioritizeF2p.title")}
                      </div>
                      <div className="text-[11px] text-default-500">
                        {t("settings.cards.deprioritizeF2p.desc")}
                      </div>
                    </div>
                    <Switch
                      size="sm"
                      isSelected={deprioritizeFreeToPlay}
                      onValueChange={setDeprioritizeFreeToPlay}
                      aria-label={t("settings.cards.deprioritizeF2p.title")}
                    />
                  </div>
                  <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold">
                        {t("settings.cards.hideF2pTrending.title")}
                      </div>
                      <div className="text-[11px] text-default-500">
                        {t("settings.cards.hideF2pTrending.desc")}
                      </div>
                    </div>
                    <Switch
                      size="sm"
                      isSelected={hideFreeToPlayInTrending}
                      onValueChange={setHideFreeToPlayInTrending}
                      aria-label={t("settings.cards.hideF2pTrending.title")}
                    />
                  </div>
                </div>
              </CardBody>
            </Card>

            {/* Overlay FPS */}
            <Card shadow="none" className="surface-card">
              <CardBody className="p-4 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold flex items-center gap-2">
                      <Gauge weight="fill" size="1.15em" className={accentIconClass} />
                      {t("settings.overlay.title")}
                    </div>
                    <p className="text-[11px] text-default-500 mt-0.5">
                      {t("settings.overlay.desc")}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {fpsStatus && (
                      <StatusBadge
                        tone={
                          fpsStatus.presentmonFound && fpsStatus.hasEtwPermission
                            ? "success"
                            : "warning"
                        }
                      >
                        {!fpsStatus.presentmonFound
                          ? "PresentMon ?"
                          : fpsStatus.hasEtwPermission
                            ? t("settings.overlay.etwReady")
                            : t("settings.overlay.etwMissing")}
                      </StatusBadge>
                    )}
                    <Button
                      size="sm"
                      variant="flat"
                      className="text-xs font-medium"
                      onPress={() => void nativeFpsPreviewOverlay()}
                    >
                      {t("settings.overlay.preview")}
                    </Button>
                  </div>
                </div>

                {/* Alerte permissions ETW si non configurées */}
                {fpsStatus && !fpsStatus.presentmonFound && (
                  <div className="rounded-xl p-3 bg-danger/10 text-danger text-xs">
                    {t("settings.overlay.binaryMissing")}
                  </div>
                )}

                {fpsStatus && fpsStatus.presentmonFound && !fpsStatus.hasEtwPermission && (
                  <div className="surface-subcard rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 border border-warning/30">
                    <div className="space-y-0.5 flex-1 min-w-[220px]">
                      <div className="text-xs font-semibold flex items-center gap-1.5 text-warning">
                        <ShieldCheck weight="fill" size="1.1em" />
                        {t("settings.overlay.etwMissing")}
                      </div>
                      <p className="text-[11px] text-default-500">
                        {t("settings.overlay.etwMissingDesc")}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      color="warning"
                      variant="flat"
                      isLoading={grantingEtw}
                      className="text-xs font-semibold"
                      onPress={async () => {
                        setGrantingEtw(true);
                        setEtwFeedback(null);
                        try {
                          const msg = await nativeFpsGrantEtwPermission();
                          setEtwFeedback(msg);
                          const st = await nativeFpsGetStatus();
                          if (st) setFpsStatus(st);
                        } catch (err) {
                          setEtwFeedback(String(err));
                        } finally {
                          setGrantingEtw(false);
                        }
                      }}
                    >
                      {t("settings.overlay.etwGrant")}
                    </Button>
                  </div>
                )}

                {etwFeedback && (
                  <div className="rounded-xl p-2.5 bg-content2/80 text-[11px] text-default-600">
                    {etwFeedback}
                  </div>
                )}

                {/* Activation principale */}
                <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-semibold">
                      {t("settings.overlay.enable.title")}
                    </div>
                    <div className="text-[11px] text-default-500">
                      {t("settings.overlay.enable.desc")}
                    </div>
                  </div>
                  <Switch
                    size="sm"
                    isSelected={fpsCfg.enabled}
                    onValueChange={(v) => patchFpsOverlay({ enabled: v })}
                  />
                </div>

                {/* Portée de détection */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold">
                    {t("settings.overlay.scope.title")}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: "gmcl" as FpsOverlayScope,
                          title: t("settings.overlay.scope.gmcl"),
                          desc: t("settings.overlay.scope.gmclDesc"),
                        },
                        {
                          id: "all" as FpsOverlayScope,
                          title: t("settings.overlay.scope.all"),
                          desc: t("settings.overlay.scope.allDesc"),
                        },
                      ] as const
                    ).map((item) => {
                      const active = fpsCfg.scope === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => patchFpsOverlay({ scope: item.id })}
                          className={`text-left rounded-xl p-3 transition-all border ${
                            active
                              ? "border-primary bg-primary/10"
                              : "border-transparent surface-subcard hover:border-default-300/40"
                          }`}
                        >
                          <div className="text-xs font-semibold">{item.title}</div>
                          <div className="text-[11px] text-default-500 mt-0.5">
                            {item.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Style & Position */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <div className="text-xs font-semibold">
                      {t("settings.overlay.mode.title")}
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {(
                        [
                          {
                            id: "minimal" as FpsOverlayMode,
                            label: t("settings.overlay.mode.minimal"),
                            sample: "144 FPS",
                          },
                          {
                            id: "detailed" as FpsOverlayMode,
                            label: t("settings.overlay.mode.detailed"),
                            sample: "144 FPS  ·  1% 128  ·  6.9 ms",
                          },
                        ] as const
                      ).map((m) => {
                        const active = fpsCfg.mode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => patchFpsOverlay({ mode: m.id })}
                            className={`text-left rounded-xl p-2.5 transition-all border flex items-center justify-between gap-2 ${
                              active
                                ? "border-primary bg-primary/10"
                                : "border-transparent surface-subcard hover:border-default-300/40"
                            }`}
                          >
                            <span className="text-xs font-medium">{m.label}</span>
                            <span
                              className="text-[11px] font-mono px-2 py-0.5 rounded-md"
                              style={{
                                backgroundColor: fpsCfg.showBackground
                                  ? `rgba(11, 14, 20, ${Math.round((fpsCfg.opacity / 100) * 85) / 100})`
                                  : "transparent",
                                color: fpsCfg.textColor,
                                textShadow: fpsCfg.showBackground
                                  ? undefined
                                  : "0 1px 2px rgba(0,0,0,0.9)",
                              }}
                            >
                              {m.sample}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Grille 4 coins */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold">
                      {t("settings.overlay.position.title")}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          {
                            id: "top-left" as FpsOverlayPosition,
                            label: t("settings.overlay.pos.topLeft"),
                          },
                          {
                            id: "top-right" as FpsOverlayPosition,
                            label: t("settings.overlay.pos.topRight"),
                          },
                          {
                            id: "bottom-left" as FpsOverlayPosition,
                            label: t("settings.overlay.pos.bottomLeft"),
                          },
                          {
                            id: "bottom-right" as FpsOverlayPosition,
                            label: t("settings.overlay.pos.bottomRight"),
                          },
                        ] as const
                      ).map((pos) => {
                        const active = fpsCfg.position === pos.id;
                        return (
                          <button
                            key={pos.id}
                            type="button"
                            onClick={() => patchFpsOverlay({ position: pos.id })}
                            className={`rounded-xl px-3 py-2 text-xs font-medium transition-all border ${
                              active
                                ? "border-primary bg-primary/10 text-foreground"
                                : "border-transparent surface-subcard text-default-500 hover:text-foreground"
                            }`}
                          >
                            {pos.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Couleur & Taille du texte */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="surface-subcard rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">
                        {t("settings.overlay.textColor.title")}
                      </span>
                      <span className="font-mono text-[11px] text-default-500 uppercase">
                        {fpsCfg.textColor}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {FPS_COLOR_PRESETS.map((c) => {
                        const active =
                          fpsCfg.textColor.toLowerCase() === c.hex.toLowerCase();
                        return (
                          <button
                            key={c.hex}
                            type="button"
                            title={c.label}
                            onClick={() =>
                              patchFpsOverlay({
                                textColor: c.hex,
                                highContrast: c.hex === "#74f058",
                              })
                            }
                            className={`w-6 h-6 rounded-full border-2 transition-transform ${
                              active
                                ? "scale-110 border-primary"
                                : "border-white/20 hover:scale-105"
                            }`}
                            style={{ backgroundColor: c.hex }}
                          />
                        );
                      })}
                      <label
                        title="Couleur personnalisée"
                        className="w-6 h-6 rounded-full border border-divider overflow-hidden cursor-pointer flex items-center justify-center bg-content2"
                      >
                        <input
                          type="color"
                          value={fpsCfg.textColor}
                          onChange={(e) =>
                            patchFpsOverlay({
                              textColor: e.target.value,
                              highContrast: false,
                            })
                          }
                          className="w-8 h-8 cursor-pointer border-0 p-0 bg-transparent"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="surface-subcard rounded-xl p-3 space-y-2">
                    <div className="text-xs font-semibold">
                      {t("settings.overlay.fontSize.title")}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          {
                            id: "sm" as FpsOverlayFontSize,
                            label: t("settings.overlay.fontSize.sm"),
                          },
                          {
                            id: "md" as FpsOverlayFontSize,
                            label: t("settings.overlay.fontSize.md"),
                          },
                          {
                            id: "lg" as FpsOverlayFontSize,
                            label: t("settings.overlay.fontSize.lg"),
                          },
                        ] as const
                      ).map((sz) => {
                        const active = fpsCfg.fontSize === sz.id;
                        return (
                          <button
                            key={sz.id}
                            type="button"
                            onClick={() => patchFpsOverlay({ fontSize: sz.id })}
                            className={`rounded-lg py-1.5 text-xs font-medium transition-all border ${
                              active
                                ? "border-primary bg-primary/10 text-foreground"
                                : "border-transparent bg-content2/60 text-default-500 hover:text-foreground"
                            }`}
                          >
                            {sz.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Fond & Opacité */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold">
                        {t("settings.overlay.showBackground.title")}
                      </div>
                      <div className="text-[11px] text-default-500">
                        {t("settings.overlay.showBackground.desc")}
                      </div>
                    </div>
                    <Switch
                      size="sm"
                      isSelected={fpsCfg.showBackground}
                      onValueChange={(v) => patchFpsOverlay({ showBackground: v })}
                    />
                  </div>

                  <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold">
                        {t("settings.overlay.hotkey.title")}
                      </div>
                      <div className="text-[11px] text-default-500">
                        {t("settings.overlay.hotkey.desc")}
                      </div>
                    </div>
                    <Switch
                      size="sm"
                      isSelected={fpsCfg.hotkeyEnabled}
                      onValueChange={(v) => patchFpsOverlay({ hotkeyEnabled: v })}
                    />
                  </div>
                </div>

                {fpsCfg.showBackground && (
                  <div className="surface-subcard rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">
                        {t("settings.overlay.opacity.title")}
                      </span>
                      <span className="font-mono tabular-nums text-default-500">
                        {fpsCfg.opacity}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={25}
                      max={100}
                      step={5}
                      value={fpsCfg.opacity}
                      onChange={(e) =>
                        patchFpsOverlay({ opacity: Number(e.target.value) })
                      }
                      className="w-full accent-primary cursor-pointer"
                    />
                  </div>
                )}

                <p className="text-[11px] text-default-500">
                  {t("settings.overlay.borderlessNote")}
                </p>
              </CardBody>
            </Card>
          </div>
        </Tab>

        {/* Onglet Système & Mises à jour */}
        <Tab key="system" title={t("settings.tab.system")}>
          <div className="space-y-3 pt-2">
            <Card shadow="none" className="surface-card">
              <CardBody className="p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {updateStatus === "available" ? (
                      <ArrowCircleUp weight="fill" size="1.3em" className="text-primary" />
                    ) : (
                      <ArrowsClockwise
                        weight="bold"
                        size="1.2em"
                        className={`${accentIconClass} ${
                          updateStatus === "checking" ? "animate-spin" : ""
                        }`}
                      />
                    )}
                    <div>
                      <div className="text-sm font-semibold flex items-center gap-2">
                        <span>{t("update.title")}</span>
                        <Chip size="sm" variant="flat" className="font-mono text-[11px]">
                          v{currentVersion}
                        </Chip>
                      </div>
                      <div className="text-[11px] text-default-500">
                        {updateStatus === "checking"
                          ? t("update.status.checking")
                          : updateStatus === "available" && availableVersion
                            ? t("update.status.available", { version: availableVersion })
                            : updateStatus === "upToDate"
                              ? t("update.status.upToDate")
                              : updateStatus === "downloading"
                                ? t("update.status.downloading")
                                : updateStatus === "installing"
                                  ? t("update.status.installing")
                                  : updateStatus === "error"
                                    ? t("update.status.error")
                                    : t("update.status.idle")}
                        {lastCheckedAt
                          ? ` · ${t("update.lastChecked", {
                              time: new Date(lastCheckedAt).toLocaleTimeString(
                                locale === "fr" ? "fr-FR" : "en-US",
                                { hour: "2-digit", minute: "2-digit" }
                              ),
                            })}`
                          : ""}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {updateStatus === "available" && availableVersion ? (
                      <>
                        <Button size="sm" variant="flat" onPress={openUpdateModal}>
                          {t("update.notesTitle")}
                        </Button>
                        <Button
                          size="sm"
                          color="primary"
                          startContent={<DownloadSimple weight="fill" size="1.05em" />}
                          onPress={() => void downloadAndInstall()}
                        >
                          {t("update.action.install")}
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        color="primary"
                        isLoading={
                          updateStatus === "checking" ||
                          updateStatus === "downloading" ||
                          updateStatus === "installing"
                        }
                        startContent={
                          updateStatus !== "checking" && (
                            <ArrowsClockwise weight="bold" size="1.05em" />
                          )
                        }
                        onPress={() => void checkForUpdate({ silent: false })}
                      >
                        {t("update.action.check")}
                      </Button>
                    )}
                  </div>
                </div>

                {(updateStatus === "downloading" || updateStatus === "installing") && (
                  <div className="surface-subcard rounded-xl p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-default-600">
                        {updateStatus === "installing"
                          ? t("update.status.installing")
                          : t("update.status.downloading")}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-default-500">
                        {totalBytes > 0
                          ? `${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)} (${updateProgressPct}%)`
                          : `${updateProgressPct}%`}
                      </span>
                    </div>
                    <Progress
                      size="sm"
                      color={updateStatus === "installing" ? "success" : "primary"}
                      isIndeterminate={
                        updateStatus === "installing" ||
                        (updateStatus === "downloading" && totalBytes === 0)
                      }
                      value={updateProgressPct}
                      aria-label={t("update.status.downloading")}
                    />
                  </div>
                )}

                {updateStatus === "error" && updateError && (
                  <div className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-[11px] font-mono text-danger break-words">
                    {updateError}
                  </div>
                )}

                <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-semibold">
                      {t("update.autoCheck.title")}
                    </div>
                    <div className="text-[11px] text-default-500">
                      {t("update.autoCheck.desc")}
                    </div>
                  </div>
                  <Switch
                    size="sm"
                    isSelected={autoCheckUpdates}
                    onValueChange={setAutoCheckUpdates}
                    aria-label={t("update.autoCheck.title")}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-default-400">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck weight="fill" size="1.05em" className="text-success" />
                    {t("update.hint.signed")}
                  </span>
                  <button
                    type="button"
                    onClick={() => void openExternal(RELEASES_PAGE_URL)}
                    className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
                  >
                    <span>{t("update.action.viewReleases")}</span>
                    <ArrowSquareOut size="1.05em" />
                  </button>
                </div>
              </CardBody>
            </Card>

            {/* Intégration SteamGridDB */}
            <Card shadow="none" className="surface-card">
              <CardBody className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Images weight="fill" size="1.2em" className={accentIconClass} />
                    <div>
                      <div className="text-sm font-semibold">{t("sgdb.title")}</div>
                      <div className="text-[11px] text-default-500">
                        {t("sgdb.desc")}
                      </div>
                    </div>
                  </div>
                  <StatusBadge
                    tone={
                      sgdbStatus?.mode === "api_key" || sgdbStatus?.mode === "proxy"
                        ? "success"
                        : "default"
                    }
                  >
                    {sgdbStatus?.mode === "api_key"
                      ? t("sgdb.mode.apiKey")
                      : sgdbStatus?.mode === "proxy"
                        ? t("sgdb.mode.proxy")
                        : t("sgdb.mode.unconfigured")}
                  </StatusBadge>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <Input
                    size="sm"
                    variant="flat"
                    type="password"
                    placeholder={t("sgdb.apiKeyPlaceholder")}
                    value={sgdbApiKeyInput}
                    onValueChange={setSgdbApiKeyInput}
                    classNames={{ input: "font-mono text-xs" }}
                  />
                  <Button
                    size="sm"
                    color="primary"
                    className="shrink-0"
                    isLoading={sgdbTesting}
                    onPress={async () => {
                      setSgdbTesting(true);
                      setSgdbFeedback(null);
                      try {
                        if (sgdbApiKeyInput.trim()) {
                          await sgdbSaveApiKey(sgdbApiKeyInput.trim());
                        }
                        const ok = await sgdbTestConnection({
                          apiKey: sgdbApiKeyInput.trim() || undefined,
                          proxyUrl: settings.sgdbProxyUrl,
                        });
                        const nextStatus = await sgdbGetStatus(settings.sgdbProxyUrl);
                        setSgdbStatus(nextStatus);
                        if (sgdbApiKeyInput.trim()) setSgdbApiKeyInput("");
                        setSgdbFeedback({
                          ok,
                          text: ok
                            ? t("sgdb.testOk")
                            : t("sgdb.testFailed", { error: "Réponse vide" }),
                        });
                      } catch (err) {
                        setSgdbFeedback({
                          ok: false,
                          text: t("sgdb.testFailed", {
                            error: err instanceof Error ? err.message : String(err),
                          }),
                        });
                      } finally {
                        setSgdbTesting(false);
                      }
                    }}
                  >
                    {t("sgdb.saveAndTest")}
                  </Button>
                  {sgdbStatus?.hasApiKey && (
                    <Button
                      size="sm"
                      variant="flat"
                      color="danger"
                      className="shrink-0"
                      onPress={async () => {
                        await sgdbSaveApiKey("");
                        setSgdbApiKeyInput("");
                        setSgdbFeedback(null);
                        setSgdbStatus(await sgdbGetStatus(settings.sgdbProxyUrl));
                      }}
                    >
                      {t("sgdb.clearKey")}
                    </Button>
                  )}
                </div>

                {sgdbStatus?.hasApiKey && (
                  <p className="text-[11px] text-default-400">
                    {t("sgdb.apiKeySavedHint")}
                  </p>
                )}

                {sgdbFeedback && (
                  <div
                    className={`rounded-xl border p-2.5 text-[11px] ${
                      sgdbFeedback.ok
                        ? "border-success/30 bg-success/10 text-success"
                        : "border-danger/30 bg-danger/10 text-danger"
                    }`}
                  >
                    {sgdbFeedback.text}
                  </div>
                )}

                <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-semibold">
                      {t("sgdb.animated.title")}
                    </div>
                    <div className="text-[11px] text-default-500">
                      {t("sgdb.animated.desc")}
                    </div>
                  </div>
                  <Switch
                    size="sm"
                    isSelected={Boolean(settings.sgdbPreferAnimated)}
                    onValueChange={(v) => updateSettings({ sgdbPreferAnimated: v })}
                    aria-label={t("sgdb.animated.title")}
                  />
                </div>

                <div className="flex justify-end pt-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      void openExternal(
                        "https://www.steamgriddb.com/profile/preferences/api"
                      )
                    }
                    className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
                  >
                    <span>{t("sgdb.getKey")}</span>
                    <ArrowSquareOut size="1.05em" />
                  </button>
                </div>
              </CardBody>
            </Card>

            {/* Journaux applicatifs (Logs) */}
            <LogsCard accentIconClass={accentIconClass} />
          </div>
        </Tab>
      </Tabs>
    </div>
  );
}
