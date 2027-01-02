import { useEffect, useRef } from "react";
import { MagnifyingGlass, X } from "@phosphor-icons/react";
import { useTranslation } from "@/lib/i18n";
import {
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
} from "@/components/settings/settingsRegistry";
import type { SettingsSectionId } from "@/types/gmcl";

export interface SectionStatusBadge {
  tone: "success" | "warning" | "primary" | "default";
  label?: string;
}

export function SettingsRail({
  activeSection,
  onSelectSection,
  searchQuery,
  onSearchChange,
  badges,
}: {
  activeSection: SettingsSectionId;
  onSelectSection: (id: SettingsSectionId) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  badges: Partial<Record<SettingsSectionId, SectionStatusBadge>>;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);

  // Raccourci "/" pour focaliser la recherche de paramètres
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.target as HTMLElement | null)?.isContentEditable) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const dotToneClass: Record<SectionStatusBadge["tone"], string> = {
    success: "bg-success",
    warning: "bg-warning",
    primary: "bg-primary",
    default: "bg-default-400",
  };

  return (
    <aside className="w-full md:w-[228px] shrink-0">
      <div className="md:sticky md:top-0 space-y-3">
        {/* Barre de recherche intégrée */}
        <div className="surface-subcard rounded-xl px-2.5 h-9 flex items-center gap-2 focus-within:ring-2 focus-within:ring-primary/50 transition-shadow">
          <MagnifyingGlass
            weight="fill"
            size="0.95em"
            className="text-default-400 shrink-0"
          />
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t("settings.search.placeholder")}
            aria-label={t("settings.search.placeholder")}
            className="w-full bg-transparent text-xs text-foreground placeholder:text-default-400 focus:outline-none min-w-0"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label={t("settings.search.clear")}
              className="text-default-400 hover:text-foreground p-0.5 rounded transition-colors shrink-0"
            >
              <X weight="bold" size="0.85em" />
            </button>
          ) : (
            <kbd className="hidden md:inline-block font-mono text-[10px] px-1.5 py-0.5 rounded bg-content2/80 text-default-400 shrink-0">
              /
            </kbd>
          )}
        </div>

        {/* Navigation mobile/étroite : barre horizontale scrollable */}
        <nav
          aria-label={t("settings.title")}
          className="flex md:hidden items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1"
        >
          {SETTINGS_SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const active = !searchQuery.trim() && activeSection === sec.id;
            const badge = badges[sec.id];
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => {
                  onSearchChange("");
                  onSelectSection(sec.id);
                }}
                className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground"
                    : "surface-subcard text-default-500 hover:text-foreground"
                }`}
              >
                <Icon
                  weight="fill"
                  size="1em"
                  className={active ? "text-primary-foreground" : "accent-icon"}
                />
                <span>{t(sec.labelKey)}</span>
                {badge && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      active ? "bg-primary-foreground/90" : dotToneClass[badge.tone]
                    }`}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Navigation desktop : rail vertical groupé */}
        <nav aria-label={t("settings.title")} className="hidden md:block space-y-4">
          {SETTINGS_GROUPS.map((group) => {
            const items = SETTINGS_SECTIONS.filter((s) => s.group === group.id);
            return (
              <div key={group.id} className="space-y-1">
                <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-default-400">
                  {t(group.labelKey)}
                </div>
                <div className="space-y-0.5">
                  {items.map((sec) => {
                    const Icon = sec.icon;
                    const active = !searchQuery.trim() && activeSection === sec.id;
                    const badge = badges[sec.id];
                    return (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => {
                          onSearchChange("");
                          onSelectSection(sec.id);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition-all text-left ${
                          active
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : "text-default-600 hover:text-foreground hover:bg-content2/60"
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            weight="fill"
                            size="1.15em"
                            className={`shrink-0 ${
                              active ? "text-primary-foreground" : "accent-icon"
                            }`}
                          />
                          <span className="truncate">{t(sec.labelKey)}</span>
                        </span>

                        {badge && (
                          <span className="shrink-0 flex items-center gap-1">
                            {badge.label ? (
                              <span
                                className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md ${
                                  active
                                    ? "bg-primary-foreground/20 text-primary-foreground"
                                    : "bg-content2 text-default-500"
                                }`}
                              >
                                {badge.label}
                              </span>
                            ) : (
                              <span
                                className={`w-2 h-2 rounded-full ${
                                  active
                                    ? "bg-primary-foreground"
                                    : dotToneClass[badge.tone]
                                }`}
                              />
                            )}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
