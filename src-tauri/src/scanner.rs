use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};
use walkdir::WalkDir;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DetectedGame {
    pub title: String,
    pub install_path: String,
    pub exe_path: String,
    pub disk_size_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub steam_app_id: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub launch_uri: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgressEvent {
    pub percent: u8,
    pub current: usize,
    pub total: usize,
    pub label: String,
    pub found_count: usize,
}

const EXCLUDED_DIR_NAMES: &[&str] = &[
    "_commonredist",
    "commonredist",
    "redist",
    "redistributables",
    "directx",
    "vcredist",
    "support",
    "installers",
    "installer",
    "prerequisites",
    "prereq",
    "tools",
    "sdk",
    "crashreport",
    "crashreporter",
    "thirdparty",
    "easyanticheat",
    "easyanticheat_eos",
    "battleye",
    ".egstore",
    "epic online services",
    "__installer",
    "steamworks shared",
];

const EXCLUDED_EXE_KEYWORDS: &[&str] = &[
    "unins",
    "uninstall",
    "setup",
    "install",
    "redist",
    "vcredist",
    "vc_redist",
    "dxsetup",
    "dxwebsetup",
    "crash",
    "crashhandler",
    "crashreport",
    "unitycrashhandler",
    "unrealcefsubprocess",
    "cefsharp",
    "qtwebengine",
    "webhelper",
    "epicwebhelper",
    "steamwebhelper",
    "eosoverlay",
    "overlay",
    "ue4prereq",
    "ueprereq",
    "prereq",
    "updater",
    "helper",
    "reporter",
    "eac_launcher",
    "easyanticheat",
    "battleye",
    "be_service",
    "beservice",
    "dotnet",
    "directx",
    "physx",
    "openal",
    "benchmark",
    "dedicated",
    "server",
    "editor",
    "modtool",
    "configtool",
    "settings",
    "notification",
    "diagnostics",
    "activation",
    "cleanup",
    "ffmpeg",
    "7z",
    "python",
    "node",
    "riotclient",
    "ubisoftconnect",
    "upc",
    "eadesktop",
    "origin",
    "rockstar",
    "socialclub",
    "launcherpatcher",
    "createdump",
    "bsdtar",
    "curl",
    "vconsole2",
    "studiomdl",
    "hammer",
    "hlmv",
    "vrad",
    "vvis",
    "vbsp",
    "bspzip",
    "captioncompiler",
    "gmad",
    "gmpublish",
    "vpk",
    "vtex",
];

const EPIC_EXCLUDED_FOLDERS: &[&str] = &[
    "launcher",
    "directxredist",
    "epic online services",
    "unrealengine",
    "vaultcache",
];

fn normalize_name(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

fn is_excluded_dir(name: &str) -> bool {
    let low = name.to_ascii_lowercase();
    EXCLUDED_DIR_NAMES.iter().any(|d| low == *d)
}

fn is_candidate_game_exe(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    if ext.as_deref() != Some("exe") {
        return false;
    }
    let stem = path
        .file_stem()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if stem.is_empty() {
        return false;
    }
    !EXCLUDED_EXE_KEYWORDS.iter().any(|kw| stem.contains(kw))
}

fn score_exe_candidate(
    exe_path: &Path,
    game_dir: &Path,
    folder_norm: &str,
    file_size: u64,
) -> i32 {
    let stem = exe_path
        .file_stem()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    let stem_low = stem.to_ascii_lowercase();
    let stem_norm = normalize_name(stem);

    let mut score: i32 = 0;

    // 1. Correspondance avec le nom du dossier du jeu
    if !folder_norm.is_empty() && !stem_norm.is_empty() {
        if stem_norm == folder_norm {
            score += 55;
        } else if stem_norm.contains(folder_norm) || folder_norm.contains(&stem_norm) {
            score += 38;
        }
    }

    // 2. Binaires Unreal Engine shipping (vrais exécutables de jeu)
    if stem_low.ends_with("-win64-shipping") || stem_low.ends_with("-win32-shipping") {
        score += 42;
    }

    // 3. Emplacement : racine ou sous-dossier bin/binaries standard
    if let Ok(rel) = exe_path.strip_prefix(game_dir) {
        let depth = rel.components().count();
        let rel_low = rel.to_string_lossy().to_ascii_lowercase();
        if depth == 1 {
            score += 20;
        } else if rel_low.contains("binaries\\win64")
            || rel_low.contains("binaries/win64")
            || rel_low.contains("bin\\x64")
            || rel_low.contains("bin/x64")
        {
            score += 18;
        } else if depth >= 4 {
            score -= 8;
        }
    }

    // 4. Bonus logarithmique sur la taille du binaire (0..24 pts)
    if file_size > 0 {
        let mb = (file_size as f64) / (1024.0 * 1024.0);
        let size_pts = (mb.max(0.1).log2() * 3.5 + 8.0).clamp(0.0, 24.0) as i32;
        score += size_pts;
    }

    // 5. Pénalité sur les launchers / bootstrappers (gardés uniquement en dernier recours)
    if stem_low.contains("launcher") || stem_low.contains("bootstrap") {
        score -= 32;
    }

    score
}

pub fn find_main_exe_in_dir(dir: &Path) -> Option<(PathBuf, u64)> {
    let folder_name = dir
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    let folder_norm = normalize_name(folder_name);

    let mut best: Option<(PathBuf, i32, u64)> = None;
    let mut total_size: u64 = 0;

    let walker = WalkDir::new(dir).max_depth(4).into_iter().filter_entry(|e| {
        if e.depth() == 0 {
            return true;
        }
        if e.file_type().is_dir() {
            let name = e.file_name().to_str().unwrap_or_default();
            return !is_excluded_dir(name);
        }
        true
    });

    for entry in walker.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        total_size = total_size.saturating_add(size);

        if is_candidate_game_exe(p) {
            let score = score_exe_candidate(p, dir, &folder_norm, size);
            let is_better = match &best {
                None => true,
                Some((_, prev_score, prev_size)) => {
                    score > *prev_score || (score == *prev_score && size > *prev_size)
                }
            };
            if is_better {
                best = Some((p.to_path_buf(), score, size));
            }
        }
    }

    best.map(|(exe, _, _)| (exe, total_size))
}

fn emit_scan_progress(
    app: Option<&AppHandle>,
    current: usize,
    total: usize,
    label: impl Into<String>,
    found_count: usize,
) {
    let Some(handle) = app else {
        return;
    };
    let percent = if total == 0 {
        100
    } else {
        ((current.min(total) * 100) / total) as u8
    };
    let _ = handle.emit(
        "gmcl://scan-progress",
        ScanProgressEvent {
            percent,
            current: current.min(total),
            total,
            label: label.into(),
            found_count,
        },
    );
}

#[cfg(windows)]
fn mounted_drive_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    for letter in 'C'..='Z' {
        let p = PathBuf::from(format!("{letter}:\\"));
        if p.exists() {
            roots.push(p);
        }
    }
    roots
}

