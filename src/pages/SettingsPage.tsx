import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Card, CardBody, Chip } from "@heroui/react";
import { ArrowRight, Globe, MagnifyingGlass } from "@phosphor-icons/react";
import { CloudSavesSettingsCard } from "@/components/settings/CloudSavesSettingsCard";
import { LogsCard } from "@/components/settings/LogsCard";
import {
  SettingsRail,
  type SectionStatusBadge,
} from "@/components/settings/SettingsRail";
import { SettingsSectionHeader } from "@/components/settings/SettingsPrimitives";
import {
  SETTINGS_SEARCH_INDEX,
  getSectionDef,
} from "@/components/settings/settingsRegistry";
import { AppearanceSection } from "@/components/settings/sections/AppearanceSection";
import { CatalogCardsSection } from "@/components/settings/sections/CatalogCardsSection";
import { FpsOverlaySection } from "@/components/settings/sections/FpsOverlaySection";
import { EngineSection } from "@/components/settings/sections/EngineSection";
import { DebridSection } from "@/components/settings/sections/DebridSection";
import { ArtworkSection } from "@/components/settings/sections/ArtworkSection";
import { UpdatesSection } from "@/components/settings/sections/UpdatesSection";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { useUpdateStore } from "@/stores/useUpdateStore";
import { useTranslation } from "@/lib/i18n";
import { EASE_OUT } from "@/lib/motion";
import {
  nativeFpsGetStatus,
  sgdbGetStatus,
  type FpsMonitorStatus,
  type SgdbStatus,
} from "@/services/tauriBridge";
import type { Locale, SettingsSectionId } from "@/types/gmcl";

