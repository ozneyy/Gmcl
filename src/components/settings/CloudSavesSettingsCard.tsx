import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Card,
  CardBody,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Progress,
  Select,
  SelectItem,
  Switch,
  Tab,
  Tabs,
} from "@heroui/react";
import {
  ArrowsClockwise,
  CheckCircle,
  Cloud,
  CloudArrowUp,
  Database,
  Desktop,
  DownloadSimple,
  GameController,
  LinkBreak,
  LockKey,
  MagnifyingGlass,
  Plug,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { CloudProviderIcon } from "@/components/settings/CloudProviderIcon";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatBytes } from "@/lib/format";
import { useTranslation } from "@/lib/i18n";
import {
  isTauri,
  listenRcloneInstallProgress,
  nativeCloudCancelOAuth,
  nativeCloudConnectCredentials,
  nativeCloudConnectOAuth,
  nativeCloudDisconnectRemote,
  nativeCloudGetDeviceName,
  nativeCloudInstallRclone,
  nativeCloudRcloneStatus,
  nativeCloudTestConnection,
  nativeCloudUploadGameSave,
  nativeDetectGameSaves,
} from "@/services/tauriBridge";
import { useAppStore } from "@/stores/useAppStore";
import type {
  CloudQuotaInfo,
  CloudSavesSettings,
  RcloneInstallProgress,
  RcloneStatus,
} from "@/types/gmcl";

const DEFAULT_CLOUD_SETTINGS: CloudSavesSettings = {
  enabled: false,
  remoteName: "gmcl_cloud",
  rootFolder: "GmclSaves",
  useSystemRcloneConfig: false,
  autoBackupOnExit: true,
  maxSnapshotsPerGame: 5,
  deviceName: "",
  syncMode: "selected",
  selectedGameIds: [],
};

const OAUTH_PROVIDERS = [
  { id: "drive", name: "Google Drive", badge: "15 Go · OAuth", color: "text-emerald-400" },
  { id: "onedrive", name: "OneDrive", badge: "Microsoft", color: "text-sky-400" },
  { id: "dropbox", name: "Dropbox", badge: "OAuth", color: "text-blue-400" },
  { id: "pcloud", name: "pCloud", badge: "10 Go · OAuth", color: "text-cyan-400" },
  { id: "box", name: "Box", badge: "10 Go · OAuth", color: "text-indigo-400" },
] as const;

const PROVIDER_LABELS: Record<string, string> = {
  drive: "Google Drive",
  onedrive: "OneDrive",
  dropbox: "Dropbox",
  pcloud: "pCloud",
  box: "Box",
  mega: "MEGA",
  webdav: "WebDAV",
  s3: "S3 / Cloudflare R2",
};

const SNAPSHOT_LIMITS = [3, 5, 10] as const;

interface CloudSavesSettingsCardProps {
  accentIconClass: string;
}