#[cfg(not(windows))]
fn mounted_drive_roots() -> Vec<PathBuf> {
    Vec::new()
}

#[cfg(windows)]
fn run_reg_query(args: &[&str]) -> Option<String> {
    let output = std::process::Command::new("reg")
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).into_owned())
}

#[cfg(not(windows))]
fn run_reg_query(_args: &[&str]) -> Option<String> {
    None
}

fn reg_get_value(key: &str, value_name: &str) -> Option<String> {
    let out = run_reg_query(&["query", key, "/v", value_name])?;
    for line in out.lines() {
        let trimmed = line.trim();
        if trimmed
            .to_ascii_lowercase()
            .starts_with(&value_name.to_ascii_lowercase())
        {
            if let Some(idx) = trimmed.find("REG_SZ") {
                return Some(trimmed[idx + 6..].trim().to_string());
            }
            if let Some(idx) = trimmed.find("REG_EXPAND_SZ") {
                return Some(trimmed[idx + 13..].trim().to_string());
            }
        }
    }
    None
}

fn reg_list_subkeys(key: &str) -> Vec<String> {
    let Some(out) = run_reg_query(&["query", key]) else {
        return Vec::new();
    };
    let prefix = key.to_ascii_lowercase();
    out.lines()
        .map(|l| l.trim())
        .filter(|l| {
            let low = l.to_ascii_lowercase();
            low.starts_with(&prefix) && low.len() > prefix.len()
        })
        .map(|l| l.to_string())
        .collect()
}

fn prettify_epic_folder_name(raw: &str) -> String {
    match raw.to_ascii_lowercase().as_str() {
        "gtav" => "Grand Theft Auto V".to_string(),
        "rocketleague" => "Rocket League".to_string(),
        "fallguys" => "Fall Guys".to_string(),
        _ => {
            // Insère un espace avant les majuscules internes (ex. "AlanWake2" -> "Alan Wake 2")
            let mut out = String::with_capacity(raw.len() + 4);
            let chars: Vec<char> = raw.chars().collect();
            for (i, &c) in chars.iter().enumerate() {
                if i > 0 {
                    let prev = chars[i - 1];
                    if (c.is_uppercase() && prev.is_lowercase())
                        || (c.is_ascii_digit() && prev.is_alphabetic())
                    {
                        out.push(' ');
                    }
                }
                out.push(c);
            }
            out.trim().to_string()
        }
    }
}