export function SettingsPage() {
  const { debridAccounts, settings } = useAppStore();
  const {
    activeSettingsSection,
    setActiveSettingsSection,
    openSettingsSection,
  } = useUiStore();
  const { status: updateStatus } = useUpdateStore();
  const { t, locale, setLocale } = useTranslation();

  const [searchQuery, setSearchQuery] = useState("");
  const [fpsStatus, setFpsStatus] = useState<FpsMonitorStatus | null>(null);
  const [sgdbStatus, setSgdbStatus] = useState<SgdbStatus | null>(null);

  const accentIconClass = "accent-icon";

  useEffect(() => {
    void sgdbGetStatus(settings.sgdbProxyUrl).then(setSgdbStatus);
  }, [settings.sgdbProxyUrl]);

  useEffect(() => {
    void nativeFpsGetStatus().then((st) => {
      if (st) setFpsStatus(st);
    });
  }, []);

  // Pastilles d'état live dans le rail latéral
  const sectionBadges = useMemo<
    Partial<Record<SettingsSectionId, SectionStatusBadge>>
  >(() => {
    const map: Partial<Record<SettingsSectionId, SectionStatusBadge>> = {};

    const connectedDebrid = debridAccounts.filter(
      (a) => a.status === "connected"
    ).length;
    if (connectedDebrid > 0) {
      map.debrid = {
        tone: "success",
        label: `${connectedDebrid}/${debridAccounts.length}`,
      };
    }

    if (fpsStatus && (!fpsStatus.presentmonFound || !fpsStatus.hasEtwPermission)) {
      map.overlay = { tone: "warning" };
    } else if (settings.fpsOverlay.enabled) {
      map.overlay = { tone: "success" };
    }

    if (sgdbStatus?.mode === "api_key" || sgdbStatus?.mode === "proxy") {
      map.artworks = { tone: "success" };
    }

    if (updateStatus === "available") {
      map.updates = { tone: "primary" };
    }

    return map;
  }, [debridAccounts, fpsStatus, settings.fpsOverlay.enabled, sgdbStatus, updateStatus]);

  // Recherche instantanée dans le registre des paramètres
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const searchResults = useMemo(() => {
    if (!normalizedQuery) return [];
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
    return SETTINGS_SEARCH_INDEX.filter((entry) => {
      const sectionDef = getSectionDef(entry.section);
      const haystack = [
        t(entry.titleKey),
        entry.descKey ? t(entry.descKey) : "",
        t(sectionDef.labelKey),
        ...entry.keywords,
      ]
        .join(" ")
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [normalizedQuery, t]);

  const handleJumpToResult = (section: SettingsSectionId, settingId: string) => {
    setSearchQuery("");
    openSettingsSection(section, settingId);
  };

  return (
    <div className="space-y-5 pb-10 max-w-5xl">
      {/* En-tête global */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">
            {t("settings.title")}
          </h1>
          <p className="text-xs text-default-500">{t("settings.subtitle")}</p>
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

      {/* Layout 2 colonnes : Rail latéral sticky + Contenu de la section active */}
      <div className="flex flex-col md:flex-row gap-6 items-start">
        <SettingsRail
          activeSection={activeSettingsSection}
          onSelectSection={setActiveSettingsSection}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          badges={sectionBadges}
        />

        <div className="flex-1 min-w-0 w-full">
          {normalizedQuery ? (
            <div className="space-y-3">
              <SettingsSectionHeader
                title={t("settings.search.resultsTitle")}
                description={t("settings.search.resultsCount", {
                  count: searchResults.length,
                })}
              />

              {searchResults.length === 0 ? (
                <Card shadow="none" className="surface-card">
                  <CardBody className="p-8 text-center space-y-2">
                    <MagnifyingGlass
                      weight="fill"
                      size="1.6em"
                      className="mx-auto text-default-400"
                    />
                    <p className="text-xs text-default-500">
                      {t("settings.search.empty", { query: searchQuery.trim() })}
                    </p>
                  </CardBody>
                </Card>
              ) : (
                <Card shadow="none" className="surface-card">
                  <CardBody className="p-3 space-y-1.5">
                    {searchResults.map((entry) => {
                      const sec = getSectionDef(entry.section);
                      const Icon = sec.icon;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() =>
                            handleJumpToResult(entry.section, entry.id)
                          }
                          className="w-full surface-subcard rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:ring-1 hover:ring-primary/50 transition-all group"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <Icon
                              weight="fill"
                              size="1.1em"
                              className={`${accentIconClass} mt-0.5 shrink-0`}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-foreground truncate">
                                {t(entry.titleKey)}
                              </div>
                              {entry.descKey && (
                                <div className="text-[11px] text-default-500 truncate mt-0.5">
                                  {t(entry.descKey)}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <Chip
                              size="sm"
                              variant="flat"
                              className="h-5 text-[10px] text-default-500"
                            >
                              {t(sec.labelKey)}
                            </Chip>
                            <ArrowRight
                              weight="bold"
                              size="0.9em"
                              className="text-default-400 group-hover:text-primary group-hover:translate-x-0.5 transition-all"
                            />
                          </div>
                        </button>
                      );
                    })}
                  </CardBody>
                </Card>
              )}
            </div>
          ) : (
            <motion.div
              key={activeSettingsSection}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14, ease: EASE_OUT }}
            >
              {activeSettingsSection === "appearance" && (
                <AppearanceSection accentIconClass={accentIconClass} />
              )}

              {activeSettingsSection === "catalog" && (
                <CatalogCardsSection accentIconClass={accentIconClass} />
              )}

              {activeSettingsSection === "overlay" && (
                <FpsOverlaySection
                  accentIconClass={accentIconClass}
                  fpsStatus={fpsStatus}
                  onFpsStatusChange={setFpsStatus}
                />
              )}

              {activeSettingsSection === "engine" && (
                <EngineSection accentIconClass={accentIconClass} />
              )}

              {activeSettingsSection === "debrid" && (
                <DebridSection accentIconClass={accentIconClass} />
              )}

              {activeSettingsSection === "cloud" && (
                <div className="space-y-4">
                  <SettingsSectionHeader
                    title={t("settings.section.cloud")}
                    description={t("settings.section.cloudDesc")}
                  />
                  <div data-setting-id="cloud.saves">
                    <CloudSavesSettingsCard accentIconClass={accentIconClass} />
                  </div>
                </div>
              )}

              {activeSettingsSection === "artworks" && (
                <ArtworkSection
                  accentIconClass={accentIconClass}
                  sgdbStatus={sgdbStatus}
                  onSgdbStatusChange={setSgdbStatus}
                />
              )}

              {activeSettingsSection === "updates" && (
                <UpdatesSection accentIconClass={accentIconClass} />
              )}

              {activeSettingsSection === "logs" && (
                <div className="space-y-4">
                  <SettingsSectionHeader
                    title={t("settings.section.logs")}
                    description={t("settings.section.logsDesc")}
                  />
                  <div data-setting-id="logs.viewer">
                    <LogsCard accentIconClass={accentIconClass} />
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
