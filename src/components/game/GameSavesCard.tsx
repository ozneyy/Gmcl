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
  Switch,
} from "@heroui/react";
import {
  Archive,
  ArrowsClockwise,
  ClockCounterClockwise,
  Cloud,
  CloudArrowDown,
  CloudArrowUp,
  Desktop,
  FloppyDisk,
  FolderOpen,
  FolderPlus,
  Trash,
  X,
} from "@phosphor-icons/react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatBytes, formatRelativeDate } from "@/lib/format";
import { useTranslation } from "@/lib/i18n";
import {
  isTauri,
  nativeBackupSaveZip,
  nativeCloudDeleteSnapshot,
  nativeCloudGetGameStatus,
  nativeCloudRestoreGameSave,
  nativeCloudUploadGameSave,
  nativeDetectGameSaves,
  nativeOpenSaveFolder,
  nativeRestoreSaveZip,
  pickDirectory,
  pickSaveZipDestination,
  pickZipFile,
} from "@/services/tauriBridge";
import { useAppStore } from "@/stores/useAppStore";
import type {
  CloudSnapshotMeta,
  CloudSyncStatus,
  DetectedSaveLocation,
  Game,
} from "@/types/gmcl";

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
  const cloudCfg = useAppStore((s) => s.settings.cloudSaves);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const isGameIncludedInCloud =
    cloudCfg?.syncMode === "all" ||
    (cloudCfg?.selectedGameIds ?? []).includes(game.id);

  const handleToggleGameCloudInclude = (checked: boolean) => {
    if (!cloudCfg) return;
    const next = new Set(cloudCfg.selectedGameIds ?? []);
    if (checked) next.add(game.id);
    else next.delete(game.id);
    updateSettings({
      cloudSaves: {
        ...cloudCfg,
        syncMode: "selected",
        selectedGameIds: Array.from(next),
      },
    });
  };

  const [locations, setLocations] = useState<DetectedSaveLocation[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "danger"; text: string } | null>(
    null
  );
  const [restoreTarget, setRestoreTarget] = useState<DetectedSaveLocation | null>(null);

  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus | null>(null);
  const [cloudBusy, setCloudBusy] = useState<"upload" | "status" | "restore" | null>(null);
  const [cloudHistoryOpen, setCloudHistoryOpen] = useState(false);
  const [deletingSnapId, setDeletingSnapId] = useState<string | null>(null);

  const primaryLocalSave = locations.find((l) => l.exists && l.fileCount > 0) ?? null;

  const refreshCloudStatus = useCallback(
    async (localSavePath?: string | null) => {
      if (!isTauri() || !cloudCfg?.enabled || !cloudCfg.remoteName) {
        setCloudStatus(null);
        return;
      }
      setCloudBusy("status");
      try {
        const res = await nativeCloudGetGameStatus({
          config: cloudCfg,
          gameId: game.id,
          gameTitle: game.title,
          localSavePath: localSavePath ?? null,
        });
        setCloudStatus(res);
      } catch {
        setCloudStatus(null);
      } finally {
        setCloudBusy(null);
      }
    },
    [cloudCfg, game.id, game.title]
  );

  useEffect(() => {
    void refreshCloudStatus(primaryLocalSave?.path ?? game.savePath ?? null);
  }, [refreshCloudStatus, primaryLocalSave?.path, game.savePath]);

  const handleCloudUpload = async () => {
    if (!isTauri() || !cloudCfg?.enabled || !primaryLocalSave) return;
    setCloudBusy("upload");
    setFeedback(null);
    try {
      const res = await nativeCloudUploadGameSave({
        config: cloudCfg,
        gameId: game.id,
        gameTitle: game.title,
        localSavePath: primaryLocalSave.path,
        sourceLabel: primaryLocalSave.label,
        force: false,
      });
      if (res.skipped) {
        setFeedback({ tone: "success", text: t("saves.cloud.skipped") });
      } else {
        setFeedback({
          tone: "success",
          text: t("saves.cloud.uploaded", {
            size: formatBytes(res.snapshot?.zipBytes ?? 0, locale),
          }),
        });
      }
      await refreshCloudStatus(primaryLocalSave.path);
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    } finally {
      setCloudBusy(null);
    }
  };

  const handleCloudRestore = async (snap: CloudSnapshotMeta) => {
    if (!isTauri() || !cloudCfg?.enabled) return;
    const targetDir = primaryLocalSave?.path ?? game.savePath ?? locations[0]?.path;
    if (!targetDir) {
      setFeedback({ tone: "danger", text: t("saves.cloud.noTargetDir") });
      return;
    }
    setCloudBusy("restore");
    setCloudHistoryOpen(false);
    setFeedback(null);
    try {
      const res = await nativeCloudRestoreGameSave({
        config: cloudCfg,
        gameId: game.id,
        gameTitle: game.title,
        snapshotId: snap.id,
        targetDir,
      });
      setFeedback({
        tone: "success",
        text: t("saves.restoreDone", {
          count: res.fileCount,
          size: formatBytes(res.totalBytes, locale),
        }),
      });
      await detect();
      await refreshCloudStatus(targetDir);
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    } finally {
      setCloudBusy(null);
    }
  };

  const handleCloudDeleteSnapshot = async (snapId: string) => {
    if (!isTauri() || !cloudCfg?.enabled) return;
    setDeletingSnapId(snapId);
    try {
      await nativeCloudDeleteSnapshot({
        config: cloudCfg,
        gameId: game.id,
        gameTitle: game.title,
        snapshotId: snapId,
      });
      await refreshCloudStatus(primaryLocalSave?.path ?? null);
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    } finally {
      setDeletingSnapId(null);
    }
  };

  const cloudBadge = (): { tone: "success" | "warning" | "primary" | "danger" | "default"; label: string } => {
    switch (cloudStatus?.state) {
      case "synced":
        return { tone: "success", label: t("saves.cloud.synced") };
      case "local_newer":
        return { tone: "warning", label: t("saves.cloud.localNewer") };
      case "cloud_newer":
        return { tone: "primary", label: t("saves.cloud.cloudNewer") };
      case "conflict":
        return { tone: "danger", label: t("saves.cloud.conflict") };
      default:
        return { tone: "default", label: t("saves.cloud.neverSynced") };
    }
  };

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
      await refreshCloudStatus(target.path);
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

          {cloudCfg?.enabled && cloudCfg.remoteName && (
            <div className="surface-subcard rounded-xl px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Cloud weight="fill" size="1.15em" className={accentIconClass} />
                <StatusBadge size="sm" tone={cloudBadge().tone}>
                  {cloudBadge().label}
                </StatusBadge>
                {cloudStatus?.latestSnapshot && (
                  <span className="text-[11px] text-default-500 truncate">
                    {formatRelativeDate(cloudStatus.latestSnapshot.createdAt, locale)}
                    {" · "}
                    {cloudStatus.latestSnapshot.deviceName}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {cloudCfg.syncMode !== "all" && (
                  <Switch
                    size="sm"
                    isSelected={isGameIncludedInCloud}
                    onValueChange={handleToggleGameCloudInclude}
                    aria-label={t("saves.cloud.autoSyncToggle")}
                  >
                    <span className="text-[11px] text-default-500">
                      {t("saves.cloud.autoSyncToggle")}
                    </span>
                  </Switch>
                )}
                <Button
                  size="sm"
                  variant="flat"
                  color="primary"
                  className="text-xs font-medium"
                  isLoading={cloudBusy === "upload"}
                  isDisabled={!primaryLocalSave || cloudBusy === "restore"}
                  startContent={
                    cloudBusy !== "upload" ? <CloudArrowUp weight="bold" size="1em" /> : undefined
                  }
                  onPress={() => void handleCloudUpload()}
                >
                  {t("saves.cloud.upload")}
                </Button>
                <Button
                  size="sm"
                  variant="flat"
                  className="text-xs font-medium"
                  isDisabled={(cloudStatus?.snapshots.length ?? 0) === 0 || cloudBusy === "restore"}
                  startContent={<ClockCounterClockwise weight="bold" size="1em" />}
                  onPress={() => setCloudHistoryOpen(true)}
                >
                  {t("saves.cloud.versions", {
                    count: cloudStatus?.snapshots.length ?? 0,
                  })}
                </Button>
              </div>
            </div>
          )}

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

      <Modal
        isOpen={cloudHistoryOpen}
        onOpenChange={setCloudHistoryOpen}
        size="lg"
        placement="center"
        backdrop="blur"
        scrollBehavior="inside"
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
                <Cloud weight="fill" size="1.15em" className={accentIconClass} />
                {t("saves.cloud.historyTitle")}
              </ModalHeader>
              <ModalBody className="py-4 space-y-2.5 text-xs">
                <p className="text-[11px] text-default-500">
                  {t("saves.cloud.historyDesc")}
                </p>
                <div className="space-y-2">
                  {(cloudStatus?.snapshots ?? []).map((snap) => (
                    <div
                      key={snap.id}
                      className="surface-subcard rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-xs">
                            {formatRelativeDate(snap.createdAt, locale)}
                          </span>
                          <StatusBadge size="sm" tone="default" icon={<Desktop size="0.9em" />}>
                            {snap.deviceName}
                          </StatusBadge>
                        </div>
                        <div className="text-[11px] text-default-500 font-mono">
                          {new Date(snap.createdAt).toLocaleString(locale)} ·{" "}
                          {snap.fileCount === 1
                            ? t("saves.fileSingular")
                            : t("saves.filesCount", { count: snap.fileCount })}{" "}
                          · {formatBytes(snap.zipBytes, locale)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          size="sm"
                          color="primary"
                          variant="flat"
                          startContent={<CloudArrowDown weight="bold" size="1em" />}
                          onPress={() => void handleCloudRestore(snap)}
                        >
                          {t("saves.restore")}
                        </Button>
                        <Button
                          size="sm"
                          isIconOnly
                          variant="light"
                          color="danger"
                          isLoading={deletingSnapId === snap.id}
                          aria-label={t("common.delete")}
                          onPress={() => void handleCloudDeleteSnapshot(snap.id)}
                        >
                          {deletingSnapId !== snap.id && <Trash size="1em" />}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </ModalBody>
              <ModalFooter>
                <Button size="sm" variant="flat" onPress={onClose}>
                  {t("common.close")}
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