fn scan_subdirs_as_source(
    root: &Path,
    source: &str,
    app: Option<&AppHandle>,
    progress_label_prefix: Option<&str>,
) -> Vec<DetectedGame> {
    if !root.exists() || !root.is_dir() {
        return Vec::new();
    }
    let Ok(entries) = std::fs::read_dir(root) else {
        return Vec::new();
    };

    let subdirs: Vec<(PathBuf, String)> = entries
        .flatten()
        .filter_map(|entry| {
            let subdir = entry.path();
            if !subdir.is_dir() {
                return None;
            }
            let folder_name = subdir.file_name().and_then(|n| n.to_str())?.to_string();
            if folder_name.starts_with('.') || folder_name.starts_with('_') {
                return None;
            }
            let low = folder_name.to_ascii_lowercase();
            if source == "riot" && low == "riot client" {
                return None;
            }
            if source == "epic"
                && (EPIC_EXCLUDED_FOLDERS.iter().any(|ex| low == *ex) || low.starts_with("ue_"))
            {
                return None;
            }
            Some((subdir, folder_name))
        })
        .collect();

    let total = subdirs.len();
    let mut detected = Vec::new();

    for (idx, (subdir, folder_name)) in subdirs.into_iter().enumerate() {
        let display_title = if source == "epic" {
            prettify_epic_folder_name(&folder_name)
        } else {
            folder_name
        };

        if let Some(prefix) = progress_label_prefix {
            emit_scan_progress(
                app,
                idx,
                total.max(1),
                format!("{prefix} — {display_title}"),
                detected.len(),
            );
        }

        if let Some((exe_path, disk_size_bytes)) = find_main_exe_in_dir(&subdir) {
            detected.push(DetectedGame {
                title: display_title,
                install_path: subdir.to_string_lossy().to_string(),
                exe_path: exe_path.to_string_lossy().to_string(),
                disk_size_bytes,
                source: Some(source.to_string()),
                steam_app_id: None,
                launch_uri: None,
            });
        }
    }

    if let Some(prefix) = progress_label_prefix {
        emit_scan_progress(app, total.max(1), total.max(1), prefix, detected.len());
    }

    detected
}

#[cfg(test)]
pub fn scan_directory_sync(root: &Path) -> Result<Vec<DetectedGame>, String> {
    scan_directory_with_progress(root, None)
}

fn scan_directory_with_progress(
    root: &Path,
    app: Option<&AppHandle>,
) -> Result<Vec<DetectedGame>, String> {
    if !root.exists() || !root.is_dir() {
        return Err(format!("Dossier introuvable: {}", root.display()));
    }

    let label = root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Dossier");
    let mut detected = scan_subdirs_as_source(root, "local", app, Some(label));
    detected.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    Ok(detected)
}

fn extract_vdf_value(line: &str, key: &str) -> Option<String> {
    let trimmed = line.trim();
    let needle = format!("\"{}\"", key);
    if !trimmed.to_ascii_lowercase().starts_with(&needle.to_ascii_lowercase()) {
        return None;
    }
    let rest = trimmed[needle.len()..].trim();
    if !rest.starts_with('"') {
        return None;
    }
    let after_first = &rest[1..];
    let end = after_first.find('"')?;
    Some(after_first[..end].replace("\\\\", "\\"))
}

