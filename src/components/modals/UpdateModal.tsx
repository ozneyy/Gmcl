import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Progress,
} from "@heroui/react";
import {
  ArrowCircleUp,
  ArrowSquareOut,
  ArrowsClockwise,
  CheckCircle,
  DownloadSimple,
  ShieldCheck,
  WarningCircle,
} from "@phosphor-icons/react";
import { RELEASES_PAGE_URL, useUpdateStore } from "@/stores/useUpdateStore";
import { useTranslation } from "@/lib/i18n";
import { formatBytes } from "@/lib/format";
import { openExternal } from "@/services/tauriBridge";

export function UpdateModal() {
  const {
    status,
    currentVersion,
    availableVersion,
    releaseNotes,
    releaseDate,
    downloadedBytes,
    totalBytes,
    progressPct,
    error,
    modalOpen,
    closeModal,
    checkForUpdate,
    downloadAndInstall,
  } = useUpdateStore();
  const { t, locale } = useTranslation();

  const isBusy = status === "checking" || status === "downloading" || status === "installing";
  const formattedDate = releaseDate
    ? (() => {
        const d = new Date(releaseDate);
        return Number.isNaN(d.getTime())
          ? releaseDate
          : d.toLocaleDateString(locale === "fr" ? "fr-FR" : "en-US", {
              year: "numeric",
              month: "short",
              day: "numeric",
            });
      })()
    : null;

  return (
    <Modal
      isOpen={modalOpen}
      onOpenChange={(open) => {
        if (!open) closeModal();
      }}
      isDismissable={status !== "installing"}
      hideCloseButton={status === "installing"}
      size="md"
      placement="center"
      backdrop="blur"
      classNames={{
        base: "surface-card text-foreground",
        header: "border-b border-divider pb-3",
        footer: "border-t border-divider pt-3",
        closeButton: "hover:bg-content2 text-default-500 hover:text-foreground transition-colors",
      }}
    >
      <ModalContent>
        <ModalHeader className="flex items-center gap-2.5">
          {status === "available" || status === "downloading" || status === "installing" ? (
            <ArrowCircleUp weight="fill" size="1.25em" className="text-primary" />
          ) : status === "error" ? (
            <WarningCircle weight="fill" size="1.25em" className="text-danger" />
          ) : status === "upToDate" ? (
            <CheckCircle weight="fill" size="1.25em" className="text-success" />
          ) : (
            <ArrowsClockwise
              weight="bold"
              size="1.2em"
              className={`accent-icon ${status === "checking" ? "animate-spin" : ""}`}
            />
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold leading-tight">{t("update.title")}</div>
            <div className="text-[11px] font-normal text-default-500 font-mono">
              Gmcl v{currentVersion}
              {availableVersion ? ` → v${availableVersion}` : ""}
            </div>
          </div>
        </ModalHeader>

        <ModalBody className="py-4 space-y-3.5">
          {status === "checking" && (
            <div className="surface-subcard rounded-xl p-4 flex items-center gap-3">
              <ArrowsClockwise
                weight="bold"
                size="1.25em"
                className="accent-icon animate-spin shrink-0"
              />
              <div className="text-xs text-default-600">{t("update.status.checking")}</div>
            </div>
          )}

          {status === "upToDate" && (
            <div className="surface-subcard rounded-xl p-4 flex items-center gap-3">
              <CheckCircle weight="fill" size="1.35em" className="text-success shrink-0" />
              <div className="space-y-0.5">
                <div className="text-sm font-semibold">{t("update.status.upToDate")}</div>
                <div className="text-xs text-default-500 font-mono">v{currentVersion}</div>
              </div>
            </div>
          )}

          {status === "error" && (
            <div className="rounded-xl border border-danger/30 bg-danger/10 p-3.5 space-y-1.5">
              <div className="text-xs font-semibold text-danger flex items-center gap-1.5">
                <WarningCircle weight="fill" size="1.1em" />
                {t("update.status.error")}
              </div>
              {error && (
                <p className="text-[11px] text-default-600 font-mono break-words leading-relaxed">
                  {error}
                </p>
              )}
            </div>
          )}

          {(status === "available" || status === "downloading" || status === "installing") && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="surface-subcard rounded-xl p-3">
                  <div className="text-[11px] text-default-500">{t("update.currentVersion")}</div>
                  <div className="text-sm font-mono font-semibold mt-0.5">v{currentVersion}</div>
                </div>
                <div className="surface-subcard rounded-xl p-3 border border-primary/30">
                  <div className="text-[11px] text-primary font-medium">
                    {t("update.newVersion")}
                  </div>
                  <div className="text-sm font-mono font-semibold mt-0.5 flex items-center justify-between gap-2">
                    <span>v{availableVersion}</span>
                    {formattedDate && (
                      <span className="text-[10px] font-sans font-normal text-default-400">
                        {formattedDate}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-default-500">
                  {t("update.notesTitle")}
                </div>
                <div className="surface-subcard rounded-xl p-3 max-h-48 overflow-y-auto text-xs text-default-600 whitespace-pre-wrap leading-relaxed">
                  {releaseNotes?.trim() ? releaseNotes.trim() : t("update.noNotes")}
                </div>
              </div>

              {(status === "downloading" || status === "installing") && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-default-600 font-medium">
                      {status === "installing"
                        ? t("update.status.installing")
                        : t("update.status.downloading")}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-default-500">
                      {totalBytes > 0
                        ? `${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)} (${progressPct}%)`
                        : `${progressPct}%`}
                    </span>
                  </div>
                  <Progress
                    size="sm"
                    color={status === "installing" ? "success" : "primary"}
                    isIndeterminate={status === "installing" || (status === "downloading" && totalBytes === 0)}
                    value={progressPct}
                    aria-label={t("update.status.downloading")}
                  />
                </div>
              )}

              <div className="flex items-center gap-1.5 text-[11px] text-default-400 pt-0.5">
                <ShieldCheck weight="fill" size="1.05em" className="text-success shrink-0" />
                <span>{t("update.hint.signed")}</span>
              </div>
            </>
          )}
        </ModalBody>

        <ModalFooter className="flex items-center justify-between gap-2">
          <Button
            size="sm"
            variant="light"
            startContent={<ArrowSquareOut size="1.05em" />}
            onPress={() => void openExternal(RELEASES_PAGE_URL)}
            isDisabled={status === "installing"}
            className="text-default-500"
          >
            {t("update.action.viewReleases")}
          </Button>

          <div className="flex items-center gap-2">
            {status !== "installing" && (
              <Button size="sm" variant="flat" onPress={closeModal}>
                {status === "available" ? t("update.action.later") : t("common.close")}
              </Button>
            )}

            {status === "available" && (
              <Button
                size="sm"
                color="primary"
                startContent={<DownloadSimple weight="fill" size="1.05em" />}
                onPress={() => void downloadAndInstall()}
              >
                {t("update.action.install")}
              </Button>
            )}

            {(status === "upToDate" || status === "error" || status === "idle") && (
              <Button
                size="sm"
                color="primary"
                startContent={<ArrowsClockwise weight="bold" size="1.05em" />}
                isLoading={isBusy}
                onPress={() => void checkForUpdate({ silent: false })}
              >
                {status === "error" ? t("common.retry") : t("update.action.recheck")}
              </Button>
            )}
          </div>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
