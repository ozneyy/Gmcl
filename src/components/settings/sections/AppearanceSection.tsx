import { useState } from "react";
import { Card, CardBody, Chip, Select, SelectItem } from "@heroui/react";
import {
  CheckCircle,
  Globe,
  Layout,
  Moon,
  Palette,
  Stack,
  Sun,
} from "@phosphor-icons/react";
import { CARD_STYLE_ORDER, useUiStore } from "@/stores/useUiStore";
import { useTranslation } from "@/lib/i18n";
import {
  COLOR_THEMES,
  getColorTheme,
  type ColorThemeId,
  type ThemeCategory,
} from "@/lib/themes";
import { getThemeOverrideKey, resolveThemeTokens } from "@/lib/themeColorUtils";
import { ThemeColorEditor } from "@/components/settings/ThemeColorEditor";
import {
  SettingsCollapsible,
  SettingsRow,
  SettingsSectionHeader,
  useSettingHighlight,
} from "@/components/settings/SettingsPrimitives";
import type { Locale } from "@/types/gmcl";

export function AppearanceSection({
  accentIconClass,
}: {
  accentIconClass: string;
}) {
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
  } = useUiStore();
  const { t, locale, setLocale } = useTranslation();
  const [themeFilter, setThemeFilter] = useState<"all" | ThemeCategory>("all");

  const themesHighlighted = useSettingHighlight("appearance.themes");
  const modeHighlighted = useSettingHighlight("appearance.mode");
  const cardStyleHighlighted = useSettingHighlight("appearance.cardStyle");
  const dividerHighlighted = useSettingHighlight("appearance.divider");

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
  };

  const visibleThemes =
    themeFilter === "all"
      ? COLOR_THEMES
      : COLOR_THEMES.filter((item) => item.category === themeFilter);
  const activeThemeDef = getColorTheme(colorTheme);
  const overrideKey = getThemeOverrideKey(activeThemeDef.id, theme);
  const currentOverrides = customThemeOverrides[overrideKey];
  const hasCustomColors = Boolean(
    currentOverrides && Object.values(currentOverrides).some(Boolean)
  );
  const activeThemePreview = resolveThemeTokens(
    activeThemeDef,
    theme,
    currentOverrides
  );

  return (
    <div className="space-y-4">
      <SettingsSectionHeader
        title={t("settings.section.appearance")}
        description={t("settings.section.appearanceDesc")}
      />

      {/* Thèmes couleur + éditeur avancé repliable */}
      <Card
        shadow="none"
        data-setting-id="appearance.themes"
        className={`surface-card transition-shadow duration-300 ${
          themesHighlighted ? "ring-2 ring-primary/70" : ""
        }`}
      >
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
                    style={{
                      backgroundColor: `hsl(${activeThemePreview.primaryHsl})`,
                    }}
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
                            style={{
                              backgroundColor: `hsl(${preview.primaryHsl})`,
                            }}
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

          <SettingsCollapsible
            title={t("settings.themes.customizeToggle")}
            subtitle={t("settings.themes.customizeDesc")}
            defaultOpen={hasCustomColors}
            badge={
              hasCustomColors ? (
                <Chip size="sm" variant="flat" color="primary" className="h-5 text-[10px]">
                  {t("settings.themes.customizedBadge")}
                </Chip>
              ) : undefined
            }
          >
            <div className="pt-2">
              <ThemeColorEditor accentIconClass={accentIconClass} />
            </div>
          </SettingsCollapsible>
        </CardBody>
      </Card>

      {/* Mode clair / sombre */}
      <Card
        shadow="none"
        data-setting-id="appearance.mode"
        className={`surface-card transition-shadow duration-300 ${
          modeHighlighted ? "ring-2 ring-primary/70" : ""
        }`}
      >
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
                  {mode === "dark"
                    ? t("settings.mode.dark")
                    : t("settings.mode.light")}
                </span>
                {theme === mode && (
                  <CheckCircle weight="fill" size="1.15em" className="text-primary" />
                )}
              </button>
            ))}
          </div>
        </CardBody>
      </Card>

      {/* Style de cartes */}
      <Card
        shadow="none"
        data-setting-id="appearance.cardStyle"
        className={`surface-card transition-shadow duration-300 ${
          cardStyleHighlighted ? "ring-2 ring-primary/70" : ""
        }`}
      >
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

      {/* Style de séparateurs */}
      <Card
        shadow="none"
        data-setting-id="appearance.divider"
        className={`surface-card transition-shadow duration-300 ${
          dividerHighlighted ? "ring-2 ring-primary/70" : ""
        }`}
      >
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
                        <CheckCircle weight="fill" size="1.1em" className="text-primary" />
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

      {/* Langue de l'interface */}
      <Card shadow="none" className="surface-card">
        <CardBody className="p-4">
          <SettingsRow
            settingId="appearance.language"
            icon={<Globe weight="fill" size="1.05em" className={accentIconClass} />}
            title={t("settings.language.title")}
            description={t("settings.language.desc")}
            control={
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-content2/90">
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
            }
          />
        </CardBody>
      </Card>
    </div>
  );
}
