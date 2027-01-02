import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button, Card, CardBody, Input, Switch } from "@heroui/react";
import { CaretDown, Lightning } from "@phosphor-icons/react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useAppStore } from "@/stores/useAppStore";
import { useTranslation } from "@/lib/i18n";
import { EASE_OUT } from "@/lib/motion";
import { isTauri, nativeDebridTestAccount } from "@/services/tauriBridge";
import {
  SettingsSectionHeader,
  useSettingHighlight,
} from "@/components/settings/SettingsPrimitives";

export function DebridSection({
  accentIconClass,
}: {
  accentIconClass: string;
}) {
  const { debridAccounts, updateDebrid } = useAppStore();
  const { t } = useTranslation();
  const [testingDebridId, setTestingDebridId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const acc of debridAccounts) {
      if (acc.enabled || acc.status === "connected" || acc.apiKey.trim()) {
        initial[acc.id] = true;
      }
    }
    return initial;
  });

  const highlighted = useSettingHighlight("debrid.accounts");

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-4">
      <SettingsSectionHeader
        title={t("settings.section.debrid")}
        description={t("settings.section.debridDesc")}
      />

      <div
        data-setting-id="debrid.accounts"
        className={`space-y-2.5 rounded-2xl transition-shadow duration-300 ${
          highlighted ? "ring-2 ring-primary/70 p-1 -m-1" : ""
        }`}
      >
        {debridAccounts.map((acc) => {
          const isExpanded = Boolean(expandedIds[acc.id]);
          return (
            <Card key={acc.id} shadow="none" className="surface-card">
              <CardBody className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => toggleExpand(acc.id)}
                    className="flex items-center gap-2.5 min-w-0 text-left flex-1 group"
                    aria-expanded={isExpanded}
                  >
                    <Lightning
                      weight="fill"
                      size="1.2em"
                      className={`${accentIconClass} shrink-0`}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{acc.name}</div>
                      <div className="text-[11px] text-default-500 truncate">
                        {acc.planLabel}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-2.5 shrink-0">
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
                      onValueChange={(v) => {
                        updateDebrid(acc.id, { enabled: v });
                        if (v) {
                          setExpandedIds((prev) => ({ ...prev, [acc.id]: true }));
                        }
                      }}
                      aria-label={t("settings.debrid.enable", { name: acc.name })}
                    />
                    <button
                      type="button"
                      onClick={() => toggleExpand(acc.id)}
                      aria-label={t("settings.debrid.configure")}
                      className="p-1.5 rounded-lg text-default-400 hover:text-foreground hover:bg-content2/70 transition-colors"
                    >
                      <CaretDown
                        weight="bold"
                        size="0.9em"
                        className={`transition-transform duration-200 ${
                          isExpanded ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.18, ease: EASE_OUT }}
                      className="overflow-hidden"
                    >
                      <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-divider/40">
                        <Input
                          size="sm"
                          variant="flat"
                          type="password"
                          placeholder={t("settings.debrid.apiKeyPlaceholder", {
                            name: acc.name,
                          })}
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
                                const res = await nativeDebridTestAccount(
                                  acc.id,
                                  acc.apiKey
                                );
                                updateDebrid(acc.id, {
                                  status: res.connected
                                    ? "connected"
                                    : "disconnected",
                                  planLabel: res.error
                                    ? `${res.planLabel} (${res.error})`
                                    : res.planLabel,
                                  enabled: res.connected,
                                });
                              } catch (err) {
                                updateDebrid(acc.id, {
                                  status: "disconnected",
                                  planLabel:
                                    err instanceof Error
                                      ? err.message
                                      : "Erreur de connexion",
                                  enabled: false,
                                });
                              } finally {
                                setTestingDebridId(null);
                              }
                              return;
                            }
                            updateDebrid(acc.id, {
                              status: acc.apiKey.trim()
                                ? "connected"
                                : "disconnected",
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
                    </motion.div>
                  )}
                </AnimatePresence>
              </CardBody>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