fn scan_steam_games() -> Vec<DetectedGame> {
    let mut candidate_steam_dirs: Vec<PathBuf> = Vec::new();
    if let Some(p) = reg_get_value(r"HKCU\Software\Valve\Steam", "SteamPath") {
        candidate_steam_dirs.push(PathBuf::from(p.replace('/', "\\")));
    }
    if let Some(p) = reg_get_value(r"HKLM\SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath") {
        candidate_steam_dirs.push(PathBuf::from(p));
    }
    for drive in mounted_drive_roots() {
        candidate_steam_dirs.push(drive.join(r"Program Files (x86)\Steam"));
        candidate_steam_dirs.push(drive.join(r"Program Files\Steam"));
        candidate_steam_dirs.push(drive.join("Steam"));
        candidate_steam_dirs.push(drive.join("SteamLibrary"));
    }

    let mut library_roots: Vec<PathBuf> = Vec::new();
    let mut seen_roots: HashSet<String> = HashSet::new();

    for dir in &candidate_steam_dirs {
        if dir.exists() {
            let key = dir.to_string_lossy().to_ascii_lowercase();
            if seen_roots.insert(key) {
                library_roots.push(dir.clone());
            }
            let vdf_path = dir.join("steamapps").join("libraryfolders.vdf");
            if let Ok(content) = std::fs::read_to_string(&vdf_path) {
                for line in content.lines() {
                    if let Some(path_str) = extract_vdf_value(line, "path") {
                        let p = PathBuf::from(&path_str);
                        if p.exists() {
                            let k = p.to_string_lossy().to_ascii_lowercase();
                            if seen_roots.insert(k) {
                                library_roots.push(p);
                            }
                        }
                    }
                }
            }
        }
    }

    let mut results = Vec::new();
    let mut seen_app_ids: HashSet<u32> = HashSet::new();

    for root in library_roots {
        let steamapps = root.join("steamapps");
        let Ok(entries) = std::fs::read_dir(&steamapps) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if !fname.starts_with("appmanifest_") || !fname.ends_with(".acf") {
                continue;
            }
            let Ok(content) = std::fs::read_to_string(&path) else {
                continue;
            };

            let mut app_id: Option<u32> = None;
            let mut name: Option<String> = None;
            let mut install_dir: Option<String> = None;
            let mut size_on_disk: u64 = 0;

            for line in content.lines() {
                if app_id.is_none() {
                    if let Some(v) = extract_vdf_value(line, "appid") {
                        app_id = v.parse::<u32>().ok();
                    }
                }
                if name.is_none() {
                    if let Some(v) = extract_vdf_value(line, "name") {
                        name = Some(v);
                    }
                }
                if install_dir.is_none() {
                    if let Some(v) = extract_vdf_value(line, "installdir") {
                        install_dir = Some(v);
                    }
                }
                if size_on_disk == 0 {
                    if let Some(v) = extract_vdf_value(line, "SizeOnDisk") {
                        size_on_disk = v.parse::<u64>().unwrap_or(0);
                    }
                }
            }

            let (Some(aid), Some(title), Some(idir)) = (app_id, name, install_dir) else {
                continue;
            };
            if aid == 228980
                || title.to_ascii_lowercase().starts_with("proton ")
                || title.to_ascii_lowercase().starts_with("steam linux runtime")
                || !seen_app_ids.insert(aid)
            {
                continue;
            }

            let full_dir = steamapps.join("common").join(&idir);
            if !full_dir.exists() {
                continue;
            }

            let (exe_path, computed_size) = find_main_exe_in_dir(&full_dir)
                .map(|(e, s)| (e.to_string_lossy().to_string(), s))
                .unwrap_or_else(|| (full_dir.to_string_lossy().to_string(), 0));

            results.push(DetectedGame {
                title,
                install_path: full_dir.to_string_lossy().to_string(),
                exe_path,
                disk_size_bytes: if size_on_disk > 0 {
                    size_on_disk
                } else {
                    computed_size
                },
                source: Some("steam".to_string()),
                steam_app_id: Some(aid),
                launch_uri: Some(format!("steam://rungameid/{aid}")),
            });
        }
    }

    results
}

fn scan_epic_manifests_dir(manifests_dir: &Path) -> Vec<DetectedGame> {
    let mut results = Vec::new();
    let Ok(entries) = std::fs::read_dir(manifests_dir) else {
        return results;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("item") {
            continue;
        }
        let Ok(content) = std::fs::read_to_string(&path) else {
            continue;
        };
        let Ok(json) = serde_json::from_str::<serde_json::Value>(&content) else {
            continue;
        };
        if json
            .get("bIsIncompleteInstall")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            continue;
        }
        let Some(title) = json.get("DisplayName").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(install_loc) = json.get("InstallLocation").and_then(|v| v.as_str()) else {
            continue;
        };
        let install_path = PathBuf::from(install_loc);
        if !install_path.exists() {
            continue;
        }
        let launch_exe = json
            .get("LaunchExecutable")
            .and_then(|v| v.as_str())
            .map(|rel| install_path.join(rel))
            .filter(|p| p.exists());

        let exe_path = match launch_exe {
            Some(p) => p.to_string_lossy().to_string(),
            None => find_main_exe_in_dir(&install_path)
                .map(|(p, _)| p.to_string_lossy().to_string())
                .unwrap_or_else(|| install_loc.to_string()),
        };
        let disk_size_bytes = json
            .get("InstallSize")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);

        let app_name = json
            .get("MainGameAppName")
            .or_else(|| json.get("AppName"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty());
        let ns = json.get("CatalogNamespace").and_then(|v| v.as_str());
        let item_id = json.get("CatalogItemId").and_then(|v| v.as_str());
        let launch_uri = app_name.map(|app| match (ns, item_id) {
            (Some(n), Some(i)) if !n.is_empty() && !i.is_empty() => {
                format!("com.epicgames.launcher://apps/{n}:{i}:{app}?action=launch&silent=true")
            }
            _ => format!("com.epicgames.launcher://apps/{app}?action=launch&silent=true"),
        });

        results.push(DetectedGame {
            title: title.to_string(),
            install_path: install_loc.to_string(),
            exe_path,
            disk_size_bytes,
            source: Some("epic".to_string()),
            steam_app_id: None,
            launch_uri,
        });
    }
    results
}