export function CloudSavesSettingsCard({ accentIconClass }: CloudSavesSettingsCardProps) {
  const { t } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const games = useAppStore((s) => s.games);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const cloudCfg: CloudSavesSettings = {
    ...DEFAULT_CLOUD_SETTINGS,
    ...(settings.cloudSaves ?? {}),
  };

  const patchCloud = useCallback(
    (patch: Partial<CloudSavesSettings>) => {
      updateSettings({
        cloudSaves: {
          ...DEFAULT_CLOUD_SETTINGS,
          ...(useAppStore.getState().settings.cloudSaves ?? {}),
          ...patch,
        },
      });
    },
    [updateSettings]
  );

  const [rcloneStatus, setRcloneStatus] = useState<RcloneStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState<RcloneInstallProgress | null>(null);
  const [connectingProvider, setConnectingProvider] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [quota, setQuota] = useState<CloudQuotaInfo | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "danger" | "warning"; text: string } | null>(
    null
  );
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; uploaded: number; skipped: number } | null>(null);
  const [credTab, setCredTab] = useState<"webdav" | "mega" | "s3">("webdav");
  const [showCreds, setShowCreds] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [gameSearch, setGameSearch] = useState("");

  // Formulaire identifiants
  const [webdavUrl, setWebdavUrl] = useState("");
  const [webdavVendor, setWebdavVendor] = useState("other");
  const [webdavUser, setWebdavUser] = useState("");
  const [webdavPass, setWebdavPass] = useState("");
  const [megaUser, setMegaUser] = useState("");
  const [megaPass, setMegaPass] = useState("");
  const [s3Provider, setS3Provider] = useState("Cloudflare");
  const [s3Endpoint, setS3Endpoint] = useState("");
  const [s3AccessKey, setS3AccessKey] = useState("");
  const [s3SecretKey, setS3SecretKey] = useState("");
  const [s3Region, setS3Region] = useState("auto");

  const refreshStatus = useCallback(async (useSys = cloudCfg.useSystemRcloneConfig) => {
    if (!isTauri()) {
      setRcloneStatus({
        installed: true,
        path: "C:\\Users\\Demo\\AppData\\Roaming\\Gmcl\\bin\\rclone.exe",
        version: "rclone v1.68.2",
        configPath: "C:\\Users\\Demo\\AppData\\Roaming\\Gmcl\\rclone.conf",
        remotes: [],
      });
      return;
    }
    setLoadingStatus(true);
    try {
      const status = await nativeCloudRcloneStatus(useSys);
      setRcloneStatus(status);
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    } finally {
      setLoadingStatus(false);
    }
  }, [cloudCfg.useSystemRcloneConfig]);

  useEffect(() => {
    void refreshStatus(cloudCfg.useSystemRcloneConfig);
    if (isTauri() && !cloudCfg.deviceName) {
      void nativeCloudGetDeviceName().then((name) => {
        if (name) patchCloud({ deviceName: name });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void listenRcloneInstallProgress((p) => setInstallProgress(p)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const activeRemote = rcloneStatus?.remotes.find((r) => r.name === cloudCfg.remoteName) ?? null;
  const activeProviderLabel =
    PROVIDER_LABELS[activeRemote?.providerType ?? cloudCfg.providerType ?? ""] ??
    activeRemote?.providerType ??
    cloudCfg.remoteName;

  const handleInstallRclone = async () => {
    if (!isTauri()) return;
    setInstalling(true);
    setFeedback(null);
    setInstallProgress({ downloaded: 0, total: null, percent: 0, stage: "downloading" });
    try {
      const status = await nativeCloudInstallRclone();
      setRcloneStatus(status);
      setFeedback({ tone: "success", text: t("settings.cloud.installDone") });
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    } finally {
      setInstalling(false);
      setInstallProgress(null);
    }
  };

  const handleConnectOAuth = async (providerId: string) => {
    if (!isTauri()) {
      setFeedback({ tone: "warning", text: t("settings.cloud.webPreviewHint") });
      return;
    }
    setConnectingProvider(providerId);
    setFeedback(null);
    try {
      const res = await nativeCloudConnectOAuth(providerId, cloudCfg.remoteName || "gmcl_cloud");
      setQuota(res.quota ?? null);
      patchCloud({
        enabled: true,
        remoteName: res.remoteName,
        providerType: res.providerType,
        useSystemRcloneConfig: false,
      });
      await refreshStatus(false);
      setFeedback({
        tone: "success",
        text: t("settings.cloud.connectedSuccess", {
          provider: PROVIDER_LABELS[res.providerType] ?? res.providerType,
        }),
      });
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    } finally {
      setConnectingProvider(null);
    }
  };

  const handleConnectCredentials = async () => {
    if (!isTauri()) {
      setFeedback({ tone: "warning", text: t("settings.cloud.webPreviewHint") });
      return;
    }
    setConnectingProvider(credTab);
    setFeedback(null);
    try {
      const res = await nativeCloudConnectCredentials({
        remoteName: cloudCfg.remoteName || "gmcl_cloud",
        provider: credTab,
        webdavUrl,
        webdavVendor,
        webdavUser,
        webdavPass,
        megaUser,
        megaPass,
        s3Provider,
        s3Endpoint,
        s3AccessKeyId: s3AccessKey,
        s3SecretAccessKey: s3SecretKey,
        s3Region,
      });
      setQuota(res.quota ?? null);
      patchCloud({
        enabled: true,
        remoteName: res.remoteName,
        providerType: res.providerType,
        useSystemRcloneConfig: false,
      });
      setWebdavPass("");
      setMegaPass("");
      setS3SecretKey("");
      setShowCreds(false);
      await refreshStatus(false);
      setFeedback({
        tone: "success",
        text: t("settings.cloud.connectedSuccess", {
          provider: PROVIDER_LABELS[res.providerType] ?? res.providerType,
        }),
      });
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    } finally {
      setConnectingProvider(null);
    }
  };

  const handleTest = async () => {
    if (!isTauri()) return;
    setTesting(true);
    setFeedback(null);
    try {
      const res = await nativeCloudTestConnection(cloudCfg);
      setQuota(res.quota ?? null);
      patchCloud({ providerType: res.providerType });
      setFeedback({ tone: "success", text: t("settings.cloud.testOk") });
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    } finally {
      setTesting(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnectOpen(false);
    if (!isTauri()) return;
    try {
      await nativeCloudDisconnectRemote(cloudCfg.remoteName, cloudCfg.useSystemRcloneConfig);
      setQuota(null);
      patchCloud({ enabled: false, providerType: undefined });
      await refreshStatus(cloudCfg.useSystemRcloneConfig);
      setFeedback({ tone: "success", text: t("settings.cloud.disconnectedOk") });
    } catch (err) {
      setFeedback({ tone: "danger", text: String(err) });
    }
  };

  const selectedIdsSet = new Set(cloudCfg.selectedGameIds ?? []);
  const gamesToSync =
    cloudCfg.syncMode === "all"
      ? games
      : games.filter((g) => selectedIdsSet.has(g.id));

  const filteredGames = gameSearch.trim()
    ? games.filter((g) =>
        g.title.toLowerCase().includes(gameSearch.trim().toLowerCase())
      )
    : games;

  const toggleGameSelection = (gameId: string, selected: boolean) => {
    const next = new Set(cloudCfg.selectedGameIds ?? []);
    if (selected) next.add(gameId);
    else next.delete(gameId);
    patchCloud({ selectedGameIds: Array.from(next) });
  };

  const handleBackupAll = async () => {
    if (!isTauri() || !activeRemote || gamesToSync.length === 0) return;
    setFeedback(null);
    let done = 0;
    let uploaded = 0;
    let skipped = 0;
    const total = gamesToSync.length;
    setBatchProgress({ done, total, uploaded, skipped });

    for (const g of gamesToSync) {
      try {
        let localPath = g.savePath;
        let sourceLabel = "Dossier personnalisé";
        if (!localPath) {
          const detected = await nativeDetectGameSaves({
            title: g.title,
            steamAppId: g.steamAppId,
            developer: g.developer,
            installPath: g.installPath,
            customSavePath: g.savePath,
          });
          const best = detected.find((d) => d.exists && d.fileCount > 0);
          if (best) {
            localPath = best.path;
            sourceLabel = best.label;
          }
        }
        if (localPath) {
          const res = await nativeCloudUploadGameSave({
            config: { ...cloudCfg, enabled: true },
            gameId: g.id,
            gameTitle: g.title,
            localSavePath: localPath,
            sourceLabel,
            force: false,
          });
          if (res.skipped) skipped++;
          else uploaded++;
        }
      } catch {
        // continue batch
      } finally {
        done++;
        setBatchProgress({ done, total, uploaded, skipped });
      }
    }

    setBatchProgress(null);
    setFeedback({
      tone: "success",
      text: t("settings.cloud.batchDone", { uploaded, skipped }),
    });
  };

  const quotaPercent =
    quota?.total && quota.total > 0 && quota.used != null
      ? Math.min(100, Math.round((quota.used / quota.total) * 100))
      : null;

  return (
    <div className="space-y-3 pt-2">
      {/* 1. Moteur Rclone */}
      <Card shadow="none" className="surface-card">
        <CardBody className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Cloud weight="fill" size="1.25em" className={accentIconClass} />
              <div>
                <div className="text-sm font-semibold flex items-center gap-2">
                  <span>{t("settings.cloud.title")}</span>
                  {rcloneStatus?.installed && (
                    <StatusBadge tone="success">
                      {rcloneStatus.version ?? t("settings.cloud.rcloneReady")}
                    </StatusBadge>
                  )}
                </div>
                <div className="text-[11px] text-default-500">
                  {t("settings.cloud.desc")}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {rcloneStatus?.installed && (
                <>
                  <Button
                    size="sm"
                    variant="flat"
                    isIconOnly
                    isLoading={loadingStatus}
                    aria-label={t("saves.refresh")}
                    onPress={() => void refreshStatus(cloudCfg.useSystemRcloneConfig)}
                  >
                    {!loadingStatus && <ArrowsClockwise weight="bold" size="1.05em" />}
                  </Button>
                  <Switch
                    size="sm"
                    isSelected={cloudCfg.enabled}
                    isDisabled={!activeRemote}
                    onValueChange={(v) => patchCloud({ enabled: v })}
                    aria-label={t("settings.cloud.enable")}
                  />
                </>
              )}
            </div>
          </div>

          {!isTauri() && (
            <div className="rounded-xl bg-content2/60 px-3 py-2 text-[11px] text-default-500">
              {t("settings.cloud.webPreviewHint")}
            </div>
          )}

          {rcloneStatus && !rcloneStatus.installed && (
            <div className="rounded-xl bg-content2/60 border border-divider/60 p-3.5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold">
                    {t("settings.cloud.installTitle")}
                  </div>
                  <div className="text-[11px] text-default-500">
                    {t("settings.cloud.installDesc")}
                  </div>
                </div>
                <Button
                  size="sm"
                  color="primary"
                  className="shrink-0"
                  isLoading={installing}
                  startContent={!installing && <DownloadSimple weight="bold" size="1.05em" />}
                  onPress={() => void handleInstallRclone()}
                >
                  {t("settings.cloud.installBtn")}
                </Button>
              </div>
              {installing && installProgress && (
                <div className="space-y-1">
                  <Progress
                    size="sm"
                    color="primary"
                    value={installProgress.percent}
                    aria-label="Rclone download progress"
                  />
                  <div className="flex justify-between text-[11px] text-default-500 font-mono">
                    <span>
                      {installProgress.stage === "extracting"
                        ? t("settings.cloud.extracting")
                        : formatBytes(installProgress.downloaded)}
                    </span>
                    <span>{installProgress.percent}%</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-xl px-3 py-2 text-xs flex items-center gap-2 ${
                feedback.tone === "success"
                  ? "bg-success/10 text-success border border-success/25"
                  : feedback.tone === "warning"
                  ? "bg-warning/10 text-warning border border-warning/25"
                  : "bg-danger/10 text-danger border border-danger/25"
              }`}
            >
              {feedback.tone === "success" ? (
                <CheckCircle weight="fill" size="1.1em" className="shrink-0" />
              ) : (
                <WarningCircle weight="fill" size="1.1em" className="shrink-0" />
              )}
              <span className="truncate">{feedback.text}</span>
            </div>
          )}
        </CardBody>
      </Card>

      {/* 2. Compte connecté */}
      {rcloneStatus?.installed && activeRemote && (
        <Card shadow="none" className="surface-card">
          <CardBody className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CloudProviderIcon
                  provider={activeRemote.providerType ?? cloudCfg.providerType ?? "webdav"}
                  size={24}
                />
                <div>
                  <div className="text-sm font-semibold flex items-center gap-2">
                    <span>{activeProviderLabel}</span>
                    <StatusBadge tone="success">
                      {t("settings.debrid.connected")}
                    </StatusBadge>
                  </div>
                  <div className="text-[11px] text-default-500 font-mono">
                    {activeRemote.name}:{cloudCfg.rootFolder || "GmclSaves"}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="flat"
                  isLoading={testing}
                  startContent={!testing && <Plug weight="bold" size="1.05em" />}
                  onPress={() => void handleTest()}
                >
                  {t("settings.debrid.test")}
                </Button>
                <Button
                  size="sm"
                  color="primary"
                  isDisabled={gamesToSync.length === 0}
                  isLoading={batchProgress !== null}
                  startContent={
                    batchProgress === null && <CloudArrowUp weight="bold" size="1.05em" />
                  }
                  onPress={() => void handleBackupAll()}
                >
                  {batchProgress
                    ? `${batchProgress.done}/${batchProgress.total}`
                    : t("settings.cloud.backupSelected", { count: gamesToSync.length })}
                </Button>
                {!cloudCfg.useSystemRcloneConfig && (
                  <Button
                    size="sm"
                    variant="flat"
                    color="danger"
                    startContent={<LinkBreak weight="bold" size="1.05em" />}
                    onPress={() => setDisconnectOpen(true)}
                  >
                    {t("settings.cloud.disconnect")}
                  </Button>
                )}
              </div>
            </div>

            {quota && quotaPercent !== null && (
              <div className="space-y-1 pt-1">
                <Progress
                  size="sm"
                  color={quotaPercent > 90 ? "danger" : quotaPercent > 75 ? "warning" : "primary"}
                  value={quotaPercent}
                  aria-label="Cloud storage usage"
                />
                <div className="flex justify-between text-[11px] text-default-500 font-mono">
                  <span>
                    {formatBytes(quota.used ?? 0)} / {formatBytes(quota.total ?? 0)}
                  </span>
                  <span>
                    {t("settings.cloud.freeSpace", {
                      size: formatBytes(quota.free ?? 0),
                    })}
                  </span>
                </div>
              </div>
            )}
          </CardBody>
        </Card>
      )}

      {/* 3. Choix du fournisseur (Connexion 1-clic + Identifiants) */}
      {rcloneStatus?.installed && (
        <Card shadow="none" className="surface-card">
          <CardBody className="p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold">{t("settings.cloud.providersTitle")}</div>
                <div className="text-[11px] text-default-500">
                  {t("settings.cloud.providersDesc")}
                </div>
              </div>
              {connectingProvider && (
                <Button
                  size="sm"
                  variant="flat"
                  color="danger"
                  startContent={<X weight="bold" size="1em" />}
                  onPress={() => void nativeCloudCancelOAuth()}
                >
                  {t("settings.cloud.cancelOAuth")}
                </Button>
              )}
            </div>

            {connectingProvider &&
              OAUTH_PROVIDERS.some((p) => p.id === connectingProvider) && (
                <div className="rounded-xl bg-primary/10 border border-primary/30 px-3 py-2 text-xs text-primary">
                  {t("settings.cloud.waitingBrowser", {
                    provider: PROVIDER_LABELS[connectingProvider] ?? connectingProvider,
                  })}
                </div>
              )}

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {OAUTH_PROVIDERS.map((p) => {
                const isActive =
                  activeRemote?.providerType === p.id;
                const isBusy = connectingProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={connectingProvider !== null && !isBusy}
                    onClick={() => void handleConnectOAuth(p.id)}
                    className={`group flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition-colors ${
                      isActive
                        ? "border-success/50 bg-success/10"
                        : "border-divider/70 bg-content2/40 hover:border-primary/50 hover:bg-content2/80"
                    } disabled:opacity-50`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <CloudProviderIcon provider={p.id} size={22} />
                      {isActive && (
                        <CheckCircle weight="fill" size="1em" className="text-success" />
                      )}
                    </div>
                    <div className="text-xs font-semibold">{p.name}</div>
                    <div className="text-[10px] text-default-500">
                      {isBusy ? t("settings.cloud.connecting") : p.badge}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Connexion par identifiants (WebDAV / MEGA / S3) */}
            <div className="pt-1 border-t border-divider/60 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreds((v) => !v)}
                  className="text-xs font-medium text-default-600 hover:text-foreground flex items-center gap-1.5"
                >
                  <LockKey weight="bold" size="1em" />
                  <span>{t("settings.cloud.otherProvidersToggle")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="text-[11px] text-default-500 hover:text-foreground"
                >
                  {t("settings.cloud.advancedToggle")}
                </button>
              </div>

              {showCreds && (
                <div className="rounded-xl bg-content2/40 border border-divider/60 p-3 space-y-3">
                  <Tabs
                    size="sm"
                    selectedKey={credTab}
                    onSelectionChange={(k) => setCredTab(k as "webdav" | "mega" | "s3")}
                    classNames={{
                      tabList: "bg-content2/90 p-1 rounded-xl",
                      cursor: "!bg-primary shadow-none",
                      tabContent: "group-data-[selected=true]:!text-primary-foreground font-medium",
                    }}
                  >
                    <Tab
                      key="webdav"
                      title={
                        <div className="flex items-center gap-1.5">
                          <CloudProviderIcon provider="webdav" size={14} />
                          <span>WebDAV / NAS</span>
                        </div>
                      }
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                        <Input
                          size="sm"
                          variant="flat"
                          label={t("settings.cloud.webdavUrl")}
                          placeholder="https://cloud.exemple.com/remote.php/dav/files/user/"
                          value={webdavUrl}
                          onValueChange={setWebdavUrl}
                          className="sm:col-span-2"
                        />
                        <Select
                          size="sm"
                          variant="flat"
                          label={t("settings.cloud.webdavVendor")}
                          selectedKeys={[webdavVendor]}
                          onChange={(e) => setWebdavVendor(e.target.value || "other")}
                        >
                          <SelectItem key="nextcloud">Nextcloud</SelectItem>
                          <SelectItem key="owncloud">ownCloud</SelectItem>
                          <SelectItem key="sharepoint">SharePoint</SelectItem>
                          <SelectItem key="other">Autre / NAS / Koofr</SelectItem>
                        </Select>
                        <Input
                          size="sm"
                          variant="flat"
                          label={t("settings.cloud.username")}
                          value={webdavUser}
                          onValueChange={setWebdavUser}
                        />
                        <Input
                          size="sm"
                          variant="flat"
                          type="password"
                          label={t("settings.cloud.password")}
                          value={webdavPass}
                          onValueChange={setWebdavPass}
                          className="sm:col-span-2"
                        />
                      </div>
                    </Tab>
                    <Tab
                      key="mega"
                      title={
                        <div className="flex items-center gap-1.5">
                          <CloudProviderIcon provider="mega" size={14} />
                          <span>MEGA</span>
                        </div>
                      }
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                        <Input
                          size="sm"
                          variant="flat"
                          label="Email MEGA"
                          value={megaUser}
                          onValueChange={setMegaUser}
                        />
                        <Input
                          size="sm"
                          variant="flat"
                          type="password"
                          label={t("settings.cloud.password")}
                          value={megaPass}
                          onValueChange={setMegaPass}
                        />
                      </div>
                    </Tab>
                    <Tab
                      key="s3"
                      title={
                        <div className="flex items-center gap-1.5">
                          <CloudProviderIcon provider="s3" size={14} />
                          <span>S3 / Cloudflare R2</span>
                        </div>
                      }
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                        <Input
                          size="sm"
                          variant="flat"
                          label="Provider"
                          value={s3Provider}
                          onValueChange={setS3Provider}
                        />
                        <Input
                          size="sm"
                          variant="flat"
                          label="Region"
                          value={s3Region}
                          onValueChange={setS3Region}
                        />
                        <Input
                          size="sm"
                          variant="flat"
                          label="Endpoint URL"
                          placeholder="https://<account>.r2.cloudflarestorage.com"
                          value={s3Endpoint}
                          onValueChange={setS3Endpoint}
                          className="sm:col-span-2"
                        />
                        <Input
                          size="sm"
                          variant="flat"
                          label="Access Key ID"
                          value={s3AccessKey}
                          onValueChange={setS3AccessKey}
                        />
                        <Input
                          size="sm"
                          variant="flat"
                          type="password"
                          label="Secret Access Key"
                          value={s3SecretKey}
                          onValueChange={setS3SecretKey}
                        />
                      </div>
                    </Tab>
                  </Tabs>
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      color="primary"
                      isLoading={connectingProvider === credTab}
                      onPress={() => void handleConnectCredentials()}
                    >
                      {t("settings.cloud.connectBtn")}
                    </Button>
                  </div>
                </div>
              )}

              {showAdvanced && (
                <div className="rounded-xl bg-content2/40 border border-divider/60 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium">
                        {t("settings.cloud.useSystemConfig")}
                      </div>
                      <div className="text-[11px] text-default-500">
                        {t("settings.cloud.useSystemConfigDesc")}
                      </div>
                    </div>
                    <Switch
                      size="sm"
                      isSelected={cloudCfg.useSystemRcloneConfig}
                      onValueChange={(v) => {
                        patchCloud({ useSystemRcloneConfig: v });
                        void refreshStatus(v);
                      }}
                    />
                  </div>
                  {rcloneStatus.remotes.length > 0 && (
                    <Select
                      size="sm"
                      variant="flat"
                      label={t("settings.cloud.selectRemote")}
                      selectedKeys={cloudCfg.remoteName ? [cloudCfg.remoteName] : []}
                      onChange={(e) => {
                        const name = e.target.value;
                        const found = rcloneStatus.remotes.find((r) => r.name === name);
                        patchCloud({
                          remoteName: name,
                          providerType: found?.providerType,
                          enabled: Boolean(name),
                        });
                      }}
                    >
                      {rcloneStatus.remotes.map((r) => (
                        <SelectItem key={r.name} textValue={`${r.name} (${r.providerType})`}>
                          {r.name} ({r.providerType})
                        </SelectItem>
                      ))}
                    </Select>
                  )}
                </div>
              )}
            </div>
          </CardBody>
        </Card>
      )}

      {/* 4. Sélection des jeux à synchroniser */}
      <Card shadow="none" className="surface-card">
        <CardBody className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <GameController weight="fill" size="1.15em" className={accentIconClass} />
              <div>
                <div className="text-sm font-semibold flex items-center gap-2">
                  <span>{t("settings.cloud.gamesTitle")}</span>
                  <Chip size="sm" variant="flat" className="font-mono text-[11px]">
                    {gamesToSync.length}/{games.length}
                  </Chip>
                </div>
                <div className="text-[11px] text-default-500">
                  {t("settings.cloud.gamesDesc")}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <Chip
                size="sm"
                variant={cloudCfg.syncMode === "selected" ? "solid" : "flat"}
                color={cloudCfg.syncMode === "selected" ? "primary" : "default"}
                className="cursor-pointer"
                onClick={() => patchCloud({ syncMode: "selected" })}
              >
                {t("settings.cloud.modeSelected")}
              </Chip>
              <Chip
                size="sm"
                variant={cloudCfg.syncMode === "all" ? "solid" : "flat"}
                color={cloudCfg.syncMode === "all" ? "primary" : "default"}
                className="cursor-pointer"
                onClick={() => patchCloud({ syncMode: "all" })}
              >
                {t("settings.cloud.modeAll")}
              </Chip>
            </div>
          </div>

          {cloudCfg.syncMode === "selected" && (
            <div className="space-y-2.5">
              {games.length === 0 ? (
                <div className="rounded-xl bg-content2/50 p-3 text-center text-xs text-default-500">
                  {t("settings.cloud.noGames")}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {games.length > 5 ? (
                      <Input
                        size="sm"
                        variant="flat"
                        placeholder={t("settings.cloud.searchGames")}
                        value={gameSearch}
                        onValueChange={setGameSearch}
                        startContent={<MagnifyingGlass size="1em" className="text-default-400" />}
                        className="max-w-xs"
                      />
                    ) : (
                      <div />
                    )}
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="flat"
                        onPress={() =>
                          patchCloud({ selectedGameIds: games.map((g) => g.id) })
                        }
                      >
                        {t("settings.cloud.selectAll")}
                      </Button>
                      <Button
                        size="sm"
                        variant="flat"
                        onPress={() => patchCloud({ selectedGameIds: [] })}
                      >
                        {t("settings.cloud.selectNone")}
                      </Button>
                    </div>
                  </div>

                  <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                    {filteredGames.map((g) => {
                      const isChecked = selectedIdsSet.has(g.id);
                      return (
                        <div
                          key={g.id}
                          className="surface-subcard rounded-xl px-3 py-2 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {g.coverUrl ? (
                              <img
                                src={g.coverUrl}
                                alt=""
                                className="h-8 w-6 rounded object-cover shrink-0 bg-content2"
                              />
                            ) : (
                              <div className="h-8 w-6 rounded bg-content2 flex items-center justify-center shrink-0">
                                <GameController size="0.9em" className="text-default-400" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate">{g.title}</div>
                              {g.savePath && (
                                <div className="text-[10px] text-default-400 font-mono truncate">
                                  {g.savePath}
                                </div>
                              )}
                            </div>
                          </div>
                          <Switch
                            size="sm"
                            isSelected={isChecked}
                            onValueChange={(v) => toggleGameSelection(g.id, v)}
                            aria-label={g.title}
                          />
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </CardBody>
      </Card>

      {/* 5. Préférences de synchronisation */}
      <Card shadow="none" className="surface-card">
        <CardBody className="p-4 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <Database weight="fill" size="1.15em" className={accentIconClass} />
            <div className="text-sm font-semibold">{t("settings.cloud.syncPrefsTitle")}</div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium">{t("settings.cloud.autoBackupTitle")}</div>
              <div className="text-[11px] text-default-500">
                {t("settings.cloud.autoBackupDesc")}
              </div>
            </div>
            <Switch
              size="sm"
              isSelected={cloudCfg.autoBackupOnExit}
              onValueChange={(v) => patchCloud({ autoBackupOnExit: v })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <Input
              size="sm"
              variant="flat"
              label={t("settings.cloud.rootFolder")}
              value={cloudCfg.rootFolder}
              onValueChange={(v) => patchCloud({ rootFolder: v })}
              classNames={{ input: "font-mono text-xs" }}
            />
            <Input
              size="sm"
              variant="flat"
              label={t("settings.cloud.deviceName")}
              startContent={<Desktop size="1em" className="text-default-400" />}
              value={cloudCfg.deviceName}
              onValueChange={(v) => patchCloud({ deviceName: v })}
            />
            <div className="space-y-1">
              <div className="text-[11px] text-default-500">
                {t("settings.cloud.maxSnapshots")}
              </div>
              <div className="flex gap-1.5">
                {SNAPSHOT_LIMITS.map((n) => (
                  <Chip
                    key={n}
                    size="sm"
                    variant={cloudCfg.maxSnapshotsPerGame === n ? "solid" : "flat"}
                    color={cloudCfg.maxSnapshotsPerGame === n ? "primary" : "default"}
                    className="cursor-pointer font-mono"
                    onClick={() => patchCloud({ maxSnapshotsPerGame: n })}
                  >
                    {n}
                  </Chip>
                ))}
              </div>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Modale confirmation déconnexion */}
      <Modal isOpen={disconnectOpen} onClose={() => setDisconnectOpen(false)} size="sm">
        <ModalContent>
          <ModalHeader className="text-sm font-semibold">
            {t("settings.cloud.disconnectTitle")}
          </ModalHeader>
          <ModalBody className="text-xs text-default-600">
            {t("settings.cloud.disconnectDesc", { name: activeProviderLabel })}
          </ModalBody>
          <ModalFooter>
            <Button size="sm" variant="flat" onPress={() => setDisconnectOpen(false)}>
              {t("settings.cloud.cancelOAuth")}
            </Button>
            <Button size="sm" color="danger" onPress={() => void handleDisconnect()}>
              {t("settings.cloud.disconnect")}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
