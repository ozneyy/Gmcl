use crate::debrid;
use crate::gofile;
use crate::network::NetworkState;
use crate::scanner;
use crate::secrets;
use tauri_plugin_opener::OpenerExt;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTaskDto {
    pub id: String,
    pub game_id: String,
    pub game_title: String,
    pub cover_url: String,
    pub release_title: String,
    pub source_name: String,
    pub uri: Option<String>,
    pub engine: String,
    pub protocol: String,
    pub status: String,
    pub total_bytes: u64,
    pub downloaded_bytes: u64,
    pub speed_bytes_per_sec: u64,
    pub eta_seconds: u64,
    pub extract_progress: u8,
    pub connections: u32,
    pub destination_path: String,
    pub started_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartDownloadRequest {
    pub game_id: String,
    pub game_title: String,
    pub cover_url: String,
    pub release_title: String,
    pub source_name: String,
    pub uri: String,
    pub protocol: String,
    pub total_bytes: u64,
    pub destination_dir: String,
    pub debrid_provider_id: Option<String>,
    pub debrid_api_key: Option<String>,
    pub aria2_connections: u32,
    pub speed_limit_mbps: u64,
    pub auto_extract: bool,
    pub delete_archive_after_extract: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadsTickEvent {
    pub downloads: Vec<DownloadTaskDto>,
    pub total_speed_mbps: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadCompletedEvent {
    pub game_id: String,
    pub install_path: String,
    pub exe_path: Option<String>,
    pub disk_size_bytes: u64,
    pub source_name: String,
}

struct TaskControl {
    paused: Arc<AtomicBool>,
    cancelled: Arc<AtomicBool>,
}

pub struct DownloadManagerState {
    tasks: Arc<Mutex<HashMap<String, DownloadTaskDto>>>,
    controls: Arc<Mutex<HashMap<String, TaskControl>>>,
}

impl Default for DownloadManagerState {
    fn default() -> Self {
        Self {
            tasks: Arc::new(Mutex::new(HashMap::new())),
            controls: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

pub fn sanitize_folder_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            ':' | '*' | '?' | '"' | '<' | '>' | '|' | '/' | '\\' => ' ',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.');
    if trimmed.is_empty() {
        "GmclGame".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn parse_7z_progress(line: &str) -> Option<u8> {
    let idx = line.find('%')?;
    let prefix = line[..idx].trim_end();
    let digits: String = prefix
        .chars()
        .rev()
        .take_while(|c| c.is_ascii_digit())
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    digits.parse::<u8>().ok().map(|v| v.min(100))
}

/// Parse une taille aria2c : `64KiB`, `1.2MiB`, `200MiB`, `2.1GiB`…
fn parse_aria2_size(s: &str) -> Option<u64> {
    let s = s.trim();
    if s.is_empty() {
        return None;
    }
    let (num, mult) = if let Some(idx) = s.find(['K', 'M', 'G', 'T']) {
        let (n, rest) = s.split_at(idx);
        let mult = match rest.chars().next()? {
            'K' => 1024u64,
            'M' => 1024u64 * 1024,
            'G' => 1024u64 * 1024 * 1024,
            'T' => 1024u64 * 1024 * 1024 * 1024,
            _ => 1,
        };
        (n, mult)
    } else {
        (s, 1)
    };
    let val: f64 = num.trim().parse().ok()?;
    Some((val * mult as f64) as u64)
}

/// Parse un ETA aria2c : `8m49s`, `1m20s`, `59s`…
fn parse_aria2_eta(s: &str) -> Option<u64> {
    let s = s.trim();
    let mut total: u64 = 0;
    let mut num = String::new();
    for c in s.chars() {
        if c.is_ascii_digit() || c == '.' {
            num.push(c);
        } else {
            let v: f64 = num.parse().unwrap_or(0.0);
            match c {
                'h' => total += (v * 3600.0) as u64,
                'm' => total += (v * 60.0) as u64,
                's' => total += v as u64,
                _ => {}
            }
            num.clear();
        }
    }
    if total > 0 {
        Some(total)
    } else {
        None
    }
}

/// Parse une ligne de progression aria2c :
/// `[#gid 64KiB/200MiB(0%) CN:5 DL:388KiB ETA:8m49s]`
/// Retourne `(downloaded, total, speed_bps, eta_secs)`.
fn parse_aria2_progress(line: &str) -> Option<(u64, u64, u64, u64)> {
    let body = line.trim();
    let start = body.find('[')?;
    let end = body.find(']')?;
    let inner = &body[start + 1..end];

    let slash = inner.find('/')?;
    // Le segment avant le `/` contient le GID : `#e73674 64KiB`.
    // On prend le dernier token (la taille).
    let downloaded = inner[..slash]
        .split_whitespace()
        .last()
        .and_then(parse_aria2_size)?;
    let rest = &inner[slash + 1..];
    let pct_end = rest.find('(')?;
    let total = parse_aria2_size(&rest[..pct_end])?;

    let speed = if let Some(dl_idx) = inner.find("DL:") {
        let dl_rest = &inner[dl_idx + 3..];
        let dl_end = dl_rest.find([' ', ']']).unwrap_or(dl_rest.len());
        parse_aria2_size(&dl_rest[..dl_end]).unwrap_or(0)
    } else {
        0
    };

    let eta = if let Some(eta_idx) = inner.find("ETA:") {
        let eta_rest = &inner[eta_idx + 4..];
        let eta_end = eta_rest.find([' ', ']']).unwrap_or(eta_rest.len());
        parse_aria2_eta(&eta_rest[..eta_end]).unwrap_or(0)
    } else {
        0
    };

    Some((downloaded, total, speed, eta))
}

fn find_executable_in_path(candidates: &[&str]) -> Option<PathBuf> {
    for name in candidates {
        if let Ok(exe_dir) = std::env::current_exe().map(|p| p.parent().map(|d| d.to_path_buf())) {
            if let Some(dir) = exe_dir {
                let local = dir.join(name);
                if local.exists() {
                    return Some(local);
                }
                let bin_local = dir.join("binaries").join(name);
                if bin_local.exists() {
                    return Some(bin_local);
                }
            }
        }
        if let Ok(path_var) = std::env::var("PATH") {
            for dir in std::env::split_paths(&path_var) {
                let candidate = dir.join(name);
                if candidate.exists() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

fn is_extractable_archive(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    matches!(ext.as_deref(), Some("7z" | "rar" | "zip" | "iso"))
}

fn find_archive_in_dir(dir: &Path) -> Option<PathBuf> {
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() && is_extractable_archive(&p) {
                return Some(p);
            }
        }
    }
    None
}

async fn emit_tick(app: &AppHandle, tasks_arc: &Arc<Mutex<HashMap<String, DownloadTaskDto>>>) {
    let guard = tasks_arc.lock().await;
    let mut list: Vec<DownloadTaskDto> = guard.values().cloned().collect();
    list.sort_by(|a, b| b.started_at.cmp(&a.started_at));
    let total_bps: u64 = list
        .iter()
        .filter(|d| d.status == "downloading")
        .map(|d| d.speed_bytes_per_sec)
        .sum();
    let total_speed_mbps = ((total_bps as f64 / (1024.0 * 1024.0)) * 10.0).round() / 10.0;
    let _ = app.emit(
        "gmcl://downloads-tick",
        DownloadsTickEvent {
            downloads: list,
            total_speed_mbps,
        },
    );
}

#[tauri::command]
pub async fn download_start(
    req: StartDownloadRequest,
    app: AppHandle,
    dm: State<'_, DownloadManagerState>,
) -> Result<DownloadTaskDto, String> {
    let id = format!("dl-{}", Utc::now().timestamp_millis());
    let game_folder_name = sanitize_folder_name(&req.game_title);
    let requested_dir = PathBuf::from(&req.destination_dir);
    let base_dir = if std::fs::create_dir_all(&requested_dir).is_ok() {
        requested_dir
    } else {
        // Fallback automatique si le lecteur configuré (ex: D:\) n'existe pas
        let fallback = app
            .path()
            .download_dir()
            .unwrap_or_else(|_| PathBuf::from("C:\\Games"))
            .join("Gmcl");
        let _ = std::fs::create_dir_all(&fallback);
        fallback
    };
    let dest_folder = base_dir.join(&game_folder_name);

    log_info!(
        "downloads",
        "Démarrage téléchargement id={id} jeu=\"{}\" protocole={} source=\"{}\" dest=\"{}\" uri={}",
        req.game_title,
        req.protocol,
        req.source_name,
        dest_folder.display(),
        req.uri
    );

    let engine = match (req.protocol.as_str(), req.debrid_provider_id.as_deref()) {
        ("debrid", Some("realdebrid")) => "aria2c (Real-Debrid)".to_string(),
        ("debrid", _) => "aria2c (TorBox)".to_string(),
        ("ddl", _) => "aria2c (DDL)".to_string(),
        _ => "librqbit (P2P)".to_string(),
    };

    let task = DownloadTaskDto {
        id: id.clone(),
        game_id: req.game_id.clone(),
        game_title: req.game_title.clone(),
        cover_url: req.cover_url.clone(),
        release_title: req.release_title.clone(),
        source_name: req.source_name.clone(),
        uri: Some(req.uri.clone()),
        engine,
        protocol: req.protocol.clone(),
        status: "downloading".to_string(),
        total_bytes: req.total_bytes,
        downloaded_bytes: 0,
        speed_bytes_per_sec: 0,
        eta_seconds: 0,
        extract_progress: 0,
        connections: req.aria2_connections.max(1),
        destination_path: dest_folder.to_string_lossy().to_string(),
        started_at: Utc::now().to_rfc3339(),
    };

    let paused = Arc::new(AtomicBool::new(false));
    let cancelled = Arc::new(AtomicBool::new(false));

    {
        let mut tasks = dm.tasks.lock().await;
        tasks.retain(|_, v| v.game_id != req.game_id);
        tasks.insert(id.clone(), task.clone());
    }
    {
        let mut ctrls = dm.controls.lock().await;
        ctrls.insert(
            id.clone(),
            TaskControl {
                paused: paused.clone(),
                cancelled: cancelled.clone(),
            },
        );
    }

    let tasks_arc = dm.tasks.clone();
    let app_handle = app.clone();
    let task_id = id.clone();

    tauri::async_runtime::spawn(async move {
        let outcome = run_download_pipeline(
            &app_handle,
            &tasks_arc,
            &task_id,
            req,
            dest_folder,
            paused,
            cancelled,
        )
        .await;

        if let Err(err_msg) = outcome {
            log_error!(
                "downloads",
                "Échec téléchargement id={task_id}: {err_msg}"
            );
            let mut guard = tasks_arc.lock().await;
            if let Some(t) = guard.get_mut(&task_id) {
                if t.status != "cancelled" {
                    t.status = "error".to_string();
                    t.release_title = format!("{} Â· [Erreur: {}]", t.release_title, err_msg);
                    t.speed_bytes_per_sec = 0;
                    t.connections = 0;
                }
            }
            drop(guard);
            emit_tick(&app_handle, &tasks_arc).await;
        }
    });

    Ok(task)
}

#[tauri::command]
pub async fn download_toggle_pause(
    download_id: String,
    app: AppHandle,
    dm: State<'_, DownloadManagerState>,
) -> Result<(), String> {
    let mut is_now_paused = false;
    {
        let ctrls = dm.controls.lock().await;
        if let Some(ctrl) = ctrls.get(&download_id) {
            let prev = ctrl.paused.load(Ordering::Relaxed);
            is_now_paused = !prev;
            ctrl.paused.store(is_now_paused, Ordering::Relaxed);
        }
    }
    {
        let mut tasks = dm.tasks.lock().await;
        if let Some(t) = tasks.get_mut(&download_id) {
            if is_now_paused && t.status == "downloading" {
                t.status = "paused".to_string();
                t.speed_bytes_per_sec = 0;
                t.connections = 0;
            } else if !is_now_paused && (t.status == "paused" || t.status == "queued") {
                t.status = "downloading".to_string();
            }
        }
    }
    emit_tick(&app, &dm.tasks).await;
    Ok(())
}

#[tauri::command]
pub async fn download_cancel(
    download_id: String,
    app: AppHandle,
    dm: State<'_, DownloadManagerState>,
) -> Result<(), String> {
    log_info!("downloads", "Annulation téléchargement id={download_id}");
    {
        let mut ctrls = dm.controls.lock().await;
        if let Some(ctrl) = ctrls.remove(&download_id) {
            ctrl.cancelled.store(true, Ordering::Relaxed);
        }
    }
    {
        let mut tasks = dm.tasks.lock().await;
        tasks.remove(&download_id);
    }
    emit_tick(&app, &dm.tasks).await;
    Ok(())
}

struct ResolvedDdl {
    url: String,
    headers: Vec<(String, String)>,
    filename_hint: Option<String>,
}

fn extract_between<'a>(haystack: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let s = haystack.find(start)? + start.len();
    let rest = &haystack[s..];
    let e = rest.find(end)?;
    Some(&rest[..e])
}

async fn resolve_ddl_hoster(client: &reqwest::Client, raw_url: &str) -> Result<ResolvedDdl, String> {
    let trimmed = raw_url.trim();
    let parsed = url::Url::parse(trimmed).map_err(|_| "URL DDL invalide".to_string())?;
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();

    log_debug!("downloads", "resolve_ddl_hoster: url={trimmed}, host={host}");

    // 1. Gofile, FileDitch, MegaDB → protégés par Cloudflare Turnstile
    // On passe l'URL brute à aria2c qui a un meilleur support HTTP
    if host.contains("gofile.io") || host.contains("fileditch") || host.contains("fileditchfiles") || host.contains("megadb") {
        log_debug!("downloads", "Hébergeur protégé Cloudflare ({host}), URL brute vers aria2c");
        return Ok(ResolvedDdl {
            url: trimmed.to_string(),
            headers: vec![
                ("Referer".to_string(), trimmed.to_string()),
                ("User-Agent".to_string(), "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36".to_string()),
            ],
            filename_hint: None,
        });
    }

    // 2. Pixeldrain (pixeldrain.com/u/<id>)
    if host.contains("pixeldrain.com") {
        log_debug!("downloads", "Handler Pixeldrain");
        if let Some(id) = parsed.path().strip_prefix("/u/").filter(|s| !s.is_empty()) {
            let clean_id = id.split('/').next().unwrap_or(id);
            return Ok(ResolvedDdl {
                url: format!("https://pixeldrain.com/api/file/{clean_id}?download"),
                headers: vec![],
                filename_hint: None,
            });
        }
    }

    // 3. Buzzheavier (buzzheavier.com/<id>, bzzhr.co/<id>, bzzhr.to/<id>)
    if host.contains("buzzheavier.com") || host.contains("bzzhr.co") || host.contains("bzzhr.to") {
        log_debug!("downloads", "Handler Buzzheavier");
        let base = trimmed.trim_end_matches('/');
        let dl_endpoint = if base.ends_with("/download") {
            base.to_string()
        } else {
            format!("{base}/download")
        };
        let res = client
            .get(&dl_endpoint)
            .header("hx-current-url", base)
            .header("hx-request", "true")
            .header("Referer", base)
            .send()
            .await
            .map_err(|e| format!("Buzzheavier indisponible: {e}"))?;

        if let Some(hx_redirect) = res.headers().get("hx-redirect").and_then(|v| v.to_str().ok()) {
            let final_url = if hx_redirect.starts_with("http") {
                hx_redirect.to_string()
            } else {
                format!("https://{host}{hx_redirect}")
            };
            return Ok(ResolvedDdl {
                url: final_url,
                headers: vec![("Referer".to_string(), base.to_string())],
                filename_hint: None,
            });
        }
    }

    // 4. FuckingFast (fuckingfast.co/<id>)
    if host.contains("fuckingfast.co") {
        log_debug!("downloads", "Handler FuckingFast");
        let html = client
            .get(trimmed)
            .send()
            .await
            .map_err(|e| format!("FuckingFast indisponible: {e}"))?
            .text()
            .await
            .map_err(|e| format!("Lecture page FuckingFast échouée: {e}"))?;
        if let Some(dl_url) = extract_between(&html, "window.open(\"https://fuckingfast.co/dl/", "\"") {
            return Ok(ResolvedDdl {
                url: format!("https://fuckingfast.co/dl/{dl_url}"),
                headers: vec![("Referer".to_string(), trimmed.to_string())],
                filename_hint: None,
            });
        }
    }

    // 5. MediaFire (mediafire.com/file/...)
    if host.contains("mediafire.com") {
        log_debug!("downloads", "Handler MediaFire");
        let html = client
            .get(trimmed)
            .send()
            .await
            .map_err(|e| format!("MediaFire indisponible: {e}"))?
            .text()
            .await
            .map_err(|e| format!("Lecture page MediaFire échouée: {e}"))?;
        if let Some(idx) = html.find("id=\"downloadButton\"") {
            let slice = &html[idx.saturating_sub(200)..(idx + 300).min(html.len())];
            if let Some(href) = extract_between(slice, "href=\"https://download", "\"") {
                return Ok(ResolvedDdl {
                    url: format!("https://download{href}"),
                    headers: vec![("Referer".to_string(), trimmed.to_string())],
                    filename_hint: None,
                });
            }
        }
    }

    log_debug!("downloads", "Aucun handler DDL spécifique pour {host}, fallback headers par défaut");
    // Headers par défaut pour éviter les 403 sur la plupart des hébergeurs
    let default_headers = vec![
        ("Referer".to_string(), trimmed.to_string()),
        ("Accept".to_string(), "*/*".to_string()),
        ("Accept-Language".to_string(), "fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7".to_string()),
    ];
    Ok(ResolvedDdl {
        url: trimmed.to_string(),
        headers: default_headers,
        filename_hint: None,
    })
}

fn parse_content_disposition_filename(header_val: &str) -> Option<String> {
    if let Some(idx) = header_val.find("filename=") {
        let raw = header_val[idx + 9..].split(';').next()?.trim();
        let cleaned = raw.trim_matches('"').trim_matches('\'').trim();
        if !cleaned.is_empty() {
            return Some(sanitize_folder_name(cleaned));
        }
    }
    None
}

async fn run_download_pipeline(
    app: &AppHandle,
    tasks_arc: &Arc<Mutex<HashMap<String, DownloadTaskDto>>>,
    task_id: &str,
    req: StartDownloadRequest,
    dest_folder: PathBuf,
    paused: Arc<AtomicBool>,
    cancelled: Arc<AtomicBool>,
) -> Result<(), String> {
    tokio::fs::create_dir_all(&dest_folder)
        .await
        .map_err(|e| format!("Impossible de créer le dossier destination: {e}"))?;

    let net = app
        .try_state::<NetworkState>()
        .ok_or("Client réseau non initialisé")?;

    // 1. Résolution Débrideur ou hébergeur DDL si nécessaire
    let resolved = if req.protocol == "debrid" {
        let provider = req
            .debrid_provider_id
            .as_deref()
            .ok_or("Aucun débrideur actif configuré")?;
        let key = req
            .debrid_api_key
            .clone()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| secrets::get_debrid_api_key(provider))
            .ok_or("Clé API débrideur manquante")?;
        let links = debrid::resolve_release_url(&net.client, provider, &key, &req.uri).await?;
        let first = links
            .into_iter()
            .next()
            .ok_or("Aucun lien direct retourné par le débrideur")?;
        ResolvedDdl {
            url: first.url,
            headers: vec![],
            filename_hint: first.filename,
        }
    } else if req.uri.trim().to_ascii_lowercase().starts_with("magnet:") {
        // P2P via aria2c si disponible sur la machine
        if let Some(aria2_bin) = find_executable_in_path(&[
            "aria2c-x86_64-pc-windows-msvc.exe",
            "aria2c.exe",
        ]) {
            return run_aria2_cli(
                app,
                tasks_arc,
                task_id,
                &aria2_bin,
                &req,
                &dest_folder,
                cancelled,
            )
            .await;
        }
        return Err(
            "Téléchargement magnet P2P nécessite aria2c.exe (ou un compte Débrideur actif)."
                .into(),
        );
    } else {
        // Détecte les hébergeurs protégés par Cloudflare Turnstile (challenge JS)
        let host = url::Url::parse(req.uri.trim())
            .ok()
            .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
            .unwrap_or_default();

        // FileDitch / MegaDB : aucun résolveur connu (Hydra ne les gère pas non plus).
        if host.contains("fileditch") || host.contains("fileditchfiles") || host.contains("megadb") {
            log_warn!("downloads", "Hébergeur protégé Cloudflare ({host}), ouverture dans le navigateur");
            let _ = app.opener().open_url(&req.uri, None::<&str>);
            return Err(
                "Hébergeur protégé par Cloudflare Turnstile. Le lien a été ouvert dans votre navigateur — téléchargez le fichier là-bas, puis ajoutez-le à votre bibliothèque.".into(),
            );
        }

        let resolved = if host.contains("gofile.io") {
            // Gofile : résolution native via l'API (moteur JS rquickjs, comme Hydra).
            let (dl_url, token) = gofile::resolve(&net.download_client, &req.uri).await?;
            log_info!("downloads", "Gofile résolu: {dl_url}");
            ResolvedDdl {
                url: dl_url,
                headers: vec![("Cookie".to_string(), format!("accountToken={token}"))],
                filename_hint: None,
            }
        } else {
            resolve_ddl_hoster(&net.download_client, &req.uri).await?
        };

        log_debug!("downloads", "URL DDL résolue: {}", resolved.url);
        resolved
    };

    // Utilise aria2c pour tous les téléchargements HTTP directs (Débrideur & DDL)
    if let Some(aria2_bin) = find_executable_in_path(&[
        "aria2c-x86_64-pc-windows-msvc.exe",
        "aria2c.exe",
    ]) {
        return run_aria2_ddl(
            app,
            tasks_arc,
            task_id,
            &aria2_bin,
            &req,
            &dest_folder,
            &resolved,
            cancelled,
        )
        .await;
    }

    Err("aria2c.exe introuvable — nécessaire pour les téléchargements DDL et Débrideur.".into())
}

async fn extract_archive_with_7z(
    app: &AppHandle,
    tasks_arc: &Arc<Mutex<HashMap<String, DownloadTaskDto>>>,
    task_id: &str,
    seven_z: &Path,
    archive: &Path,
    dest: &Path,
) -> Result<(), String> {
    let mut seven_z_cmd = Command::new(seven_z);
    #[cfg(windows)]
    seven_z_cmd.creation_flags(0x08000000);
    let mut child = seven_z_cmd
        .arg("x")
        .arg("-y")
        .arg("-bsp1")
        .arg(format!("-o{}", dest.display()))
        .arg(archive)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("Impossible de lancer 7z: {e}"))?;

    if let Some(stdout) = child.stdout.take() {
        let mut reader = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = reader.next_line().await {
            if let Some(pct) = parse_7z_progress(&line) {
                {
                    let mut guard = tasks_arc.lock().await;
                    if let Some(t) = guard.get_mut(task_id) {
                        t.extract_progress = pct;
                    }
                }
                emit_tick(app, tasks_arc).await;
            }
        }
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Attente 7z échouée: {e}"))?;
    if !status.success() {
        return Err(format!("7z a échoué (code {:?})", status.code()));
    }
    Ok(())
}

async fn run_aria2_ddl(
    app: &AppHandle,
    tasks_arc: &Arc<Mutex<HashMap<String, DownloadTaskDto>>>,
    task_id: &str,
    aria2_bin: &Path,
    req: &StartDownloadRequest,
    dest_folder: &Path,
    resolved: &ResolvedDdl,
    cancelled: Arc<AtomicBool>,
) -> Result<(), String> {
    let mut cmd = Command::new(aria2_bin);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd.arg("--dir")
        .arg(dest_folder)
        .arg("--seed-time=0")
        .arg(format!("--max-connection-per-server={}", req.aria2_connections.clamp(1, 16)))
        .arg("--summary-interval=1")
        .arg("--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
        .arg("--check-certificate=false")
        .arg("--disable-ipv6")
        .arg("--max-tries=5")
        .arg("--retry-wait=5")
        .arg("--timeout=30")
        .arg("--connect-timeout=15");

    if req.speed_limit_mbps > 0 {
        cmd.arg(format!("--max-overall-download-limit={}M", req.speed_limit_mbps));
    }

    // Ajoute les headers résolus
    for (k, v) in &resolved.headers {
        cmd.arg(format!("--header={k}: {v}"));
    }

    // Ajoute un Referer par défaut pour les DDL classiques si aucun n'est présent
    if req.protocol != "debrid"
        && (req.uri.starts_with("http://") || req.uri.starts_with("https://"))
        && !resolved.headers.iter().any(|(k, _)| k.eq_ignore_ascii_case("Referer"))
    {
        cmd.arg(format!("--header=Referer: {}", req.uri));
    }

    cmd.arg(&resolved.url);

    log_info!("downloads", "Lancement aria2c DDL id={task_id} url={}", resolved.url);

    cmd.stdout(std::process::Stdio::piped());
    cmd.stderr(std::process::Stdio::piped());
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Impossible de lancer aria2c: {e}"))?;

    // Lit la sortie d'aria2c pour suivre la progression et diagnostiquer les erreurs
    let (tx, mut rx) = tokio::sync::mpsc::channel::<String>(64);
    let recent_output = Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
    if let Some(stdout) = child.stdout.take() {
        let tx2 = tx.clone();
        let rec = recent_output.clone();
        tokio::spawn(async move {
            let mut reader = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if !line.trim().is_empty() && !line.trim_start().starts_with("[#") {
                    if let Ok(mut buf) = rec.lock() {
                        if buf.len() >= 15 {
                            buf.remove(0);
                        }
                        buf.push(line.clone());
                    }
                }
                if tx2.send(line).await.is_err() {
                    break;
                }
            }
        });
    }
    if let Some(stderr) = child.stderr.take() {
        let rec = recent_output.clone();
        tokio::spawn(async move {
            let mut reader = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if !line.trim().is_empty() {
                    if let Ok(mut buf) = rec.lock() {
                        if buf.len() >= 15 {
                            buf.remove(0);
                        }
                        buf.push(format!("[stderr] {line}"));
                    }
                }
            }
        });
    }
    drop(tx);

    loop {
        if cancelled.load(Ordering::Relaxed) {
            let _ = child.kill().await;
            return Ok(());
        }
        tokio::select! {
            Some(line) = rx.recv() => {
                if let Some((downloaded, total, speed, eta)) = parse_aria2_progress(&line) {
                    let mut guard = tasks_arc.lock().await;
                    if let Some(t) = guard.get_mut(task_id) {
                        if total > 0 {
                            t.total_bytes = total;
                        }
                        t.downloaded_bytes = downloaded;
                        t.speed_bytes_per_sec = speed;
                        t.eta_seconds = eta;
                    }
                    drop(guard);
                    emit_tick(app, tasks_arc).await;
                }
            }
            status = child.wait() => {
                let status = status.map_err(|e| e.to_string())?;
                if !status.success() {
                    let tail = recent_output
                        .lock()
                        .map(|b| b.join(" | "))
                        .unwrap_or_default();
                    log_error!(
                        "downloads",
                        "aria2c DDL terminé avec erreur id={task_id} code={:?} sortie={tail}",
                        status.code()
                    );
                    return Err(format!("aria2c terminé avec erreur ({:?})", status.code()));
                }
                log_info!("downloads", "aria2c DDL terminé avec succès id={task_id}");
                break;
            }
        }
    }

    // Extraction automatique de l'archive téléchargée (7z/rar/zip/iso)
    if req.auto_extract {
        if let Some(archive) = find_archive_in_dir(dest_folder) {
            if let Some(seven_z) = find_executable_in_path(&[
                "7za-x86_64-pc-windows-msvc.exe",
                "7za.exe",
                "7z.exe",
            ]) {
                {
                    let mut guard = tasks_arc.lock().await;
                    if let Some(t) = guard.get_mut(task_id) {
                        t.status = "extracting".to_string();
                        t.extract_progress = 0;
                    }
                }
                emit_tick(app, tasks_arc).await;

                if let Err(e) = extract_archive_with_7z(
                    app,
                    tasks_arc,
                    task_id,
                    &seven_z,
                    &archive,
                    dest_folder,
                )
                .await
                {
                    log_error!(
                        "downloads",
                        "Extraction 7z échouée id={task_id} archive=\"{}\": {e}",
                        archive.display()
                    );
                } else {
                    log_info!(
                        "downloads",
                        "Extraction 7z réussie id={task_id} archive=\"{}\"",
                        archive.display()
                    );
                }

                if req.delete_archive_after_extract {
                    let _ = tokio::fs::remove_file(&archive).await;
                }
            }
        }
    }

    let scan_dest = dest_folder.to_path_buf();
    let detected = tokio::task::spawn_blocking(move || scanner::find_main_exe_in_dir(&scan_dest))
        .await
        .ok()
        .flatten();
    let (exe_path, disk_size) = match detected {
        Some((exe, size)) => (Some(exe.to_string_lossy().to_string()), size),
        None => (None, req.total_bytes),
    };

    {
        let mut guard = tasks_arc.lock().await;
        if let Some(t) = guard.get_mut(task_id) {
            t.status = "completed".to_string();
            // Après extraction, la taille sur disque peut dépasser l'archive :
            // on aligne total et downloaded pour éviter un pourcentage > 100 %.
            t.total_bytes = disk_size.max(t.total_bytes);
            t.downloaded_bytes = t.total_bytes;
            t.speed_bytes_per_sec = 0;
            t.extract_progress = 100;
        }
    }
    emit_tick(app, tasks_arc).await;

    let _ = app.emit(
        "gmcl://download-completed",
        DownloadCompletedEvent {
            game_id: req.game_id.clone(),
            install_path: dest_folder.to_string_lossy().to_string(),
            exe_path,
            disk_size_bytes: disk_size,
            source_name: req.source_name.clone(),
        },
    );
    Ok(())
}

async fn run_aria2_cli(
    app: &AppHandle,
    tasks_arc: &Arc<Mutex<HashMap<String, DownloadTaskDto>>>,
    task_id: &str,
    aria2_bin: &Path,
    req: &StartDownloadRequest,
    dest_folder: &Path,
    cancelled: Arc<AtomicBool>,
) -> Result<(), String> {
    let mut cmd = Command::new(aria2_bin);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd.arg("--dir")
        .arg(dest_folder)
        .arg("--seed-time=0")
        .arg(format!("--max-connection-per-server={}", req.aria2_connections.clamp(1, 16)))
        .arg("--summary-interval=1");
    if req.speed_limit_mbps > 0 {
        cmd.arg(format!("--max-overall-download-limit={}M", req.speed_limit_mbps));
    }
    cmd.arg(&req.uri);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Impossible de lancer aria2c: {e}"))?;

    loop {
        if cancelled.load(Ordering::Relaxed) {
            let _ = child.kill().await;
            return Ok(());
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            if !status.success() {
                return Err(format!("aria2c terminé avec erreur ({:?})", status.code()));
            }
            break;
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }

    let scan_dest = dest_folder.to_path_buf();
    let detected = tokio::task::spawn_blocking(move || scanner::find_main_exe_in_dir(&scan_dest))
        .await
        .ok()
        .flatten();
    let (exe_path, disk_size) = match detected {
        Some((exe, size)) => (Some(exe.to_string_lossy().to_string()), size),
        None => (None, req.total_bytes),
    };

    {
        let mut guard = tasks_arc.lock().await;
        if let Some(t) = guard.get_mut(task_id) {
            t.status = "completed".to_string();
            t.total_bytes = disk_size.max(t.total_bytes);
            t.downloaded_bytes = t.total_bytes;
            t.speed_bytes_per_sec = 0;
            t.extract_progress = 100;
        }
    }
    emit_tick(app, tasks_arc).await;

    let _ = app.emit(
        "gmcl://download-completed",
        DownloadCompletedEvent {
            game_id: req.game_id.clone(),
            install_path: dest_folder.to_string_lossy().to_string(),
            exe_path,
            disk_size_bytes: disk_size,
            source_name: req.source_name.clone(),
        },
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_7z_percentage_lines() {
        assert_eq!(parse_7z_progress(" 42% - data/pak0.bin"), Some(42));
        assert_eq!(parse_7z_progress("100%"), Some(100));
        assert_eq!(parse_7z_progress("Extracting archive..."), None);
    }

    #[test]
    fn sanitizes_windows_folder_names() {
        assert_eq!(
            sanitize_folder_name("Hollow Knight: Silksong?"),
            "Hollow Knight  Silksong"
        );
    }
}