fn load_egl_v2_titles() -> std::collections::HashMap<String, String> {
    let mut map = std::collections::HashMap::new();
    let Ok(local_app_data) = std::env::var("LOCALAPPDATA") else {
        return map;
    };
    let catalog_path = PathBuf::from(local_app_data)
        .join("com.epicgames.eglv2")
        .join("cache")
        .join("prod")
        .join("catalog-cache.json");
    let Ok(raw) = std::fs::read_to_string(&catalog_path) else {
        return map;
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return map;
    };
    if let Some(items) = val.get("items").and_then(|v| v.as_object()) {
        for entry in items.values() {
            if let Some(item) = entry.get("item") {
                if let (Some(id), Some(title)) = (
                    item.get("id").and_then(|v| v.as_str()),
                    item.get("title").and_then(|v| v.as_str()),
                ) {
                    if !title.trim().is_empty() {
                        map.insert(id.to_string(), title.trim().to_string());
                    }
                }
            }
        }
    }
    map
}

fn scan_epic_v2_installations() -> Vec<DetectedGame> {
    let mut results = Vec::new();
    let Ok(local_app_data) = std::env::var("LOCALAPPDATA") else {
        return results;
    };
    let jsonl_path = PathBuf::from(local_app_data)
        .join("com.epicgames.eglv2")
        .join("installations.jsonl");
    let Ok(content) = std::fs::read_to_string(&jsonl_path) else {
        return results;
    };
    let titles = load_egl_v2_titles();
    for entry in crate::launcher::parse_egl_v2_installations_jsonl(&content) {
        let install_path = PathBuf::from(&entry.install_dir);
        if !install_path.exists() || !install_path.is_dir() {
            continue;
        }
        let raw_name = install_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Epic Game");
        let low = raw_name.to_ascii_lowercase();
        if EPIC_EXCLUDED_FOLDERS.iter().any(|ex| low == *ex) || low.starts_with("ue_") {
            continue;
        }
        let title = entry
            .item_id
            .as_ref()
            .and_then(|id| titles.get(id))
            .cloned()
            .unwrap_or_else(|| prettify_epic_folder_name(raw_name));

        let manifest_exe = entry
            .launch_executable
            .as_deref()
            .map(|rel| install_path.join(rel))
            .filter(|p| p.is_file());

        let (exe_path, disk_size_bytes) = match manifest_exe {
            Some(p) => {
                let sz = find_main_exe_in_dir(&install_path)
                    .map(|(_, s)| s)
                    .unwrap_or(0);
                (p.to_string_lossy().to_string(), sz)
            }
            None => match find_main_exe_in_dir(&install_path) {
                Some((e, s)) => (e.to_string_lossy().to_string(), s),
                None => (entry.install_dir.clone(), 0),
            },
        };

        results.push(DetectedGame {
            title,
            install_path: entry.install_dir.clone(),
            exe_path,
            disk_size_bytes,
            source: Some("epic".to_string()),
            steam_app_id: None,
            launch_uri: Some(entry.build_launch_uri()),
        });
    }
    results
}

