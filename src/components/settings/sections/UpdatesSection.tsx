import { Button, Card, CardBody, Chip, Progress, Switch } from "@heroui/react";
import {
  ArrowCircleUp,
  ArrowSquareOut,
  ArrowsClockwise,
  DownloadSimple,
  ShieldCheck,
} from "@phosphor-icons/react";
import { RELEASES_PAGE_URL, useUpdateStore } from "@/stores/useUpdateStore";
import { useTranslation } from "@/lib/i18n";
import { formatBytes } from "@/lib/format";
import { openExternal } from "@/services/tauriBridge";
import {
  SettingsRow,
  SettingsSectionHeader,
  useSettingHighlight,
} from "@/components/settings/SettingsPrimitives";

export function UpdatesSection({
  accentIconClass,
}: {
  accentIconClass: string;
}) {
  const { t, locale } = useTranslation();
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

  const highlighted = useSettingHighlight("updates.check");

  return (
    <div className="space-y-4">
      <SettingsSectionHeader
        title={t("settings.section.updates")}
        description={t("settings.section.updatesDesc")}
      />

      <Card
        shadow="none"
        data-setting-id="updates.check"
        className={`surface-card transition-shadow duration-300 ${
          highlighted ? "ring-2 ring-primary/70" : ""
        }`}
      >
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

          <SettingsRow
            title={t("update.autoCheck.title")}
            description={t("update.autoCheck.desc")}
            control={
              <Switch
                size="sm"
                isSelected={autoCheckUpdates}
                onValueChange={setAutoCheckUpdates}
                aria-label={t("update.autoCheck.title")}
              />
            }
          />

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
    </div>
  );
}
