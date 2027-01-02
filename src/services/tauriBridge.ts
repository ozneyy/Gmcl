import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import type {
  CloudConnectionTestResult,
  CloudCredentialsConnectRequest,
  CloudSavesSettings,
  CloudSyncStatus,
  CloudUploadResult,
  DetectedSaveLocation,
  RcloneInstallProgress,
  RcloneStatus,
  SaveBackupResult,
  SaveRestoreResult,
} from "@/types/gmcl";
import { openUrl } from "@tauri-apps/plugin-opener";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function windowMinimize(): Promise<void> {
  if (!isTauri()) return;
  await getCurrentWindow().minimize();
}

export async function windowToggleMaximize(): Promise<boolean> {
  if (!isTauri()) return false;
  const win = getCurrentWindow();
  await win.toggleMaximize();
  return win.isMaximized();
}

export async function windowIsMaximized(): Promise<boolean> {
  if (!isTauri()) return false;
  return getCurrentWindow().isMaximized();
}

export async function windowClose(): Promise<void> {
  if (!isTauri()) return;
  await getCurrentWindow().close();
}

export async function setMinimizeToTray(enabled: boolean): Promise<void> {
  if (!isTauri()) return;
  await invoke("set_minimize_to_tray", { enabled });
}

export async function openExternal(url: string): Promise<void> {
  if (isTauri()) {
    await openUrl(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function pickExecutableFile(defaultPath?: string): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await openDialog({
    multiple: false,
    directory: false,
    defaultPath,
    filters: [
      {
        name: "Exécutable de jeu",
        extensions: ["exe", "lnk", "bat", "cmd"],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickDirectory(defaultPath?: string): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await openDialog({
    multiple: false,
    directory: true,
    defaultPath,
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickSaveZipDestination(
  defaultFileName: string
): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await saveDialog({
    defaultPath: defaultFileName,
    filters: [{ name: "Archive ZIP", extensions: ["zip"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickZipFile(): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await openDialog({
    multiple: false,
    directory: false,
    filters: [{ name: "Archive ZIP", extensions: ["zip"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export interface NativeSourceFetchResult {
  status: number;
  body: string;
  etag?: string | null;
  lastModified?: string | null;
  byteSize: number;
}

export async function netFetchSteamStore(pathAndQuery: string): Promise<string> {
  return invoke<string>("net_fetch_steam_store", { pathAndQuery });
}

export async function netFetchSteamWebApi(pathAndQuery: string): Promise<string> {
  return invoke<string>("net_fetch_steam_web_api", { pathAndQuery });
}

export async function netFetchSteamSearch(query: string): Promise<string> {
  return invoke<string>("net_fetch_steam_search", { query });
}

export async function netFetchSteamSpy(query: string): Promise<string> {
  return invoke<string>("net_fetch_steamspy", { query });
}

export async function netFetchSourceJson(
  url: string,
  options?: { etag?: string; lastModified?: string }
): Promise<NativeSourceFetchResult> {
  return invoke<NativeSourceFetchResult>("net_fetch_source_json", {
    url,
    etag: options?.etag ?? null,
    lastModified: options?.lastModified ?? null,
  });
}

export interface DbBootstrapPayload<TGame, TDownload, TSettings, TDebrid> {
  games: TGame[];
  downloads: TDownload[];
  settings: TSettings | null;
  debridAccounts: TDebrid[];
}

export async function dbLoadBootstrap<TGame, TDownload, TSettings, TDebrid>(): Promise<
  DbBootstrapPayload<TGame, TDownload, TSettings, TDebrid> | null
> {
  if (!isTauri()) return null;
  return invoke("db_load_bootstrap");
}

export async function dbUpsertGame<TGame>(game: TGame): Promise<void> {
  if (!isTauri()) return;
  await invoke("db_upsert_game", { game });
}

export async function dbDeleteGame(gameId: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("db_delete_game", { gameId });
}

export async function dbSaveSettings<TSettings>(settings: TSettings): Promise<void> {
  if (!isTauri()) return;
  await invoke("db_save_settings", { settings });
}

export async function dbSaveDebridAccount<TDebrid>(account: TDebrid): Promise<void> {
  if (!isTauri()) return;
  await invoke("db_save_debrid_account", { account });
}

export async function dbSaveDownloads<TDownload>(downloads: TDownload[]): Promise<void> {
  if (!isTauri()) return;
  await invoke("db_save_downloads", { downloads });
}

export type LauncherSource = "steam" | "gog" | "epic" | "riot" | "ubisoft" | "ea";

export interface DetectedGame {
  title: string;
  installPath: string;
  exePath: string;
  diskSizeBytes: number;
  source?: LauncherSource | "local";
  steamAppId?: number;
  launchUri?: string;
}

export interface LaunchGameRequest {
  gameId: string;
  exePath?: string;
  installPath?: string;
  source?: string;
  steamAppId?: number;
  launchUri?: string;
  title?: string;
}

export interface GameStoppedPayload {
  gameId: string;
  playtimeMinutes: number;
  lastPlayed: string;
  weeklyActivity: Array<{ day: string; minutes: number }>;
}

export async function nativeLaunchGame(req: LaunchGameRequest): Promise<number> {
  return invoke<number>("launch_game", { req });
}

export async function nativeStopGame(): Promise<void> {
  if (!isTauri()) return;
  await invoke("stop_game");
}

export async function nativeUninstallGame(
  gameId: string,
  installPath: string | undefined,
  deleteFiles: boolean
): Promise<void> {
  if (!isTauri()) return;
  await invoke("uninstall_game", {
    gameId,
    installPath: installPath ?? null,
    deleteFiles,
  });
}

export async function nativeScanGamesFolder(folderPath: string): Promise<DetectedGame[]> {
  return invoke<DetectedGame[]>("scan_games_folder", { folderPath });
}

export interface ScanProgressPayload {
  percent: number;
  current: number;
  total: number;
  label: string;
  foundCount: number;
}

export async function nativeScanLauncherGames(
  launcher: LauncherSource | "all"
): Promise<DetectedGame[]> {
  return invoke<DetectedGame[]>("scan_launcher_games", { launcher });
}

export async function onScanProgress(
  cb: (payload: ScanProgressPayload) => void
): Promise<UnlistenFn | null> {
  if (!isTauri()) return null;
  return listen<ScanProgressPayload>("gmcl://scan-progress", (e) => cb(e.payload));
}

export async function onGameStopped(
  cb: (payload: GameStoppedPayload) => void
): Promise<UnlistenFn | null> {
  if (!isTauri()) return null;
  return listen<GameStoppedPayload>("gmcl://game-stopped", (e) => cb(e.payload));
}

export async function onTrayPauseAll(cb: () => void): Promise<UnlistenFn | null> {
  if (!isTauri()) return null;
  return listen("gmcl://tray-pause-all", () => cb());
}

export interface DebridTestResult {
  connected: boolean;
  planLabel: string;
  username?: string | null;
  error?: string | null;
}

export interface ResolvedDirectLink {
  url: string;
  filename?: string | null;
  fileSize?: number | null;
}

export async function nativeDebridTestAccount(
  providerId: string,
  apiKey: string
): Promise<DebridTestResult> {
  return invoke<DebridTestResult>("debrid_test_account", { providerId, apiKey });
}

export async function nativeDebridResolveRelease(
  providerId: string,
  uri: string,
  apiKey?: string
): Promise<ResolvedDirectLink[]> {
  return invoke<ResolvedDirectLink[]>("debrid_resolve_release", {
    providerId,
    uri,
    apiKey: apiKey ?? null,
  });
}

export interface NativeStartDownloadRequest {
  gameId: string;
  gameTitle: string;
  coverUrl: string;
  releaseTitle: string;
  sourceName: string;
  uri: string;
  protocol: string;
  totalBytes: number;
  destinationDir: string;
  debridProviderId?: string | null;
  debridApiKey?: string | null;
  aria2Connections: number;
  speedLimitMbps: number;
  autoExtract: boolean;
  deleteArchiveAfterExtract: boolean;
}

export interface NativeDownloadsTickPayload<TDownload> {
  downloads: TDownload[];
  totalSpeedMbps: number;
}

export interface NativeDownloadCompletedPayload {
  gameId: string;
  installPath: string;
  exePath?: string | null;
  diskSizeBytes: number;
  sourceName: string;
}

export async function nativeDownloadStart<TDownload>(
  req: NativeStartDownloadRequest
): Promise<TDownload> {
  return invoke<TDownload>("download_start", { req });
}

export async function nativeDownloadTogglePause(downloadId: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("download_toggle_pause", { downloadId });
}

export async function nativeDownloadCancel(downloadId: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("download_cancel", { downloadId });
}

export async function onDownloadsTick<TDownload>(
  cb: (payload: NativeDownloadsTickPayload<TDownload>) => void
): Promise<UnlistenFn | null> {
  if (!isTauri()) return null;
  return listen<NativeDownloadsTickPayload<TDownload>>("gmcl://downloads-tick", (e) =>
    cb(e.payload)
  );
}

export async function onDownloadCompleted(
  cb: (payload: NativeDownloadCompletedPayload) => void
): Promise<UnlistenFn | null> {
  if (!isTauri()) return null;
  return listen<NativeDownloadCompletedPayload>("gmcl://download-completed", (e) =>
    cb(e.payload)
  );
}

export interface DiskSpaceInfo {
  freeBytes: number;
  totalBytes: number;
}

export async function nativeGetDiskSpace(
  path: string
): Promise<DiskSpaceInfo | null> {
  if (!isTauri()) {
    // Données disque simulées pour le dev navigateur
    return {
      totalBytes: 1_000_000_000_000,
      freeBytes: 143_000_000_000,
    };
  }
  try {
    return await invoke<DiskSpaceInfo>("get_disk_space", { path });
  } catch {
    return null;
  }
}

export interface FpsMonitorStatus {
  presentmonFound: boolean;
  hasEtwPermission: boolean;
  isRunning: boolean;
  activeGameSession: boolean;
}

export interface FpsOverlayConfigPayload {
  enabled: boolean;
  scope: "gmcl" | "all";
  mode: "minimal" | "detailed";
  position: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  highContrast: boolean;
  showBackground: boolean;
  textColor: string;
  fontSize: "sm" | "md" | "lg";
  opacity: number;
  hotkeyEnabled: boolean;
}

export async function nativeFpsGetStatus(): Promise<FpsMonitorStatus | null> {
  if (!isTauri()) {
    return {
      presentmonFound: true,
      hasEtwPermission: true,
      isRunning: false,
      activeGameSession: false,
    };
  }
  try {
    return await invoke<FpsMonitorStatus>("fps_get_status");
  } catch {
    return null;
  }
}

export async function nativeFpsUpdateConfig(
  config: FpsOverlayConfigPayload
): Promise<void> {
  if (!isTauri()) return;
  await invoke("fps_update_config", { config });
}

export async function nativeFpsGrantEtwPermission(): Promise<string> {
  if (!isTauri()) return "Mode navigateur : aucune action effectuée.";
  return invoke<string>("fps_grant_etw_permission");
}

export async function nativeFpsPreviewOverlay(): Promise<void> {
  if (!isTauri()) {
    window.dispatchEvent(new CustomEvent("gmcl:dev-fps-preview"));
    return;
  }
  await invoke("fps_preview_overlay");
}

// ---------- SteamGridDB ----------

export type SgdbMode = "api_key" | "proxy" | "unconfigured";
export type SgdbAssetKind = "grids" | "heroes" | "logos" | "icons";

export interface SgdbStatus {
  mode: SgdbMode;
  hasApiKey: boolean;
  proxyUrl: string;
}

export interface SgdbGame {
  id: number;
  name: string;
  types: string[];
  verified: boolean;
  releaseDate?: number | null;
}

export interface SgdbAsset {
  id: number;
  score: number;
  style: string;
  width: number;
  height: number;
  url: string;
  thumb: string;
  mime: string;
  isAnimated: boolean;
}

export async function sgdbGetStatus(proxyUrl?: string): Promise<SgdbStatus> {
  if (!isTauri()) {
    return { mode: "unconfigured", hasApiKey: false, proxyUrl: proxyUrl ?? "" };
  }
  return invoke<SgdbStatus>("sgdb_get_status", {
    proxyUrl: proxyUrl?.trim() ? proxyUrl.trim() : null,
  });
}

export async function sgdbSaveApiKey(apiKey: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("sgdb_save_api_key", { apiKey });
}

export async function sgdbTestConnection(options?: {
  apiKey?: string;
  proxyUrl?: string;
}): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>("sgdb_test_connection", {
    apiKey: options?.apiKey?.trim() ? options.apiKey.trim() : null,
    proxyUrl: options?.proxyUrl?.trim() ? options.proxyUrl.trim() : null,
  });
}

export async function sgdbSearchGames(
  query: string,
  proxyUrl?: string
): Promise<SgdbGame[]> {
  if (!isTauri()) return [];
  return invoke<SgdbGame[]>("sgdb_search_games", {
    query,
    proxyUrl: proxyUrl?.trim() ? proxyUrl.trim() : null,
  });
}

export async function sgdbGetGameBySteamId(
  steamAppId: number,
  proxyUrl?: string
): Promise<SgdbGame | null> {
  if (!isTauri() || !steamAppId) return null;
  return invoke<SgdbGame | null>("sgdb_get_game_by_steam_id", {
    steamAppId,
    proxyUrl: proxyUrl?.trim() ? proxyUrl.trim() : null,
  });
}

export async function sgdbGetArtwork(
  sgdbGameId: number,
  kind: SgdbAssetKind,
  options?: { animated?: boolean; proxyUrl?: string }
): Promise<SgdbAsset[]> {
  if (!isTauri() || !sgdbGameId) return [];
  return invoke<SgdbAsset[]>("sgdb_get_artwork", {
    sgdbGameId,
    kind,
    animated: Boolean(options?.animated),
    proxyUrl: options?.proxyUrl?.trim() ? options.proxyUrl.trim() : null,
  });
}

// ── Logs applicatifs ─────────────────────────────────────────────────────────

export type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL";

export interface LogInfo {
  path: string;
  dir: string;
  sizeBytes: number;
  lineCount: number;
}

export async function logWrite(
  level: LogLevel,
  target: string,
  message: string,
  details?: string
): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke("log_write", {
      level,
      target,
      message,
      details: details ?? null,
    });
  } catch {
    // Ne jamais bloquer ou boucler si le logger échoue
  }
}

export async function logGetInfo(): Promise<LogInfo | null> {
  if (!isTauri()) return null;
  return invoke<LogInfo>("log_get_info");
}

export async function logReadRecent(
  maxLines = 250,
  levelFilter?: string
): Promise<string[]> {
  if (!isTauri()) return [];
  return invoke<string[]>("log_read_recent", {
    maxLines,
    levelFilter: levelFilter && levelFilter !== "ALL" ? levelFilter : null,
  });
}

export async function logClear(): Promise<void> {
  if (!isTauri()) return;
  await invoke("log_clear");
}

export async function logOpenFolder(): Promise<void> {
  if (!isTauri()) return;
  await invoke("log_open_folder");
}

// =============================================================================
// Détection automatique & sauvegarde/restauration ZIP des saves de jeu
// =============================================================================

export async function nativeDetectGameSaves(params: {
  title: string;
  steamAppId?: number;
  developer?: string;
  installPath?: string;
  customSavePath?: string;
}): Promise<DetectedSaveLocation[]> {
  if (!isTauri()) return [];
  return invoke<DetectedSaveLocation[]>("saves_detect_for_game", {
    title: params.title,
    steamAppId: params.steamAppId && params.steamAppId > 0 ? params.steamAppId : null,
    developer: params.developer ?? null,
    installPath: params.installPath ?? null,
    customSavePath: params.customSavePath ?? null,
  });
}

export async function nativeOpenSaveFolder(path: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("saves_open_folder", { path });
}

export async function nativeRefreshSavesManifest(): Promise<number> {
  if (!isTauri()) return 0;
  return invoke<number>("saves_refresh_manifest");
}

export async function nativeBackupSaveZip(
  sourcePath: string,
  destZipPath: string
): Promise<SaveBackupResult> {
  return invoke<SaveBackupResult>("saves_backup_zip", {
    sourcePath,
    destZipPath,
  });
}

export async function nativeRestoreSaveZip(
  zipPath: string,
  targetDir: string
): Promise<SaveRestoreResult> {
  return invoke<SaveRestoreResult>("saves_restore_zip", {
    zipPath,
    targetDir,
  });
}

// =============================================================================
// Cloud Saves via Rclone
// =============================================================================

export async function nativeCloudGetDeviceName(): Promise<string> {
  if (!isTauri()) return "PC-Demo";
  return invoke<string>("cloud_get_device_name");
}

export async function nativeCloudRcloneStatus(
  useSystemConfig = false
): Promise<RcloneStatus> {
  return invoke<RcloneStatus>("cloud_rclone_status", { useSystemConfig });
}

export async function nativeCloudInstallRclone(): Promise<RcloneStatus> {
  return invoke<RcloneStatus>("cloud_install_rclone");
}

export async function listenRcloneInstallProgress(
  handler: (progress: RcloneInstallProgress) => void
): Promise<UnlistenFn> {
  return listen<RcloneInstallProgress>("gmcl://rclone-install-progress", (ev) =>
    handler(ev.payload)
  );
}

export async function nativeCloudCancelOAuth(): Promise<void> {
  if (!isTauri()) return;
  await invoke("cloud_cancel_oauth");
}

export async function nativeCloudConnectOAuth(
  provider: string,
  remoteName?: string
): Promise<CloudConnectionTestResult> {
  return invoke<CloudConnectionTestResult>("cloud_connect_oauth", {
    provider,
    remoteName: remoteName ?? null,
  });
}

export async function nativeCloudConnectCredentials(
  req: CloudCredentialsConnectRequest
): Promise<CloudConnectionTestResult> {
  return invoke<CloudConnectionTestResult>("cloud_connect_credentials", { req });
}

export async function nativeCloudDisconnectRemote(
  remoteName: string,
  useSystemConfig: boolean
): Promise<void> {
  await invoke("cloud_disconnect_remote", { remoteName, useSystemConfig });
}

export async function nativeCloudTestConnection(
  config: CloudSavesSettings
): Promise<CloudConnectionTestResult> {
  return invoke<CloudConnectionTestResult>("cloud_test_connection", { config });
}

export async function nativeCloudGetGameStatus(params: {
  config: CloudSavesSettings;
  gameId: string;
  gameTitle: string;
  localSavePath?: string | null;
}): Promise<CloudSyncStatus> {
  return invoke<CloudSyncStatus>("cloud_get_game_status", {
    config: params.config,
    gameId: params.gameId,
    gameTitle: params.gameTitle,
    localSavePath: params.localSavePath ?? null,
  });
}

export async function nativeCloudUploadGameSave(params: {
  config: CloudSavesSettings;
  gameId: string;
  gameTitle: string;
  localSavePath: string;
  sourceLabel: string;
  force: boolean;
}): Promise<CloudUploadResult> {
  return invoke<CloudUploadResult>("cloud_upload_game_save", {
    config: params.config,
    gameId: params.gameId,
    gameTitle: params.gameTitle,
    localSavePath: params.localSavePath,
    sourceLabel: params.sourceLabel,
    force: params.force,
  });
}

export async function nativeCloudRestoreGameSave(params: {
  config: CloudSavesSettings;
  gameId: string;
  gameTitle: string;
  snapshotId: string;
  targetDir: string;
}): Promise<SaveRestoreResult> {
  return invoke<SaveRestoreResult>("cloud_restore_game_save", {
    config: params.config,
    gameId: params.gameId,
    gameTitle: params.gameTitle,
    snapshotId: params.snapshotId,
    targetDir: params.targetDir,
  });
}

export async function nativeCloudDeleteSnapshot(params: {
  config: CloudSavesSettings;
  gameId: string;
  gameTitle: string;
  snapshotId: string;
}): Promise<void> {
  await invoke("cloud_delete_snapshot", {
    config: params.config,
    gameId: params.gameId,
    gameTitle: params.gameTitle,
    snapshotId: params.snapshotId,
  });
}