fn scan_epic_games(app: Option<&AppHandle>) -> Vec<DetectedGame> {
    let mut results = Vec::new();
    let program_data = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());

    // 0. Epic Games Launcher v2 (%LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl)
    results.extend(scan_epic_v2_installations());

    // 1. Manifests .item (ProgramData + registre Epic)
    let mut manifest_dirs: Vec<PathBuf> = vec![PathBuf::from(&program_data)
        .join("Epic")
        .join("EpicGamesLauncher")
        .join("Data")
        .join("Manifests")];

    if let Some(app_data) = reg_get_value(
        r"HKLM\SOFTWARE\WOW6432Node\Epic Games\EpicGamesLauncher",
        "AppDataPath",
    ) {
        manifest_dirs.push(PathBuf::from(app_data.replace('/', "\\")).join("Manifests"));
    }
    if let Some(meta_dir) = reg_get_value(r"HKCU\Software\Epic Games\EOS", "ModSdkMetadataDir") {
        manifest_dirs.push(PathBuf::from(meta_dir.replace('/', "\\")));
    }

    let mut seen_manifest_dirs: HashSet<String> = HashSet::new();
    for dir in manifest_dirs {
        let key = dir.to_string_lossy().to_ascii_lowercase();
        if seen_manifest_dirs.insert(key) && dir.exists() {
            results.extend(scan_epic_manifests_dir(&dir));
        }
    }

    // 2. LauncherInstalled.dat
    let installed_dat = PathBuf::from(&program_data)
        .join("Epic")
        .join("UnrealEngineLauncher")
        .join("LauncherInstalled.dat");
    if let Ok(content) = std::fs::read_to_string(&installed_dat) {
        if let Ok(json) = serde_json::from_str::<serde_json::Value>(&content) {
            if let Some(list) = json.get("InstallationList").and_then(|v| v.as_array()) {
                for item in list {
                    let Some(loc) = item.get("InstallLocation").and_then(|v| v.as_str()) else {
                        continue;
                    };
                    let install_path = PathBuf::from(loc);
                    if !install_path.exists() || !install_path.is_dir() {
                        continue;
                    }
                    let raw_name = install_path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("Epic Game");
                    let low = raw_name.to_ascii_lowercase();
                    if EPIC_EXCLUDED_FOLDERS.iter().any(|ex| low == *ex) || low.starts_with("ue_")
                    {
                        continue;
                    }
                    if let Some((exe, size)) = find_main_exe_in_dir(&install_path) {
                        let app_name = item.get("AppName").and_then(|v| v.as_str());
                        let ns = item.get("NamespaceId").and_then(|v| v.as_str());
                        let item_id = item.get("ItemId").and_then(|v| v.as_str());
                        let launch_uri = app_name.map(|app| match (ns, item_id) {
                            (Some(n), Some(i)) if !n.is_empty() && !i.is_empty() => format!(
                                "com.epicgames.launcher://apps/{n}:{i}:{app}?action=launch&silent=true"
                            ),
                            _ => format!(
                                "com.epicgames.launcher://apps/{app}?action=launch&silent=true"
                            ),
                        });
                        results.push(DetectedGame {
                            title: prettify_epic_folder_name(raw_name),
                            install_path: loc.to_string(),
                            exe_path: exe.to_string_lossy().to_string(),
                            disk_size_bytes: size,
                            source: Some("epic".to_string()),
                            steam_app_id: None,
                            launch_uri,
                        });
                    }
                }
            }
        }
    }

    // 3. Scan multi-disques C:..Z: des dossiers Epic Games
    let epic_rel_paths = [
        "Epic Games",
        r"Program Files\Epic Games",
        r"Program Files (x86)\Epic Games",
        r"Games\Epic Games",
    ];
    for drive in mounted_drive_roots() {
        for rel in &epic_rel_paths {
            let root = drive.join(rel);
            if root.exists() && root.is_dir() {
                results.extend(scan_subdirs_as_source(
                    &root,
                    "epic",
                    app,
                    app.map(|_| "Epic Games"),
                ));
            }
        }
    }

    results
}

fn scan_drives_common_roots(rel_paths: &[&str], source: &str) -> Vec<DetectedGame> {
    let mut results = Vec::new();
    for drive in mounted_drive_roots() {
        for rel in rel_paths {
            let p = drive.join(rel);
            if p.exists() && p.is_dir() {
                results.extend(scan_subdirs_as_source(&p, source, None, None));
            }
        }
    }
    results
}

fn scan_gog_games() -> Vec<DetectedGame> {
    let mut results = Vec::new();

    for subkey in reg_list_subkeys(r"HKLM\SOFTWARE\WOW6432Node\GOG.com\Games") {
        let Some(install_loc) = reg_get_value(&subkey, "path") else {
            continue;
        };
        let install_path = PathBuf::from(&install_loc);
        if !install_path.exists() {
            continue;
        }
        let title = reg_get_value(&subkey, "gameName")
            .or_else(|| {
                install_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|s| s.to_string())
            })
            .unwrap_or_else(|| "GOG Game".to_string());

        let reg_exe = reg_get_value(&subkey, "exe")
            .map(PathBuf::from)
            .filter(|p| p.exists());
        let (exe_path, disk_size_bytes) = match reg_exe {
            Some(p) => {
                let sz = find_main_exe_in_dir(&install_path)
                    .map(|(_, s)| s)
                    .unwrap_or(0);
                (p.to_string_lossy().to_string(), sz)
            }
            None => match find_main_exe_in_dir(&install_path) {
                Some((e, s)) => (e.to_string_lossy().to_string(), s),
                None => continue,
            },
        };

        results.push(DetectedGame {
            title,
            install_path: install_loc,
            exe_path,
            disk_size_bytes,
            source: Some("gog".to_string()),
            steam_app_id: None,
            launch_uri: None,
        });
    }

    results.extend(scan_drives_common_roots(
        &[
            r"Program Files (x86)\GOG Galaxy\Games",
            r"GOG Games",
            r"Games\GOG Games",
        ],
        "gog",
    ));
    results
}

