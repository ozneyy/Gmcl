import { Button, Card, CardBody, Input, Switch } from "@heroui/react";
import { DownloadSimple, FolderSimple } from "@phosphor-icons/react";
import { useAppStore } from "@/stores/useAppStore";
import { useTranslation } from "@/lib/i18n";
import { isTauri, pickDirectory } from "@/services/tauriBridge";
import {
  SettingsRow,
  SettingsSectionHeader,
  useSettingHighlight,
} from "@/components/settings/SettingsPrimitives";

export function EngineSection({
  accentIconClass,
}: {
  accentIconClass: string;
}) {
  const { settings, updateSettings } = useAppStore();
  const { t } = useTranslation();

  const dirHighlighted = useSettingHighlight("engine.downloadDir");
  const connHighlighted = useSettingHighlight("engine.connections");
  const speedHighlighted = useSettingHighlight("engine.speedLimit");

  return (
    <div className="space-y-4">
      <SettingsSectionHeader
        title={t("settings.section.engine")}
        description={t("settings.section.engineDesc")}
      />

      {/* Stockage & Réseau */}
      <Card shadow="none" className="surface-card">
        <CardBody className="p-4 space-y-3.5">
          <div className="text-sm font-semibold flex items-center gap-2">
            <FolderSimple weight="fill" size="1.15em" className={accentIconClass} />
            {t("settings.engine.storageNetwork")}
          </div>

          <div
            data-setting-id="engine.downloadDir"
            className={`flex items-end gap-2 rounded-xl transition-shadow duration-300 ${
              dirHighlighted ? "ring-2 ring-primary/70 p-1 -m-1" : ""
            }`}
          >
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
                {t("settings.engine.browse")}
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              data-setting-id="engine.connections"
              className={`rounded-xl transition-shadow duration-300 ${
                connHighlighted ? "ring-2 ring-primary/70 p-1 -m-1" : ""
              }`}
            >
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
            </div>

            <div
              data-setting-id="engine.speedLimit"
              className={`rounded-xl transition-shadow duration-300 ${
                speedHighlighted ? "ring-2 ring-primary/70 p-1 -m-1" : ""
              }`}
            >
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
          </div>
        </CardBody>
      </Card>

      {/* Comportement post-téléchargement */}
      <Card shadow="none" className="surface-card">
        <CardBody className="p-4 space-y-3">
          <div className="text-sm font-semibold flex items-center gap-2">
            <DownloadSimple weight="fill" size="1.15em" className={accentIconClass} />
            {t("settings.engine.behavior")}
          </div>

          <div className="space-y-2">
            {[
              {
                key: "autoExtract" as const,
                settingId: "engine.autoExtract",
                title: t("settings.engine.autoExtract.title"),
                desc: t("settings.engine.autoExtract.desc"),
              },
              {
                key: "deleteArchiveAfterExtract" as const,
                settingId: "engine.deleteArchive",
                title: t("settings.engine.deleteArchive.title"),
                desc: t("settings.engine.deleteArchive.desc"),
              },
              {
                key: "minimizeToTray" as const,
                settingId: "engine.minimizeToTray",
                title: t("settings.engine.minimizeToTray.title"),
                desc: t("settings.engine.minimizeToTray.desc"),
              },
            ].map((opt) => (
              <SettingsRow
                key={opt.key}
                settingId={opt.settingId}
                icon={
                  <DownloadSimple
                    weight="fill"
                    size="1.05em"
                    className={accentIconClass}
                  />
                }
                title={opt.title}
                description={opt.desc}
                control={
                  <Switch
                    size="sm"
                    isSelected={settings[opt.key]}
                    onValueChange={(v) => updateSettings({ [opt.key]: v })}
                    aria-label={opt.title}
                  />
                }
              />
            ))}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
