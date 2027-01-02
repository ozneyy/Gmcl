export type ThemeMode = "dark" | "light";
export type Locale = "en" | "fr";
export type FontFamilyMode = "geist" | "inter" | "system";
export type CardStyleMode = "linear" | "bezel" | "tonal";
export type BadgeStyleMode = "dot" | "hairline" | "squircle" | "glass" | "pill" | "icon";
export type DividerStyleMode =
  | "default"
  | "canvas"
  | "tonal"
  | "fade"
  | "groove"
  | "shadow"
  | "accent";

export type SettingsSectionId =
  | "appearance"
  | "catalog"
  | "overlay"
  | "engine"
  | "debrid"
  | "cloud"
  | "artworks"
  | "updates"
  | "logs";

export type NavRoute =
  | "home"
  | "library"
  | "catalog"
  | "downloads"
  | "sources"
  | "settings"
  | "game";

export type ReleaseProtocol = "debrid" | "torrent" | "ddl";

export type GameSource =
  | "steam"
  | "gog"
  | "epic"
  | "riot"
  | "ubisoft"
  | "ea"
  | "rockstar"
  | "source"
  | "local";

export interface GameRelease {
  id: string;
  sourceId: string;
  sourceName: string;
  title: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  uploadDate: string;
  protocol: ReleaseProtocol;
  uri: string;
  uris?: string[];
  hosters?: string[];
  version?: string;
  repackGroup?: string;
  edition?: string;
  languages?: string;
  matchScore?: number;
  matchConfidence?: "exact" | "high" | "fuzzy";
  seeders?: number;
  cachedDebrid?: boolean;
  archiveType?: "7z" | "rar" | "zip" | "iso" | "setup";
}

export interface ActivityPoint {
  day: string;
  minutes: number;
}

export interface GameScreenshot {
  id: number;
  thumbnailUrl: string;
  fullUrl: string;
}

export interface GameMovie {
  id: number;
  name: string;
  thumbnailUrl: string;
  mp4Url?: string;
  webmUrl?: string;
  hlsUrl?: string;
  youtubeId?: string;
  highlight?: boolean;
}

export interface Game {
  id: string;
  steamAppId: number;
  source?: GameSource;
  sourceName?: string;
  title: string;
  developer: string;
  releaseYear: number;
  rating?: number;
  genres: string[];
  description: string;
  coverUrl: string;
  heroUrl: string;
  logoUrl?: string;
  iconUrl?: string;
  sgdbGameId?: number;
  screenshots?: GameScreenshot[];
  movies?: GameMovie[];
  installed: boolean;
  favorite: boolean;
  isFree?: boolean;
  storeUrl?: string;
  installPath?: string;
  exePath?: string;
  savePath?: string;
  launchUri?: string;
  diskSizeBytes?: number;
  playtimeMinutes: number;
  lastPlayed?: string;
  weeklyActivity: ActivityPoint[];
  releases: GameRelease[];
}

export interface DetectedSaveLocation {
  path: string;
  source: "custom" | "pcgamingwiki" | "emulator" | "steam" | "heuristic";
  label: string;
  confidence: "exact" | "high" | "medium";
  exists: boolean;
  fileCount: number;
  totalBytes: number;
  lastModifiedMs?: number | null;
}

export interface SaveBackupResult {
  zipPath: string;
  fileCount: number;
  totalBytes: number;
}

export interface SaveRestoreResult {
  targetDir: string;
  fileCount: number;
  totalBytes: number;
  safetyBackupPath?: string | null;
}

export type DownloadStatus =
  | "downloading"
  | "extracting"
  | "paused"
  | "queued"
  | "completed"
  | "error";

export interface DownloadTask {
  id: string;
  gameId: string;
  gameTitle: string;
  coverUrl: string;
  releaseTitle: string;
  sourceName: string;
  uri?: string;
  engine: "aria2c (TorBox)" | "aria2c (Real-Debrid)" | "aria2c (DDL)" | "librqbit (P2P)";
  protocol: ReleaseProtocol;
  status: DownloadStatus;
  totalBytes: number;
  downloadedBytes: number;
  speedBytesPerSec: number;
  etaSeconds: number;
  extractProgress: number;
  connections: number;
  destinationPath: string;
  startedAt: string;
}

export interface SpeedPoint {
  time: string;
  mbps: number;
}

export type SourceCategory = "repack" | "ddl" | "gog" | "online" | "custom";

export interface DownloadSource {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  entriesCount: number;
  lastSyncedAt: string;
  status: "ok" | "syncing" | "error";
  errorMessage?: string;
  etag?: string;
  lastModified?: string;
  byteSize?: number;
  syncProgress?: number;
  category?: SourceCategory;
  protocols?: ReleaseProtocol[];
}

