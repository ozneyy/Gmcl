import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Card,
  CardBody,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Spinner,
} from "@heroui/react";
import {
  Archive,
  ArrowsClockwise,
  ClockCounterClockwise,
  FloppyDisk,
  FolderOpen,
  FolderPlus,
  X,
} from "@phosphor-icons/react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatBytes, formatRelativeDate } from "@/lib/format";
import { useTranslation } from "@/lib/i18n";
import {
  isTauri,
  nativeBackupSaveZip,
  nativeDetectGameSaves,
  nativeOpenSaveFolder,
  nativeRestoreSaveZip,
  pickDirectory,
  pickSaveZipDestination,
  pickZipFile,
} from "@/services/tauriBridge";
import { useAppStore } from "@/stores/useAppStore";
import type { DetectedSaveLocation, Game } from "@/types/gmcl";

interface GameSavesCardProps {
  game: Game;
  accentIconClass: string;
}

function sanitizeFilename(title: string): string {
  return title
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || "game_save";
}

function buildWebPreviewSaves(game: Game): DetectedSaveLocation[] {
  const safeTitle = game.title.replace(/[<>:"/\\|?*]/g, "").trim() || "Game";
  const now = Date.now();
  const list: DetectedSaveLocation[] = [];

  if (game.savePath) {
    list.push({
      path: game.savePath,
      source: "custom",
      label: "Dossier personnalisé",
      confidence: "exact",
      exists: true,
      fileCount: 5,
      totalBytes: 3_420_000,
      lastModifiedMs: now - 1000 * 60 * 12,
    });
  }

  list.push(
    {
      path: `C:\\Users\\Demo\\Saved Games\\${game.developer || "Studio"}\\${safeTitle}`,
      source: "pcgamingwiki",
      label: "PCGamingWiki",
      confidence: "exact",
      exists: true,
      fileCount: 14,
      totalBytes: 18_740_000,
      lastModifiedMs: now - 1000 * 60 * 45,
    },
    {
      path: `C:\\Users\\Demo\\AppData\\Roaming\\Goldberg SteamEmu Saves\\${game.steamAppId || 1091500}`,
      source: "emulator",
      label: "Goldberg SteamEmu",
      confidence: "high",
      exists: true,
      fileCount: 4,
      totalBytes: 1_260_000,
      lastModifiedMs: now - 1000 * 60 * 60 * 6,
    },
    {
      path: `C:\\Users\\Demo\\Documents\\My Games\\${safeTitle}\\Saves`,
      source: "heuristic",
      label: "Heuristique (Documents\\My Games)",
      confidence: "medium",
      exists: false,
      fileCount: 0,
      totalBytes: 0,
      lastModifiedMs: null,
    }
  );

  return list;
}

export function GameSavesCard({ game, accentIconClass }: GameSavesCardProps) {
  const { t, locale } = useTranslation();
  const setGameSavePath = useAppStore((s) => s.setGameSavePath);

  const [locations, setLocations] = useState<DetectedSaveLocation[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "danger"; text: string } | null>(
    null
  );
  const [restoreTarget, setRestoreTarget] = useState<DetectedSaveLocation | null>(null);

  const detect = useCallback(async () => {
    if (!isTauri()) {
      setLocations(buildWebPreviewSaves(game));
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      const list = await nativeDetectGameSaves({
        title: game.title,
        steamAppId: game.steamAppId,
        developer: game.developer,
        installPath: game.installPath,
        customSavePath: game.savePath,
      });
      setLocations(list);
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    } finally {
      setLoading(false);
    }
  }, [game.title, game.steamAppId, game.developer, game.installPath, game.savePath]);

  useEffect(() => {
    void detect();
  }, [detect]);

  const handlePickCustomFolder = async () => {
    if (!isTauri()) {
      const mockPath = `C:\\Users\\Demo\\Documents\\Saves\\${sanitizeFilename(game.title)}`;
      setGameSavePath(game.id, mockPath);
      return;
    }
    const picked = await pickDirectory(game.savePath ?? game.installPath);
    if (!picked) return;
    setGameSavePath(game.id, picked);
  };

  const handleClearCustomFolder = () => {
    setGameSavePath(game.id, undefined);
  };

  const handleOpenFolder = async (path: string) => {
    setFeedback(null);
    if (!isTauri()) {
      setFeedback({ tone: "success", text: `[Aperçu Vite] Ouverture : ${path}` });
      return;
    }
    try {
      await nativeOpenSaveFolder(path);
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    }
  };

  const handleBackupZip = async (loc: DetectedSaveLocation) => {
    setFeedback(null);
    if (!isTauri()) {
      setFeedback({
        tone: "success",
        text: `[Aperçu Vite] ${t("saves.backupDone", {
          count: loc.fileCount,
          size: formatBytes(loc.totalBytes, locale),
        })}`,
      });
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    const defaultName = `${sanitizeFilename(game.title)}_save_${stamp}.zip`;
    const dest = await pickSaveZipDestination(defaultName);
    if (!dest) return;

    setBusyPath(loc.path);
    try {
      const res = await nativeBackupSaveZip(loc.path, dest);
      setFeedback({
        tone: "success",
        text: t("saves.backupDone", {
          count: res.fileCount,
          size: formatBytes(res.totalBytes, locale),
        }),
      });
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    } finally {
      setBusyPath(null);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    const target = restoreTarget;
    if (!isTauri()) {
      setRestoreTarget(null);
      setFeedback({
        tone: "success",
        text: `[Aperçu Vite] ${t("saves.restoreDone", {
          count: target.fileCount || 4,
          size: formatBytes(target.totalBytes || 1_260_000, locale),
        })}`,
      });
      return;
    }
    const zipPath = await pickZipFile();
    if (!zipPath) return;

    setRestoreTarget(null);
    setBusyPath(target.path);
    setFeedback(null);
    try {
      const res = await nativeRestoreSaveZip(zipPath, target.path);
      setFeedback({
        tone: "success",
        text: t("saves.restoreDone", {
          count: res.fileCount,
          size: formatBytes(res.totalBytes, locale),
        }),
      });
      await detect();
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    } finally {
      setBusyPath(null);
    }
  };

  const badgeToneForSource = (
    source: DetectedSaveLocation["source"]
  ): "primary" | "success" | "warning" | "default" => {
    if (source === "pcgamingwiki") return "primary";
    if (source === "steam" || source === "emulator") return "success";
    if (source === "heuristic") return "warning";
    return "default";
  };

  return (
    <>
      <Card shadow="none" className="surface-card">
        <CardBody className="p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-sm font-semibold flex items-center gap-2">
                <FloppyDisk weight="fill" size="1.15em" className={accentIconClass} />
                {t("saves.title")}
              </div>
              <p className="text-[11px] text-default-500 mt-0.5">{t("saves.desc")}</p>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="flat"
                className="text-xs font-medium"
                isLoading={loading}
                startContent={
                  !loading ? <ArrowsClockwise weight="bold" size="1em" /> : undefined
                }
                onPress={() => void detect()}
              >
                {t("saves.refresh")}
              </Button>
              <Button
                size="sm"
                variant="flat"
                color="primary"
                className="text-xs font-medium"
                startContent={<FolderPlus weight="fill" size="1.05em" />}
                onPress={() => void handlePickCustomFolder()}
              >
                {t("saves.setCustom")}
              </Button>
            </div>
          </div>

          {loading && locations.length === 0 ? (
            <div className="surface-subcard rounded-xl p-4 flex items-center justify-center gap-2 text-default-500">
              <Spinner size="sm" color="primary" />
              <span>{t("saves.detecting")}</span>
            </div>
          ) : locations.length === 0 ? (
            <div className="surface-subcard rounded-xl p-4 text-center text-default-500">
              {t("saves.empty")}
            </div>
          ) : (
            <div className="space-y-2">
              {locations.map((loc) => {
                const isBusy = busyPath === loc.path;
                return (
                  <div
                    key={loc.path}
                    className="surface-subcard rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge size="sm" tone={badgeToneForSource(loc.source)}>
                          {loc.label}
                        </StatusBadge>
                        {!loc.exists ? (
                          <StatusBadge size="sm" tone="default">
                            {t("saves.notCreated")}
                          </StatusBadge>
                        ) : (
                          <span className="text-[11px] text-default-500">
                            {loc.fileCount === 1
                              ? t("saves.fileSingular")
                              : t("saves.filesCount", { count: loc.fileCount })}
                            {" · "}
                            {formatBytes(loc.totalBytes, locale)}
                            {loc.lastModifiedMs
                              ? ` · ${formatRelativeDate(
                                  new Date(loc.lastModifiedMs).toISOString(),
                                  locale
                                )}`
                              : ""}
                          </span>
                        )}
                      </div>
                      <div
                        className="font-mono text-[11px] text-foreground truncate"
                        title={loc.path}
                      >
                        {loc.path}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant="flat"
                        className="text-xs font-medium"
                        isDisabled={!loc.exists || isBusy}
                        startContent={<FolderOpen weight="fill" size="1em" />}
                        onPress={() => void handleOpenFolder(loc.path)}
                      >
                        {t("saves.open")}
                      </Button>
                      <Button
                        size="sm"
                        variant="flat"
                        color="primary"
                        className="text-xs font-medium"
                        isLoading={isBusy}
                        isDisabled={!loc.exists || loc.fileCount === 0}
                        startContent={
                          !isBusy ? <Archive weight="fill" size="1em" /> : undefined
                        }
                        onPress={() => void handleBackupZip(loc)}
                      >
                        {t("saves.backup")}
                      </Button>
                      <Button
                        size="sm"
                        variant="flat"
                        className="text-xs font-medium"
                        isDisabled={isBusy}
                        startContent={<ClockCounterClockwise weight="bold" size="1em" />}
                        onPress={() => setRestoreTarget(loc)}
                      >
                        {t("saves.restore")}
                      </Button>
                      {loc.source === "custom" && (
                        <Button
                          size="sm"
                          isIconOnly
                          variant="light"
                          aria-label={t("saves.clearCustom")}
                          onPress={handleClearCustomFolder}
                        >
                          <X size="1em" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-xl p-2.5 text-[11px] ${
                feedback.tone === "success"
                  ? "bg-success/10 text-success"
                  : "bg-danger/10 text-danger"
              }`}
            >
              {feedback.text}
            </div>
          )}
        </CardBody>
      </Card>

      <Modal
        isOpen={Boolean(restoreTarget)}
        onOpenChange={(open) => {
          if (!open) setRestoreTarget(null);
        }}
        size="md"
        placement="center"
        backdrop="blur"
        classNames={{
          base: "surface-card text-foreground",
          header: "border-b border-divider",
          footer: "border-t border-divider",
          closeButton:
            "hover:bg-content2 text-default-500 hover:text-foreground transition-colors",
        }}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="text-sm font-semibold flex items-center gap-2">
                <ClockCounterClockwise
                  weight="bold"
                  size="1.15em"
                  className={accentIconClass}
                />
                {t("saves.restoreModalTitle")}
              </ModalHeader>
              <ModalBody className="py-4 space-y-2.5 text-xs">
                <p className="text-default-500 leading-relaxed">
                  {t("saves.restoreModalDesc")}
                </p>
                {restoreTarget && (
                  <div className="surface-subcard rounded-xl p-2.5 font-mono text-[11px] text-foreground break-all">
                    {restoreTarget.path}
                  </div>
                )}
              </ModalBody>
              <ModalFooter>
                <Button size="sm" variant="flat" onPress={onClose}>
                  {t("common.cancel")}
                </Button>
                <Button
                  size="sm"
                  color="primary"
                  className="font-medium"
                  startContent={<ClockCounterClockwise weight="bold" size="1em" />}
                  onPress={() => void handleConfirmRestore()}
                >
                  {t("saves.restoreChooseZip")}
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