fn scan_riot_games() -> Vec<DetectedGame> {
    let mut results = Vec::new();
    let program_data = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
    let metadata_dir = PathBuf::from(program_data)
        .join("Riot Games")
        .join("Metadata");

    if metadata_dir.exists() {
        for entry in WalkDir::new(&metadata_dir).max_depth(3).into_iter().flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) != Some("yaml") {
                continue;
            }
            let Ok(content) = std::fs::read_to_string(p) else {
                continue;
            };
            let mut lines = content.lines();
            while let Some(line) = lines.next() {
                let trimmed = line.trim();
                if let Some(rest) = trimmed.strip_prefix("product_install_full_path:") {
                    let raw_val = {
                        let t = rest.trim();
                        if !t.is_empty() {
                            t.to_string()
                        } else {
                            lines.next().unwrap_or("").trim().to_string()
                        }
                    };
                    let clean = raw_val.trim().trim_matches('"').trim_matches('\'');
                    let dir = PathBuf::from(clean);
                    if dir.exists() && dir.is_dir() {
                        let title = dir
                            .file_name()
                            .and_then(|n| n.to_str())
                            .map(|s| {
                                if s.eq_ignore_ascii_case("live") {
                                    dir.parent()
                                        .and_then(|pp| pp.file_name())
                                        .and_then(|n| n.to_str())
                                        .unwrap_or(s)
                                        .to_string()
                                } else {
                                    s.to_string()
                                }
                            })
                            .unwrap_or_else(|| "Riot Game".to_string());
                        if let Some((exe, size)) = find_main_exe_in_dir(&dir) {
                            results.push(DetectedGame {
                                title,
                                install_path: dir.to_string_lossy().to_string(),
                                exe_path: exe.to_string_lossy().to_string(),
                                disk_size_bytes: size,
                                source: Some("riot".to_string()),
                                steam_app_id: None,
                                launch_uri: None,
                            });
                        }
                    }
                }
            }
        }
    }

    results.extend(scan_drives_common_roots(&["Riot Games", r"Games\Riot Games"], "riot"));
    results
}

fn scan_ubisoft_games() -> Vec<DetectedGame> {
    let mut results = Vec::new();

    for subkey in reg_list_subkeys(r"HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs") {
        let Some(install_loc) = reg_get_value(&subkey, "InstallDir") else {
            continue;
        };
        let install_path = PathBuf::from(install_loc.replace('/', "\\"));
        if !install_path.exists() {
            continue;
        }
        let title = install_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Ubisoft Game")
            .to_string();

        if let Some((exe, size)) = find_main_exe_in_dir(&install_path) {
            results.push(DetectedGame {
                title,
                install_path: install_path.to_string_lossy().to_string(),
                exe_path: exe.to_string_lossy().to_string(),
                disk_size_bytes: size,
                source: Some("ubisoft".to_string()),
                steam_app_id: None,
                launch_uri: None,
            });
        }
    }

    results.extend(scan_drives_common_roots(
        &[
            r"Program Files (x86)\Ubisoft\Ubisoft Game Launcher\games",
            r"Ubisoft\Ubisoft Game Launcher\games",
            "Ubisoft Games",
            r"Games\Ubisoft Games",
        ],
        "ubisoft",
    ));
    results
}

fn scan_ea_games() -> Vec<DetectedGame> {
    let mut results = Vec::new();

    for root_key in [r"HKLM\SOFTWARE\WOW6432Node\EA Games", r"HKLM\SOFTWARE\EA Games"] {
        for subkey in reg_list_subkeys(root_key) {
            let Some(install_loc) = reg_get_value(&subkey, "Install Dir") else {
                continue;
            };
            let install_path = PathBuf::from(&install_loc);
            if !install_path.exists() {
                continue;
            }
            let title = reg_get_value(&subkey, "DisplayName")
                .or_else(|| {
                    install_path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(|s| s.to_string())
                })
                .unwrap_or_else(|| "EA Game".to_string());

            if let Some((exe, size)) = find_main_exe_in_dir(&install_path) {
                results.push(DetectedGame {
                    title,
                    install_path: install_path.to_string_lossy().to_string(),
                    exe_path: exe.to_string_lossy().to_string(),
                    disk_size_bytes: size,
                    source: Some("ea".to_string()),
                    steam_app_id: None,
                    launch_uri: None,
                });
            }
        }
    }

    results.extend(scan_drives_common_roots(
        &[
            r"Program Files\EA Games",
            r"Program Files (x86)\Origin Games",
            "EA Games",
            "Origin Games",
            r"Games\EA Games",
        ],
        "ea",
    ));
    results
}

fn dedup_and_sort(mut detected: Vec<DetectedGame>) -> Vec<DetectedGame> {
    let mut seen_paths: HashSet<String> = HashSet::new();
    let mut seen_exes: HashSet<String> = HashSet::new();
    detected.retain(|g| {
        let p = g.install_path.trim_end_matches(['\\', '/']).to_ascii_lowercase();
        let e = g.exe_path.to_ascii_lowercase();
        seen_paths.insert(p) && seen_exes.insert(e)
    });
    detected.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    detected
}

