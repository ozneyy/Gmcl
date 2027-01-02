import { useState } from "react";
import { Button, Card, CardBody, Input, Switch } from "@heroui/react";
import { ArrowSquareOut, Images } from "@phosphor-icons/react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useAppStore } from "@/stores/useAppStore";
import { useTranslation } from "@/lib/i18n";
import {
  openExternal,
  sgdbGetStatus,
  sgdbSaveApiKey,
  sgdbTestConnection,
  type SgdbStatus,
} from "@/services/tauriBridge";
import {
  SettingsRow,
  SettingsSectionHeader,
  useSettingHighlight,
} from "@/components/settings/SettingsPrimitives";

export function ArtworkSection({
  accentIconClass,
  sgdbStatus,
  onSgdbStatusChange,
}: {
  accentIconClass: string;
  sgdbStatus: SgdbStatus | null;
  onSgdbStatusChange: (status: SgdbStatus | null) => void;
}) {
  const { settings, updateSettings } = useAppStore();
  const { t } = useTranslation();
  const [sgdbApiKeyInput, setSgdbApiKeyInput] = useState("");
  const [sgdbTesting, setSgdbTesting] = useState(false);
  const [sgdbFeedback, setSgdbFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const highlighted = useSettingHighlight("artworks.sgdb");

  return (
    <div className="space-y-4">
      <SettingsSectionHeader
        title={t("settings.section.artworks")}
        description={t("settings.section.artworksDesc")}
        action={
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
        }
      />

      <Card
        shadow="none"
        data-setting-id="artworks.sgdb"
        className={`surface-card transition-shadow duration-300 ${
          highlighted ? "ring-2 ring-primary/70" : ""
        }`}
      >
        <CardBody className="p-4 space-y-3">
          <div className="flex items-center gap-2.5">
            <Images weight="fill" size="1.2em" className={accentIconClass} />
            <div>
              <div className="text-sm font-semibold">{t("sgdb.title")}</div>
              <div className="text-[11px] text-default-500">{t("sgdb.desc")}</div>
            </div>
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
                  onSgdbStatusChange(nextStatus);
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
                  onSgdbStatusChange(await sgdbGetStatus(settings.sgdbProxyUrl));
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

          <SettingsRow
            title={t("sgdb.animated.title")}
            description={t("sgdb.animated.desc")}
            control={
              <Switch
                size="sm"
                isSelected={Boolean(settings.sgdbPreferAnimated)}
                onValueChange={(v) => updateSettings({ sgdbPreferAnimated: v })}
                aria-label={t("sgdb.animated.title")}
              />
            }
          />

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
    </div>
  );
}
