use crate::saves::{
    compute_dir_content_hash, create_zip_from_path, inspect_path_stats, restore_zip_to_dir,
    SaveRestoreResult,
};
use chrono::Utc;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;
use zip::ZipArchive;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const RCLONE_WIN_ZIP_URL: &str = "https://downloads.rclone.org/rclone-current-windows-amd64.zip";
const DEFAULT_REMOTE_NAME: &str = "gmcl_cloud";
const DEFAULT_ROOT_FOLDER: &str = "GmclSaves";

pub struct CloudRcloneState {
    installing: AtomicBool,
    oauth_pid: Arc<Mutex<Option<u32>>>,
    oauth_cancelled: Arc<AtomicBool>,
}

impl Default for CloudRcloneState {
    fn default() -> Self {
        Self {
            installing: AtomicBool::new(false),
            oauth_pid: Arc::new(Mutex::new(None)),
            oauth_cancelled: Arc::new(AtomicBool::new(false)),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSaveConfig {
    pub enabled: bool,
    pub remote_name: String,
    pub provider_type: Option<String>,
    pub root_folder: String,
    pub use_system_rclone_config: bool,
    pub auto_backup_on_exit: bool,
    pub max_snapshots_per_game: usize,
    pub device_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RcloneStatus {
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub config_path: String,
    pub remotes: Vec<CloudRemoteSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudRemoteSummary {
    pub name: String,
    pub provider_type: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RcloneInstallProgress {
    pub downloaded: u64,
    pub total: Option<u64>,
    pub percent: u8,
    pub stage: String, // "downloading" | "extracting" | "verifying" | "done"
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CloudQuotaInfo {
    pub total: Option<u64>,
    pub used: Option<u64>,
    pub free: Option<u64>,
    pub trashed: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudConnectionTestResult {
    pub ok: bool,
    pub remote_name: String,
    pub provider_type: String,
    pub quota: Option<CloudQuotaInfo>,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialsConnectRequest {
    pub remote_name: String,
    pub provider: String, // "mega" | "webdav" | "s3"
    // WebDAV
    pub webdav_url: Option<String>,
    pub webdav_vendor: Option<String>,
    pub webdav_user: Option<String>,
    pub webdav_pass: Option<String>,
    // MEGA
    pub mega_user: Option<String>,
    pub mega_pass: Option<String>,
    // S3 / R2
    pub s3_provider: Option<String>,
    pub s3_endpoint: Option<String>,
    pub s3_access_key_id: Option<String>,
    pub s3_secret_access_key: Option<String>,
    pub s3_region: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSnapshotMeta {
    pub id: String,
    pub filename: String,
    pub game_id: String,
    pub game_title: String,
    pub created_at: String,
    pub created_at_ms: i64,
    pub device_name: String,
    pub sha256: String,
    pub zip_bytes: u64,
    pub raw_bytes: u64,
    pub file_count: u64,
    pub source_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct GameCloudMetaFile {
    game_id: String,
    game_title: String,
    snapshots: Vec<CloudSnapshotMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudIndexEntry {
    pub game_id: String,
    pub game_title: String,
    pub game_key: String,
    pub latest_snapshot: CloudSnapshotMeta,
    pub snapshot_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct CloudGlobalIndex {
    updated_at: String,
    games: HashMap<String, CloudIndexEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSyncStatus {
    pub state: String, // "synced" | "local_newer" | "cloud_newer" | "conflict" | "never_synced" | "unconfigured"
    pub local_hash: Option<String>,
    pub local_modified_ms: Option<i64>,
    pub latest_snapshot: Option<CloudSnapshotMeta>,
    pub snapshots: Vec<CloudSnapshotMeta>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudUploadResult {
    pub skipped: bool,
    pub snapshot: Option<CloudSnapshotMeta>,
    pub total_snapshots: usize,
    pub pruned_count: usize,
}

// =============================================================================
// Chemins & exécution rclone
// =============================================================================

fn gmcl_app_dir() -> PathBuf {
    let base = std::env::var("APPDATA")
        .or_else(|_| std::env::var("LOCALAPPDATA"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    base.join("Gmcl")
}

fn managed_rclone_dir() -> PathBuf {
    gmcl_app_dir().join("bin")
}

fn managed_rclone_path() -> PathBuf {
    if cfg!(windows) {
        managed_rclone_dir().join("rclone.exe")
    } else {
        managed_rclone_dir().join("rclone")
    }
}

fn gmcl_rclone_config_path() -> PathBuf {
    gmcl_app_dir().join("rclone.conf")
}

fn cloud_temp_dir() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    base.join("Gmcl").join("cloud-tmp")
}

pub fn resolve_rclone_binary() -> Option<PathBuf> {
    let managed = managed_rclone_path();
    if managed.is_file() {
        return Some(managed);
    }

    let bin_name = if cfg!(windows) {
        "rclone.exe"
    } else {
        "rclone"
    };

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let direct = dir.join(bin_name);
            if direct.is_file() {
                return Some(direct);
            }
            let bundled = dir.join("binaries").join(bin_name);
            if bundled.is_file() {
                return Some(bundled);
            }
        }
    }

    if let Ok(path_var) = std::env::var("PATH") {
        let sep = if cfg!(windows) { ';' } else { ':' };
        for entry in path_var.split(sep) {
            let candidate = Path::new(entry.trim()).join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    None
}

fn new_rclone_cmd(bin: &Path, use_system_config: bool) -> Command {
    let mut cmd = Command::new(bin);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    if !use_system_config {
        let conf = gmcl_rclone_config_path();
        if let Some(parent) = conf.parent() {
            let _ = fs::create_dir_all(parent);
        }
        cmd.arg("--config").arg(conf);
    }
    cmd.stdin(Stdio::null());
    cmd
}

fn run_rclone_capture(
    bin: &Path,
    use_system_config: bool,
    args: &[&str],
) -> Result<String, String> {
    let mut cmd = new_rclone_cmd(bin, use_system_config);
    cmd.args(args);
    let out = cmd
        .output()
        .map_err(|e| format!("Impossible de lancer rclone: {e}"))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if msg.is_empty() {
            format!("rclone a échoué (code {:?})", out.status.code())
        } else {
            msg
        });
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

fn parse_rclone_version(stdout: &str) -> Option<String> {
    stdout
        .lines()
        .next()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
}

fn parse_listremotes(stdout: &str) -> Vec<String> {
    stdout
        .lines()
        .map(|l| l.trim().trim_end_matches(':').to_string())
        .filter(|l| !l.is_empty())
        .collect()
}

fn parse_rclone_about_json(stdout: &str) -> Option<CloudQuotaInfo> {
    #[derive(Deserialize)]
    struct RawAbout {
        total: Option<u64>,
        used: Option<u64>,
        free: Option<u64>,
        trashed: Option<u64>,
    }
    let parsed: RawAbout = serde_json::from_str(stdout.trim()).ok()?;
    Some(CloudQuotaInfo {
        total: parsed.total,
        used: parsed.used,
        free: parsed.free,
        trashed: parsed.trashed,
    })
}

fn read_remote_types(bin: &Path, use_system_config: bool) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(out) = run_rclone_capture(bin, use_system_config, &["config", "dump"]) else {
        return map;
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&out) else {
        return map;
    };
    if let Some(obj) = val.as_object() {
        for (name, cfg) in obj {
            if let Some(t) = cfg.get("type").and_then(|v| v.as_str()) {
                map.insert(name.clone(), t.to_string());
            }
        }
    }
    map
}

fn list_remote_summaries(bin: &Path, use_system_config: bool) -> Vec<CloudRemoteSummary> {
    let Ok(raw) = run_rclone_capture(bin, use_system_config, &["listremotes"]) else {
        return Vec::new();
    };
    let types = read_remote_types(bin, use_system_config);
    parse_listremotes(&raw)
        .into_iter()
        .map(|name| {
            let provider_type = types
                .get(&name)
                .cloned()
                .unwrap_or_else(|| "unknown".to_string());
            CloudRemoteSummary {
                name,
                provider_type,
            }
        })
        .collect()
}

fn sanitize_slug(input: &str, max_len: usize) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
        if out.len() >= max_len {
            break;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "game".to_string()
    } else {
        trimmed
    }
}

fn game_storage_key(game_id: &str, game_title: &str) -> String {
    let slug = sanitize_slug(game_title, 36);
    let id_clean: String = game_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect();
    if id_clean.is_empty() {
        slug
    } else {
        format!("{slug}_{id_clean}")
    }
}

fn remote_root_path(config: &CloudSaveConfig) -> String {
    let remote = if config.remote_name.trim().is_empty() {
        DEFAULT_REMOTE_NAME
    } else {
        config.remote_name.trim().trim_end_matches(':')
    };
    let root = config.root_folder.trim().trim_matches('/').trim_matches('\\');
    let root = if root.is_empty() {
        DEFAULT_ROOT_FOLDER
    } else {
        root
    };
    format!("{remote}:{root}")
}

fn normalize_device_name(raw: &str) -> String {
    let cleaned = sanitize_slug(raw.trim(), 24);
    if cleaned.is_empty() {
        "pc".to_string()
    } else {
        cleaned
    }
}

fn get_system_device_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "PC".to_string())
}

fn write_temp_json<T: Serialize>(name: &str, value: &T) -> Result<PathBuf, String> {
    let dir = cloud_temp_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Impossible de créer cloud-tmp: {e}"))?;
    let path = dir.join(format!("{}-{}.json", name, Uuid::new_v4()));
    let content =
        serde_json::to_string_pretty(value).map_err(|e| format!("Erreur sérialisation JSON: {e}"))?;
    fs::write(&path, content).map_err(|e| format!("Erreur écriture JSON temp: {e}"))?;
    Ok(path)
}

fn apply_snapshot_rotation(
    snapshots: &mut Vec<CloudSnapshotMeta>,
    max_keep: usize,
) -> Vec<CloudSnapshotMeta> {
    let keep = max_keep.max(1);
    snapshots.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms));
    if snapshots.len() <= keep {
        return Vec::new();
    }
    snapshots.split_off(keep)
}

fn fetch_remote_json<T: for<'de> Deserialize<'de>>(
    bin: &Path,
    use_system_config: bool,
    remote_file: &str,
) -> Option<T> {
    let out = run_rclone_capture(bin, use_system_config, &["cat", remote_file]).ok()?;
    serde_json::from_str::<T>(out.trim()).ok()
}

fn upload_remote_file(
    bin: &Path,
    use_system_config: bool,
    local_file: &Path,
    remote_file: &str,
) -> Result<(), String> {
    let local_str = local_file.to_string_lossy().to_string();
    run_rclone_capture(bin, use_system_config, &["copyto", &local_str, remote_file])?;
    Ok(())
}

fn delete_remote_file_best_effort(bin: &Path, use_system_config: bool, remote_file: &str) {
    let _ = run_rclone_capture(bin, use_system_config, &["deletefile", remote_file]);
}

// =============================================================================
// Commandes Tauri
// =============================================================================

#[tauri::command]
pub fn cloud_get_device_name() -> String {
    get_system_device_name()
}

#[tauri::command]
pub async fn cloud_rclone_status(use_system_config: bool) -> Result<RcloneStatus, String> {
    tokio::task::spawn_blocking(move || {
        let config_path = gmcl_rclone_config_path().to_string_lossy().to_string();
        let Some(bin) = resolve_rclone_binary() else {
            return Ok(RcloneStatus {
                installed: false,
                path: None,
                version: None,
                config_path,
                remotes: Vec::new(),
            });
        };

        let version = run_rclone_capture(&bin, use_system_config, &["version"])
            .ok()
            .and_then(|s| parse_rclone_version(&s));
        let remotes = list_remote_summaries(&bin, use_system_config);

        Ok(RcloneStatus {
            installed: true,
            path: Some(bin.to_string_lossy().to_string()),
            version,
            config_path,
            remotes,
        })
    })
    .await
    .map_err(|e| format!("Erreur statut rclone: {e}"))?
}

#[tauri::command]
pub async fn cloud_install_rclone(
    app: AppHandle,
    state: State<'_, CloudRcloneState>,
) -> Result<RcloneStatus, String> {
    if state
        .installing
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Installation de rclone déjà en cours.".to_string());
    }

    struct InstallGuard<'a>(&'a AtomicBool);
    impl Drop for InstallGuard<'_> {
        fn drop(&mut self) {
            self.0.store(false, Ordering::SeqCst);
        }
    }
    let _guard = InstallGuard(&state.installing);

    let tmp_dir = cloud_temp_dir();
    fs::create_dir_all(&tmp_dir).map_err(|e| format!("Impossible de créer cloud-tmp: {e}"))?;
    let zip_path = tmp_dir.join(format!("rclone-{}.zip", Uuid::new_v4()));

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|e| format!("Erreur client HTTP: {e}"))?;

    let resp = client
        .get(RCLONE_WIN_ZIP_URL)
        .send()
        .await
        .map_err(|e| format!("Impossible de télécharger rclone: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Échec du téléchargement rclone (HTTP {})",
            resp.status()
        ));
    }

    let total = resp.content_length();
    let mut downloaded: u64 = 0;
    let mut last_percent: u8 = 255;

    let mut file = File::create(&zip_path).map_err(|e| format!("Erreur création zip temp: {e}"))?;
    let mut stream = resp.bytes_stream();

    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| format!("Erreur lecture flux rclone: {e}"))?;
        file.write_all(&bytes)
            .map_err(|e| format!("Erreur écriture zip temp: {e}"))?;
        downloaded = downloaded.saturating_add(bytes.len() as u64);
        let percent = total
            .filter(|t| *t > 0)
            .map(|t| ((downloaded as f64 / t as f64) * 100.0).min(99.0) as u8)
            .unwrap_or(0);
        if percent != last_percent {
            last_percent = percent;
            let _ = app.emit(
                "gmcl://rclone-install-progress",
                RcloneInstallProgress {
                    downloaded,
                    total,
                    percent,
                    stage: "downloading".to_string(),
                },
            );
        }
    }
    drop(file);

    let _ = app.emit(
        "gmcl://rclone-install-progress",
        RcloneInstallProgress {
            downloaded,
            total,
            percent: 96,
            stage: "extracting".to_string(),
        },
    );

    let zip_path_clone = zip_path.clone();
    let target_exe = managed_rclone_path();
    let extract_res = tokio::task::spawn_blocking(move || -> Result<(), String> {
        let f = File::open(&zip_path_clone).map_err(|e| format!("Erreur ouverture zip: {e}"))?;
        let mut archive = ZipArchive::new(f).map_err(|e| format!("Archive zip invalide: {e}"))?;
        let mut extracted = false;

        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
            let Some(enclosed) = entry.enclosed_name() else {
                continue;
            };
            let is_rclone_exe = enclosed
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.eq_ignore_ascii_case("rclone.exe") || n.eq_ignore_ascii_case("rclone"))
                .unwrap_or(false);
            if !entry.is_file() || !is_rclone_exe {
                continue;
            }
            if let Some(parent) = target_exe.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Impossible de créer le dossier bin: {e}"))?;
            }
            let tmp_target = target_exe.with_extension("tmp");
            let mut out = File::create(&tmp_target)
                .map_err(|e| format!("Impossible d'écrire rclone.exe: {e}"))?;
            io::copy(&mut entry, &mut out).map_err(|e| format!("Erreur extraction rclone: {e}"))?;
            drop(out);
            let _ = fs::remove_file(&target_exe);
            fs::rename(&tmp_target, &target_exe)
                .map_err(|e| format!("Impossible d'installer rclone.exe: {e}"))?;
            extracted = true;
            break;
        }

        let _ = fs::remove_file(&zip_path_clone);
        if !extracted {
            return Err("Binaire rclone.exe introuvable dans l'archive.".to_string());
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Erreur extraction rclone: {e}"))?;

    extract_res?;

    let _ = app.emit(
        "gmcl://rclone-install-progress",
        RcloneInstallProgress {
            downloaded,
            total,
            percent: 100,
            stage: "done".to_string(),
        },
    );

    log_info!("cloud", "rclone installé dans {}", managed_rclone_path().display());
    cloud_rclone_status(false).await
}

#[tauri::command]
pub fn cloud_cancel_oauth(state: State<'_, CloudRcloneState>) -> Result<(), String> {
    state.oauth_cancelled.store(true, Ordering::SeqCst);
    if let Ok(mut guard) = state.oauth_pid.lock() {
        if let Some(pid) = guard.take() {
            #[cfg(windows)]
            {
                let _ = Command::new("taskkill")
                    .args(["/PID", &pid.to_string(), "/F", "/T"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .status();
            }
            #[cfg(not(windows))]
            {
                let _ = Command::new("kill").args(["-9", &pid.to_string()]).status();
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn cloud_connect_oauth(
    state: State<'_, CloudRcloneState>,
    provider: String,
    remote_name: Option<String>,
) -> Result<CloudConnectionTestResult, String> {
    let supported = ["drive", "onedrive", "dropbox", "pcloud", "box"];
    let provider_low = provider.trim().to_ascii_lowercase();
    if !supported.contains(&provider_low.as_str()) {
        return Err(format!("Fournisseur OAuth non supporté : {provider}"));
    }

    let remote = remote_name
        .map(|s| s.trim().trim_end_matches(':').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_REMOTE_NAME.to_string());

    let bin = resolve_rclone_binary()
        .ok_or_else(|| "rclone n'est pas installé. Cliquez d'abord sur Installer.".to_string())?;

    state.oauth_cancelled.store(false, Ordering::SeqCst);
    let pid_slot = state.oauth_pid.clone();
    let cancelled_flag = state.oauth_cancelled.clone();

    let remote_clone = remote.clone();
    let provider_clone = provider_low.clone();
    tokio::task::spawn_blocking(move || -> Result<CloudConnectionTestResult, String> {
        let mut cmd = new_rclone_cmd(&bin, false);
        cmd.args(["config", "create", &remote_clone, &provider_clone]);
        if provider_clone == "drive" {
            cmd.args(["scope", "drive.file"]);
        } else if provider_clone == "onedrive" {
            cmd.args(["config_type", "onedrive"]);
        }
        cmd.args(["config_is_local", "true"]);
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Impossible de lancer l'authentification rclone: {e}"))?;

        let pid = child.id();
        if let Ok(mut guard) = pid_slot.lock() {
            *guard = Some(pid);
        }

        let start = std::time::Instant::now();
        let timeout = Duration::from_secs(180);

        loop {
            if cancelled_flag.load(Ordering::SeqCst) {
                let _ = child.kill();
                let _ = child.wait();
                if let Ok(mut guard) = pid_slot.lock() {
                    *guard = None;
                }
                return Err("Connexion annulée.".to_string());
            }

            if let Some(status) = child
                .try_wait()
                .map_err(|e| format!("Erreur suivi rclone: {e}"))?
            {
                if let Ok(mut guard) = pid_slot.lock() {
                    *guard = None;
                }
                let out = child.wait_with_output().ok();
                if !status.success() {
                    let stderr = out
                        .as_ref()
                        .map(|o| String::from_utf8_lossy(&o.stderr).trim().to_string())
                        .unwrap_or_default();
                    return Err(if stderr.is_empty() {
                        "Authentification interrompue ou refusée.".to_string()
                    } else {
                        stderr
                    });
                }
                break;
            }

            if start.elapsed() > timeout {
                let _ = child.kill();
                let _ = child.wait();
                if let Ok(mut guard) = pid_slot.lock() {
                    *guard = None;
                }
                return Err("Délai d'autorisation dépassé (180s).".to_string());
            }

            std::thread::sleep(Duration::from_millis(250));
        }

        let about_target = format!("{remote_clone}:");
        let quota = run_rclone_capture(&bin, false, &["about", &about_target, "--json"])
            .ok()
            .and_then(|s| parse_rclone_about_json(&s));

        log_info!(
            "cloud",
            "Remote rclone '{remote_clone}' ({provider_clone}) connecté via OAuth."
        );
        Ok(CloudConnectionTestResult {
            ok: true,
            remote_name: remote_clone,
            provider_type: provider_clone,
            quota,
            message: "Compte connecté avec succès.".to_string(),
        })
    })
    .await
    .map_err(|e| format!("Erreur connexion OAuth: {e}"))?
}

#[tauri::command]
pub async fn cloud_connect_credentials(
    req: CredentialsConnectRequest,
) -> Result<CloudConnectionTestResult, String> {
    let bin = resolve_rclone_binary()
        .ok_or_else(|| "rclone n'est pas installé. Cliquez d'abord sur Installer.".to_string())?;

    let remote = if req.remote_name.trim().is_empty() {
        DEFAULT_REMOTE_NAME.to_string()
    } else {
        req.remote_name.trim().trim_end_matches(':').to_string()
    };
    let provider = req.provider.trim().to_ascii_lowercase();

    tokio::task::spawn_blocking(move || -> Result<CloudConnectionTestResult, String> {
        let mut args: Vec<String> = vec![
            "config".to_string(),
            "create".to_string(),
            remote.clone(),
            provider.clone(),
        ];

        match provider.as_str() {
            "webdav" => {
                let url = req
                    .webdav_url
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "URL WebDAV requise.".to_string())?;
                args.push("url".to_string());
                args.push(url.to_string());
                if let Some(vendor) = req.webdav_vendor.as_deref().filter(|s| !s.trim().is_empty())
                {
                    args.push("vendor".to_string());
                    args.push(vendor.trim().to_string());
                }
                if let Some(user) = req.webdav_user.as_deref().filter(|s| !s.trim().is_empty()) {
                    args.push("user".to_string());
                    args.push(user.trim().to_string());
                }
                if let Some(pass) = req.webdav_pass.as_deref().filter(|s| !s.is_empty()) {
                    args.push("pass".to_string());
                    args.push(pass.to_string());
                }
            }
            "mega" => {
                let user = req
                    .mega_user
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Email MEGA requis.".to_string())?;
                let pass = req
                    .mega_pass
                    .as_deref()
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Mot de passe MEGA requis.".to_string())?;
                args.push("user".to_string());
                args.push(user.to_string());
                args.push("pass".to_string());
                args.push(pass.to_string());
            }
            "s3" => {
                let access = req
                    .s3_access_key_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Access Key ID requis.".to_string())?;
                let secret = req
                    .s3_secret_access_key
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Secret Access Key requis.".to_string())?;
                let s3_provider = req
                    .s3_provider
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Cloudflare");
                args.push("provider".to_string());
                args.push(s3_provider.to_string());
                args.push("access_key_id".to_string());
                args.push(access.to_string());
                args.push("secret_access_key".to_string());
                args.push(secret.to_string());
                if let Some(ep) = req.s3_endpoint.as_deref().filter(|s| !s.trim().is_empty()) {
                    args.push("endpoint".to_string());
                    args.push(ep.trim().to_string());
                }
                if let Some(region) = req.s3_region.as_deref().filter(|s| !s.trim().is_empty()) {
                    args.push("region".to_string());
                    args.push(region.trim().to_string());
                }
            }
            _ => return Err(format!("Fournisseur non supporté : {provider}")),
        }

        let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
        run_rclone_capture(&bin, false, &arg_refs)?;

        let remote_root = format!("{remote}:");
        run_rclone_capture(&bin, false, &["lsd", &remote_root])?;
        let quota = run_rclone_capture(&bin, false, &["about", &remote_root, "--json"])
            .ok()
            .and_then(|s| parse_rclone_about_json(&s));

        log_info!(
            "cloud",
            "Remote rclone '{remote}' ({provider}) configuré par identifiants."
        );
        Ok(CloudConnectionTestResult {
            ok: true,
            remote_name: remote,
            provider_type: provider,
            quota,
            message: "Connexion réussie.".to_string(),
        })
    })
    .await
    .map_err(|e| format!("Erreur configuration remote: {e}"))?
}

#[tauri::command]
pub async fn cloud_disconnect_remote(
    remote_name: String,
    use_system_config: bool,
) -> Result<(), String> {
    if use_system_config {
        return Err(
            "La suppression est désactivée pour la configuration rclone système.".to_string(),
        );
    }
    let bin = resolve_rclone_binary().ok_or_else(|| "rclone introuvable.".to_string())?;
    let name = remote_name.trim().trim_end_matches(':').to_string();
    tokio::task::spawn_blocking(move || {
        run_rclone_capture(&bin, false, &["config", "delete", &name])?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Erreur suppression remote: {e}"))?
}

#[tauri::command]
pub async fn cloud_test_connection(
    config: CloudSaveConfig,
) -> Result<CloudConnectionTestResult, String> {
    let bin = resolve_rclone_binary()
        .ok_or_else(|| "rclone n'est pas installé.".to_string())?;
    let remote = config.remote_name.trim().trim_end_matches(':').to_string();
    if remote.is_empty() {
        return Err("Aucun remote cloud configuré.".to_string());
    }
    let use_sys = config.use_system_rclone_config;

    tokio::task::spawn_blocking(move || {
        let types = read_remote_types(&bin, use_sys);
        let provider_type = types
            .get(&remote)
            .cloned()
            .unwrap_or_else(|| "unknown".to_string());
        let target = format!("{remote}:");
        run_rclone_capture(&bin, use_sys, &["lsd", &target])?;
        let quota = run_rclone_capture(&bin, use_sys, &["about", &target, "--json"])
            .ok()
            .and_then(|s| parse_rclone_about_json(&s));
        Ok(CloudConnectionTestResult {
            ok: true,
            remote_name: remote,
            provider_type,
            quota,
            message: "Connexion active.".to_string(),
        })
    })
    .await
    .map_err(|e| format!("Erreur test connexion: {e}"))?
}

#[tauri::command]
pub async fn cloud_get_game_status(
    config: CloudSaveConfig,
    game_id: String,
    game_title: String,
    local_save_path: Option<String>,
) -> Result<CloudSyncStatus, String> {
    if !config.enabled || config.remote_name.trim().is_empty() {
        return Ok(CloudSyncStatus {
            state: "unconfigured".to_string(),
            local_hash: None,
            local_modified_ms: None,
            latest_snapshot: None,
            snapshots: Vec::new(),
        });
    }
    let Some(bin) = resolve_rclone_binary() else {
        return Ok(CloudSyncStatus {
            state: "unconfigured".to_string(),
            local_hash: None,
            local_modified_ms: None,
            latest_snapshot: None,
            snapshots: Vec::new(),
        });
    };

    tokio::task::spawn_blocking(move || {
        let use_sys = config.use_system_rclone_config;
        let root = remote_root_path(&config);
        let key = game_storage_key(&game_id, &game_title);
        let meta_remote = format!("{root}/{key}/meta.json");

        let mut snapshots = fetch_remote_json::<GameCloudMetaFile>(&bin, use_sys, &meta_remote)
            .map(|m| m.snapshots)
            .unwrap_or_default();
        snapshots.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms));
        let latest = snapshots.first().cloned();

        let (local_hash, local_modified_ms) = if let Some(ref lp) = local_save_path {
            let p = Path::new(lp);
            let (exists, count, _, modified) = inspect_path_stats(p);
            if exists && count > 0 {
                (compute_dir_content_hash(p).ok(), modified)
            } else {
                (None, modified)
            }
        } else {
            (None, None)
        };

        let state = match (&latest, &local_hash) {
            (None, _) => "never_synced".to_string(),
            (Some(snap), Some(lh)) if &snap.sha256 == lh => "synced".to_string(),
            (Some(snap), Some(_)) => {
                match local_modified_ms {
                    Some(lm) if lm > snap.created_at_ms + 2_000 => "local_newer".to_string(),
                    Some(lm) if snap.created_at_ms > lm + 2_000 => "cloud_newer".to_string(),
                    _ => "conflict".to_string(),
                }
            }
            (Some(_), None) => "cloud_newer".to_string(),
        };

        Ok(CloudSyncStatus {
            state,
            local_hash,
            local_modified_ms,
            latest_snapshot: latest,
            snapshots,
        })
    })
    .await
    .map_err(|e| format!("Erreur statut cloud jeu: {e}"))?
}

#[tauri::command]
pub async fn cloud_upload_game_save(
    config: CloudSaveConfig,
    game_id: String,
    game_title: String,
    local_save_path: String,
    source_label: String,
    force: bool,
) -> Result<CloudUploadResult, String> {
    if !config.enabled {
        return Err("Cloud Saves est désactivé.".to_string());
    }
    let bin = resolve_rclone_binary()
        .ok_or_else(|| "rclone n'est pas installé.".to_string())?;

    tokio::task::spawn_blocking(move || {
        let use_sys = config.use_system_rclone_config;
        let source = Path::new(&local_save_path);
        let (exists, count, _, _) = inspect_path_stats(source);
        if !exists || count == 0 {
            return Err("Aucun fichier de sauvegarde trouvé dans ce dossier.".to_string());
        }

        let sha256 = compute_dir_content_hash(source)?;
        let root = remote_root_path(&config);
        let key = game_storage_key(&game_id, &game_title);
        let meta_remote = format!("{root}/{key}/meta.json");

        let mut meta = fetch_remote_json::<GameCloudMetaFile>(&bin, use_sys, &meta_remote)
            .unwrap_or_else(|| GameCloudMetaFile {
                game_id: game_id.clone(),
                game_title: game_title.clone(),
                snapshots: Vec::new(),
            });
        meta.snapshots.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms));

        if !force {
            if let Some(latest) = meta.snapshots.first() {
                if latest.sha256 == sha256 {
                    return Ok(CloudUploadResult {
                        skipped: true,
                        snapshot: Some(latest.clone()),
                        total_snapshots: meta.snapshots.len(),
                        pruned_count: 0,
                    });
                }
            }
        }

        let device_raw = if config.device_name.trim().is_empty() {
            get_system_device_name()
        } else {
            config.device_name.trim().to_string()
        };
        let device_slug = normalize_device_name(&device_raw);
        let now = Utc::now();
        let stamp = now.format("%Y%m%d-%H%M%S").to_string();
        let id = format!("{stamp}-{device_slug}");
        let filename = format!("{id}.zip");

        let tmp_dir = cloud_temp_dir();
        fs::create_dir_all(&tmp_dir).map_err(|e| format!("Erreur cloud-tmp: {e}"))?;
        let tmp_zip = tmp_dir.join(format!("upload-{}.zip", Uuid::new_v4()));

        let (file_count, raw_bytes) = create_zip_from_path(source, &tmp_zip)?;
        let zip_bytes = fs::metadata(&tmp_zip).map(|m| m.len()).unwrap_or(0);

        let remote_zip = format!("{root}/{key}/{filename}");
        let upload_res = upload_remote_file(&bin, use_sys, &tmp_zip, &remote_zip);
        let _ = fs::remove_file(&tmp_zip);
        upload_res?;

        let snapshot = CloudSnapshotMeta {
            id,
            filename,
            game_id: game_id.clone(),
            game_title: game_title.clone(),
            created_at: now.to_rfc3339(),
            created_at_ms: now.timestamp_millis(),
            device_name: device_raw,
            sha256,
            zip_bytes,
            raw_bytes,
            file_count,
            source_label,
        };

        meta.game_title = game_title.clone();
        meta.snapshots.insert(0, snapshot.clone());
        let to_prune = apply_snapshot_rotation(&mut meta.snapshots, config.max_snapshots_per_game);
        let pruned_count = to_prune.len();

        for old in to_prune {
            let old_remote = format!("{root}/{key}/{}", old.filename);
            delete_remote_file_best_effort(&bin, use_sys, &old_remote);
        }

        let tmp_meta = write_temp_json("meta", &meta)?;
        let meta_res = upload_remote_file(&bin, use_sys, &tmp_meta, &meta_remote);
        let _ = fs::remove_file(&tmp_meta);
        meta_res?;

        // Mise à jour de index.json global (best effort)
        let index_remote = format!("{root}/index.json");
        let mut idx = fetch_remote_json::<CloudGlobalIndex>(&bin, use_sys, &index_remote)
            .unwrap_or_default();
        idx.updated_at = now.to_rfc3339();
        idx.games.insert(
            game_id.clone(),
            CloudIndexEntry {
                game_id,
                game_title,
                game_key: key,
                latest_snapshot: snapshot.clone(),
                snapshot_count: meta.snapshots.len(),
            },
        );
        if let Ok(tmp_idx) = write_temp_json("index", &idx) {
            let _ = upload_remote_file(&bin, use_sys, &tmp_idx, &index_remote);
            let _ = fs::remove_file(&tmp_idx);
        }

        log_info!(
            "cloud",
            "Snapshot '{}' envoyé ({} fichiers, {} octets ZIP).",
            snapshot.id,
            snapshot.file_count,
            snapshot.zip_bytes
        );

        Ok(CloudUploadResult {
            skipped: false,
            snapshot: Some(snapshot),
            total_snapshots: meta.snapshots.len(),
            pruned_count,
        })
    })
    .await
    .map_err(|e| format!("Erreur upload cloud: {e}"))?
}

#[tauri::command]
pub async fn cloud_restore_game_save(
    config: CloudSaveConfig,
    game_id: String,
    game_title: String,
    snapshot_id: String,
    target_dir: String,
) -> Result<SaveRestoreResult, String> {
    let bin = resolve_rclone_binary()
        .ok_or_else(|| "rclone n'est pas installé.".to_string())?;

    tokio::task::spawn_blocking(move || {
        let use_sys = config.use_system_rclone_config;
        let root = remote_root_path(&config);
        let key = game_storage_key(&game_id, &game_title);
        let meta_remote = format!("{root}/{key}/meta.json");

        let meta = fetch_remote_json::<GameCloudMetaFile>(&bin, use_sys, &meta_remote)
            .ok_or_else(|| "Aucune métadonnée cloud trouvée pour ce jeu.".to_string())?;
        let snap = meta
            .snapshots
            .into_iter()
            .find(|s| s.id == snapshot_id)
            .ok_or_else(|| "Snapshot introuvable sur le cloud.".to_string())?;

        let tmp_dir = cloud_temp_dir();
        fs::create_dir_all(&tmp_dir).map_err(|e| format!("Erreur cloud-tmp: {e}"))?;
        let tmp_zip = tmp_dir.join(format!("restore-{}.zip", Uuid::new_v4()));
        let remote_zip = format!("{root}/{key}/{}", snap.filename);
        let tmp_zip_str = tmp_zip.to_string_lossy().to_string();

        let dl_res = run_rclone_capture(&bin, use_sys, &["copyto", &remote_zip, &tmp_zip_str]);
        if let Err(e) = dl_res {
            let _ = fs::remove_file(&tmp_zip);
            return Err(format!("Échec téléchargement snapshot: {e}"));
        }

        let restore_res = restore_zip_to_dir(&tmp_zip, Path::new(&target_dir));
        let _ = fs::remove_file(&tmp_zip);
        restore_res
    })
    .await
    .map_err(|e| format!("Erreur restauration cloud: {e}"))?
}

#[tauri::command]
pub async fn cloud_delete_snapshot(
    config: CloudSaveConfig,
    game_id: String,
    game_title: String,
    snapshot_id: String,
) -> Result<(), String> {
    let bin = resolve_rclone_binary()
        .ok_or_else(|| "rclone n'est pas installé.".to_string())?;

    tokio::task::spawn_blocking(move || {
        let use_sys = config.use_system_rclone_config;
        let root = remote_root_path(&config);
        let key = game_storage_key(&game_id, &game_title);
        let meta_remote = format!("{root}/{key}/meta.json");

        let mut meta = fetch_remote_json::<GameCloudMetaFile>(&bin, use_sys, &meta_remote)
            .ok_or_else(|| "Métadonnées cloud introuvables.".to_string())?;
        let Some(pos) = meta.snapshots.iter().position(|s| s.id == snapshot_id) else {
            return Err("Snapshot introuvable.".to_string());
        };
        let removed = meta.snapshots.remove(pos);
        delete_remote_file_best_effort(&bin, use_sys, &format!("{root}/{key}/{}", removed.filename));

        let tmp_meta = write_temp_json("meta", &meta)?;
        let meta_res = upload_remote_file(&bin, use_sys, &tmp_meta, &meta_remote);
        let _ = fs::remove_file(&tmp_meta);
        meta_res?;

        let index_remote = format!("{root}/index.json");
        if let Some(mut idx) = fetch_remote_json::<CloudGlobalIndex>(&bin, use_sys, &index_remote) {
            idx.updated_at = Utc::now().to_rfc3339();
            meta.snapshots.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms));
            if let Some(latest) = meta.snapshots.first().cloned() {
                idx.games.insert(
                    game_id.clone(),
                    CloudIndexEntry {
                        game_id,
                        game_title,
                        game_key: key,
                        latest_snapshot: latest,
                        snapshot_count: meta.snapshots.len(),
                    },
                );
            } else {
                idx.games.remove(&game_id);
            }
            if let Ok(tmp_idx) = write_temp_json("index", &idx) {
                let _ = upload_remote_file(&bin, use_sys, &tmp_idx, &index_remote);
                let _ = fs::remove_file(&tmp_idx);
            }
        }

        Ok(())
    })
    .await
    .map_err(|e| format!("Erreur suppression snapshot: {e}"))?
}

// =============================================================================
// Tests unitaires
// =============================================================================

#[cfg(test)]
mod tests {
    use super::*;

    fn make_snap(id: &str, ms: i64) -> CloudSnapshotMeta {
        CloudSnapshotMeta {
            id: id.to_string(),
            filename: format!("{id}.zip"),
            game_id: "g1".to_string(),
            game_title: "Test".to_string(),
            created_at: String::new(),
            created_at_ms: ms,
            device_name: "PC".to_string(),
            sha256: format!("hash-{id}"),
            zip_bytes: 100,
            raw_bytes: 200,
            file_count: 1,
            source_label: "Custom".to_string(),
        }
    }

    #[test]
    fn test_cloud_meta_rotation_logic() {
        let mut snaps = vec![
            make_snap("s1", 100),
            make_snap("s3", 300),
            make_snap("s2", 200),
            make_snap("s4", 400),
            make_snap("s5", 500),
        ];
        let pruned = apply_snapshot_rotation(&mut snaps, 3);
        assert_eq!(snaps.len(), 3);
        assert_eq!(pruned.len(), 2);
        assert_eq!(snaps[0].id, "s5");
        assert_eq!(snaps[1].id, "s4");
        assert_eq!(snaps[2].id, "s3");
        assert_eq!(pruned[0].id, "s2");
        assert_eq!(pruned[1].id, "s1");
    }

    #[test]
    fn test_rclone_about_and_listremotes_parsing() {
        let about = r#"{"total":16106127360,"used":2147483648,"free":13958643712}"#;
        let q = parse_rclone_about_json(about).expect("should parse about");
        assert_eq!(q.total, Some(16_106_127_360));
        assert_eq!(q.used, Some(2_147_483_648));
        assert_eq!(q.free, Some(13_958_643_712));

        let remotes = parse_listremotes("gmcl_cloud:\nmy-dropbox:\n\n");
        assert_eq!(remotes, vec!["gmcl_cloud", "my-dropbox"]);
    }

    #[test]
    fn test_game_storage_key_sanitization() {
        let k = game_storage_key("abcd-1234-5678", "Cyberpunk 2077: Phantom Liberty!");
        assert_eq!(k, "cyberpunk-2077-phantom-liberty_abcd1234");
    }

    #[test]
    fn test_dir_content_hash_deterministic() {
        let dir = std::env::temp_dir().join(format!("gmcl-hash-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("a.sav"), b"hello").unwrap();
        fs::write(dir.join("b.sav"), b"world").unwrap();

        let h1 = compute_dir_content_hash(&dir).unwrap();
        let h2 = compute_dir_content_hash(&dir).unwrap();
        assert_eq!(h1, h2);

        fs::write(dir.join("b.sav"), b"world!").unwrap();
        let h3 = compute_dir_content_hash(&dir).unwrap();
        assert_ne!(h1, h3);

        let _ = fs::remove_dir_all(&dir);
    }
}