export interface HydraRawDownload {
  title: string;
  uris: string[];
  uploadDate?: string;
  fileSize?: string;
}

export interface HydraRawManifest {
  name: string;
  downloads: HydraRawDownload[];
}

export interface IndexedReleaseRecord {
  id: string;
  sourceId: string;
  sourceName: string;
  title: string;
  normalizedTitle: string;
  tokens: string[];
  fileSizeBytes: number;
  fileSizeLabel: string;
  uploadDate: string;
  protocol: ReleaseProtocol;
  uri: string;
  uris: string[];
  hosters: string[];
  version?: string;
  repackGroup?: string;
  edition?: string;
  languages?: string;
  archiveType?: GameRelease["archiveType"];
}

export interface DebridAccount {
  id: "torbox" | "realdebrid" | "alldebrid";
  name: string;
  enabled: boolean;
  apiKey: string;
  planLabel: string;
  status: "connected" | "disconnected";
}

export type FpsOverlayPosition =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";
export type FpsOverlayMode = "minimal" | "detailed";
export type FpsOverlayScope = "gmcl" | "all";
export type FpsOverlayFontSize = "sm" | "md" | "lg";

export interface FpsOverlaySettings {
  enabled: boolean;
  scope: FpsOverlayScope;
  mode: FpsOverlayMode;
  position: FpsOverlayPosition;
  highContrast: boolean;
  showBackground: boolean;
  textColor: string;
  fontSize: FpsOverlayFontSize;
  opacity: number;
  hotkeyEnabled: boolean;
}

export interface EngineSettings {
  defaultDownloadDir: string;
  aria2Connections: number;
  speedLimitMbps: number;
  autoExtract: boolean;
  deleteArchiveAfterExtract: boolean;
  minimizeToTray: boolean;
  startWithWindows: boolean;
  fpsOverlay: FpsOverlaySettings;
  sgdbProxyUrl?: string;
  sgdbPreferAnimated?: boolean;
  cloudSaves?: CloudSavesSettings;
}

export type CloudProviderId =
  | "drive"
  | "onedrive"
  | "dropbox"
  | "pcloud"
  | "box"
  | "mega"
  | "webdav"
  | "s3";

export type CloudSyncMode = "selected" | "all";

export interface CloudSavesSettings {
  enabled: boolean;
  remoteName: string;
  providerType?: string;
  rootFolder: string;
  useSystemRcloneConfig: boolean;
  autoBackupOnExit: boolean;
  maxSnapshotsPerGame: number;
  deviceName: string;
  syncMode: CloudSyncMode;
  selectedGameIds: string[];
}

export interface CloudRemoteSummary {
  name: string;
  providerType: string;
}

export interface RcloneStatus {
  installed: boolean;
  path?: string | null;
  version?: string | null;
  configPath: string;
  remotes: CloudRemoteSummary[];
}

export interface RcloneInstallProgress {
  downloaded: number;
  total?: number | null;
  percent: number;
  stage: string;
}

export interface CloudQuotaInfo {
  total?: number | null;
  used?: number | null;
  free?: number | null;
  trashed?: number | null;
}

export interface CloudConnectionTestResult {
  ok: boolean;
  remoteName: string;
  providerType: string;
  quota?: CloudQuotaInfo | null;
  message: string;
}

export interface CloudCredentialsConnectRequest {
  remoteName: string;
  provider: "mega" | "webdav" | "s3";
  webdavUrl?: string;
  webdavVendor?: string;
  webdavUser?: string;
  webdavPass?: string;
  megaUser?: string;
  megaPass?: string;
  s3Provider?: string;
  s3Endpoint?: string;
  s3AccessKeyId?: string;
  s3SecretAccessKey?: string;
  s3Region?: string;
}

export interface CloudSnapshotMeta {
  id: string;
  filename: string;
  gameId: string;
  gameTitle: string;
  createdAt: string;
  createdAtMs: number;
  deviceName: string;
  sha256: string;
  zipBytes: number;
  rawBytes: number;
  fileCount: number;
  sourceLabel: string;
}

export type CloudSyncState =
  | "synced"
  | "local_newer"
  | "cloud_newer"
  | "conflict"
  | "never_synced"
  | "unconfigured";

export interface CloudSyncStatus {
  state: CloudSyncState;
  localHash?: string | null;
  localModifiedMs?: number | null;
  latestSnapshot?: CloudSnapshotMeta | null;
  snapshots: CloudSnapshotMeta[];
}

export interface CloudUploadResult {
  skipped: boolean;
  snapshot?: CloudSnapshotMeta | null;
  totalSnapshots: number;
  prunedCount: number;
}