pub fn scan_launcher_sync(launcher: &str, app: Option<&AppHandle>) -> Vec<DetectedGame> {
    let targets: Vec<(&str, &str)> = match launcher.to_ascii_lowercase().as_str() {
        "steam" => vec![("steam", "Steam")],
        "epic" => vec![("epic", "Epic Games")],
        "gog" => vec![("gog", "GOG")],
        "riot" => vec![("riot", "Riot Games")],
        "ubisoft" => vec![("ubisoft", "Ubisoft Connect")],
        "ea" => vec![("ea", "EA App")],
        _ => vec![
            ("steam", "Steam"),
            ("epic", "Epic Games"),
            ("gog", "GOG"),
            ("riot", "Riot Games"),
            ("ubisoft", "Ubisoft Connect"),
            ("ea", "EA App"),
        ],
    };

    let total = targets.len();
    let mut detected = Vec::new();

    let single_target = total == 1;
    for (idx, (id, display)) in targets.into_iter().enumerate() {
        emit_scan_progress(app, idx, total, format!("Scan {display}…"), detected.len());
        let batch = match id {
            "steam" => scan_steam_games(),
            "epic" => scan_epic_games(if single_target { app } else { None }),
            "gog" => scan_gog_games(),
            "riot" => scan_riot_games(),
            "ubisoft" => scan_ubisoft_games(),
            "ea" => scan_ea_games(),
            _ => Vec::new(),
        };
        detected.extend(batch);
        emit_scan_progress(app, idx + 1, total, display, detected.len());
    }

    dedup_and_sort(detected)
}

#[tauri::command]
pub async fn scan_games_folder(
    folder_path: String,
    app: AppHandle,
) -> Result<Vec<DetectedGame>, String> {
    let root = PathBuf::from(folder_path.trim());
    tokio::task::spawn_blocking(move || scan_directory_with_progress(&root, Some(&app)))
        .await
        .map_err(|e| format!("Erreur thread scanner: {e}"))?
}

#[tauri::command]
pub async fn scan_launcher_games(
    launcher: String,
    app: AppHandle,
) -> Result<Vec<DetectedGame>, String> {
    tokio::task::spawn_blocking(move || scan_launcher_sync(&launcher, Some(&app)))
        .await
        .map_err(|e| format!("Erreur thread scanner launcher: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn scans_valid_game_exes_and_skips_uninstallers_and_redist() {
        let base = std::env::temp_dir().join(format!("gmcl_scan_test_{}", uuid::Uuid::new_v4()));
        let game_dir = base.join("Hollow Knight");
        let redist_dir = game_dir.join("_CommonRedist");
        fs::create_dir_all(&redist_dir).unwrap();
        fs::write(game_dir.join("unins000.exe"), vec![0u8; 4096]).unwrap();
        fs::write(game_dir.join("UnityCrashHandler64.exe"), vec![0u8; 8192]).unwrap();
        fs::write(redist_dir.join("huge_tool.exe"), vec![0u8; 65536]).unwrap();
        fs::write(game_dir.join("hollow_knight.exe"), vec![0u8; 2048]).unwrap();

        let found = scan_directory_sync(&base).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].title, "Hollow Knight");
        assert!(found[0].exe_path.ends_with("hollow_knight.exe"));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn prefers_unreal_shipping_over_stub_and_crash_reporter() {
        let base = std::env::temp_dir().join(format!("gmcl_ue_test_{}", uuid::Uuid::new_v4()));
        let game_dir = base.join("Clair Obscur");
        let bin_dir = game_dir.join("Sandfall").join("Binaries").join("Win64");
        fs::create_dir_all(&bin_dir).unwrap();
        fs::write(game_dir.join("GameLauncher.exe"), vec![0u8; 4096]).unwrap();
        fs::write(bin_dir.join("CrashReportClient.exe"), vec![0u8; 200_000]).unwrap();
        fs::write(bin_dir.join("UnrealCEFSubProcess.exe"), vec![0u8; 200_000]).unwrap();
        fs::write(
            bin_dir.join("Sandfall-Win64-Shipping.exe"),
            vec![0u8; 50_000],
        )
        .unwrap();

        let (exe, _) = find_main_exe_in_dir(&game_dir).unwrap();
        assert!(exe.ends_with("Sandfall-Win64-Shipping.exe"));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn prettifies_epic_folder_names() {
        assert_eq!(prettify_epic_folder_name("GTAV"), "Grand Theft Auto V");
        assert_eq!(prettify_epic_folder_name("rocketleague"), "Rocket League");
        assert_eq!(prettify_epic_folder_name("FallGuys"), "Fall Guys");
        assert_eq!(prettify_epic_folder_name("AlanWake2"), "Alan Wake 2");
    }
}
