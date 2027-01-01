use crate::db::DbState;
use crate::scanner::find_main_exe_in_dir;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::process::Command;
use tokio::sync::oneshot;
use walkdir::WalkDir;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Exécutables utilitaires / launchers à ignorer lors du suivi par dossier.
const TRACKING_IGNORED_EXES: &[&str] = &[
    "steam.exe",
    "steamwebhelper.exe",
    "steamservice.exe",
    "gameoverlayui.exe",
    "epicgameslauncher.exe",
    "epicwebhelper.exe",
    "eosoverlayrenderer-win64-shipping.exe",
    "riotclientservices.exe",
    "riotclientux.exe",
    "riotclientuxrender.exe",
    "riotclientcrashhandler.exe",
    "vanguardtray.exe",
    "vgtray.exe",
    "vgc.exe",
    "ubisoftconnect.exe",
    "upc.exe",
    "eadesktop.exe",
    "eabackgroundservice.exe",
    "crashpad_handler.exe",
    "crashreportclient.exe",
    "unitycrashhandler64.exe",
    "unitycrashhandler32.exe",
    "easyanticheat_eos_setup.exe",
    "easyanticheat_setup.exe",
    "beservice.exe",
    "vconsole2.exe",
    "studiomdl.exe",
    "unins000.exe",
];

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LaunchGameRequest {
    pub game_id: String,
    #[serde(default)]
    pub exe_path: Option<String>,
    #[serde(default)]
    pub install_path: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub steam_app_id: Option<u32>,
    #[serde(default)]
    pub launch_uri: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
}

#[derive(Debug, Clone)]
struct RiotLaunchInfo {
    riot_client_exe: PathBuf,
    product: String,
    patchline: String,
    install_dir: Option<PathBuf>,
    tracked_process_names: Vec<String>,
}

#[derive(Debug, Clone)]
struct UriLaunchInfo {
    uri: String,
    fallback_exe: Option<(PathBuf, Vec<String>)>,
    install_dir: Option<PathBuf>,
    tracked_process_names: Vec<String>,
    label: String,
}

#[derive(Debug, Clone)]
enum LaunchPlan {
    Uri(UriLaunchInfo),
    Riot(RiotLaunchInfo),
    Direct {
        exe_path: PathBuf,
        install_dir: Option<PathBuf>,
        tracked_process_names: Vec<String>,
    },
}

fn normalize_path_key(p: &str) -> String {
    p.trim()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_ascii_lowercase()
}

fn is_ignored_tracking_exe(name: &str) -> bool {
    let low = name.to_ascii_lowercase();
    TRACKING_IGNORED_EXES.iter().any(|ex| low == *ex)
}

fn push_unique_name(names: &mut Vec<String>, candidate: &str) {
    let trimmed = candidate.trim();
    if trimmed.is_empty() || is_ignored_tracking_exe(trimmed) {
        return;
    }
    if !names.iter().any(|n| n.eq_ignore_ascii_case(trimmed)) {
        names.push(trimmed.to_string());
    }
}

fn add_exe_filename(names: &mut Vec<String>, path: Option<&Path>) {
    if let Some(file_name) = path.and_then(|p| p.file_name()).and_then(|n| n.to_str()) {
        push_unique_name(names, file_name);
    }
}

// ---------------------------------------------------------------------------
// Win32 Native FFI: ShellExecuteW + Toolhelp32 / QueryFullProcessImageNameW
// ---------------------------------------------------------------------------

#[cfg(windows)]
mod win32 {
    use super::{is_ignored_tracking_exe, normalize_path_key};
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    const SW_SHOWNORMAL: i32 = 1;
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const INVALID_HANDLE_VALUE: *mut c_void = (-1isize) as *mut c_void;

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut c_void,
            lp_operation: *const u16,
            lp_file: *const u16,
            lp_parameters: *const u16,
            lp_directory: *const u16,
            n_show_cmd: i32,
        ) -> isize;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut c_void;
        fn Process32FirstW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(
            dw_desired_access: u32,
            b_inherit_handle: i32,
            dw_process_id: u32,
        ) -> *mut c_void;
        fn QueryFullProcessImageNameW(
            h_process: *mut c_void,
            dw_flags: u32,
            lp_exe_name: *mut u16,
            lpdw_size: *mut u32,
        ) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    pub fn shell_execute_open(
        target: &str,
        params: Option<&str>,
        work_dir: Option<&str>,
    ) -> Result<(), (isize, String)> {
        let op_w = to_wide("open");
        let file_w = to_wide(target);
        let params_w = params.map(to_wide);
        let dir_w = work_dir.map(to_wide);

        let code = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                op_w.as_ptr(),
                file_w.as_ptr(),
                params_w.as_ref().map_or(std::ptr::null(), |v| v.as_ptr()),
                dir_w.as_ref().map_or(std::ptr::null(), |v| v.as_ptr()),
                SW_SHOWNORMAL,
            )
        };

        if code > 32 {
            Ok(())
        } else {
            let reason = match code {
                2 => "Fichier ou cible introuvable",
                3 => "Chemin introuvable",
                5 => "Accès refusé",
                27 | 31 => "Protocole ou launcher non installé/associé sur Windows",
                _ => "Erreur ShellExecuteW",
            };
            Err((code, format!("{reason} (code {code}) pour {target}")))
        }
    }

    fn query_process_image_path(pid: u32) -> Option<String> {
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if handle.is_null() {
            return None;
        }
        let mut buf = vec![0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = unsafe { QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len) };
        unsafe { CloseHandle(handle) };
        if ok == 0 || len == 0 {
            return None;
        }
        Some(String::from_utf16_lossy(&buf[..len as usize]))
    }

    /// Retourne les PIDs des processus actifs correspondant au dossier d'installation
    /// (mode Playnite Folder Tracking) ou à la liste de noms d'exécutables suivis.
    pub fn find_matching_pids(install_dir: Option<&Path>, tracked_names: &[String]) -> Vec<u32> {
        let dir_prefix = install_dir
            .map(|p| normalize_path_key(&p.to_string_lossy()))
            .filter(|s| !s.is_empty())
            .map(|s| format!("{s}/"));

        if dir_prefix.is_none() && tracked_names.is_empty() {
            return Vec::new();
        }

        let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snapshot.is_null() || snapshot == INVALID_HANDLE_VALUE {
            return Vec::new();
        }

        let mut pids = Vec::new();
        let mut entry = ProcessEntry32W {
            dw_size: std::mem::size_of::<ProcessEntry32W>() as u32,
            cnt_usage: 0,
            th32_process_id: 0,
            th32_default_heap_id: 0,
            th32_module_id: 0,
            cnt_threads: 0,
            th32_parent_process_id: 0,
            pc_pri_class_base: 0,
            dw_flags: 0,
            sz_exe_file: [0; 260],
        };

        let mut ok = unsafe { Process32FirstW(snapshot, &mut entry) };
        while ok != 0 {
            let nul_pos = entry
                .sz_exe_file
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(entry.sz_exe_file.len());
            let exe_name = String::from_utf16_lossy(&entry.sz_exe_file[..nul_pos]);

            if entry.th32_process_id > 4 && !is_ignored_tracking_exe(&exe_name) {
                let name_matched = tracked_names
                    .iter()
                    .any(|n| n.eq_ignore_ascii_case(&exe_name));

                if name_matched {
                    pids.push(entry.th32_process_id);
                } else if let Some(ref prefix) = dir_prefix {
                    if let Some(full_path) = query_process_image_path(entry.th32_process_id) {
                        let norm = normalize_path_key(&full_path);
                        if norm.starts_with(prefix) {
                            pids.push(entry.th32_process_id);
                        }
                    }
                }
            }

            ok = unsafe { Process32NextW(snapshot, &mut entry) };
        }

        unsafe { CloseHandle(snapshot) };
        pids
    }
}

#[cfg(windows)]
fn reg_get_value(key: &str, value_name: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    let output = std::process::Command::new("reg")
        .args(["query", key, "/v", value_name])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let out = String::from_utf8_lossy(&output.stdout);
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

#[cfg(not(windows))]
fn reg_get_value(_key: &str, _value_name: &str) -> Option<String> {
    None
}

#[cfg(windows)]
fn reg_list_subkeys(key: &str) -> Vec<String> {
    use std::os::windows::process::CommandExt;
    let Ok(output) = std::process::Command::new("reg")
        .args(["query", key])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::trim)
        .filter(|l| l.starts_with("HKEY_"))
        .map(|l| l.to_string())
        .collect()
}

#[cfg(not(windows))]
fn reg_list_subkeys(_key: &str) -> Vec<String> {
    Vec::new()
}

// ---------------------------------------------------------------------------
// Store Resolvers: Steam, Epic (EGL v2 + Legacy v1), Riot, Ubisoft
// ---------------------------------------------------------------------------

fn find_steam_exe() -> Option<PathBuf> {
    if let Some(p) = reg_get_value(r"HKCU\Software\Valve\Steam", "SteamExe") {
        let pb = PathBuf::from(p.replace('/', "\\"));
        if pb.is_file() {
            return Some(pb);
        }
    }
    if let Some(p) = reg_get_value(r"HKCU\Software\Valve\Steam", "SteamPath") {
        let pb = PathBuf::from(p.replace('/', "\\")).join("steam.exe");
        if pb.is_file() {
            return Some(pb);
        }
    }
    let fallback = PathBuf::from(r"C:\Program Files (x86)\Steam\steam.exe");
    if fallback.is_file() {
        return Some(fallback);
    }
    None
}

fn resolve_steam_launch(
    req: &LaunchGameRequest,
    install_dir: Option<&Path>,
    exe_path: Option<&Path>,
) -> Option<UriLaunchInfo> {
    let source = req.source.as_deref().unwrap_or("").to_ascii_lowercase();
    if source != "steam" {
        return None;
    }

    let app_id = req
        .steam_app_id
        .filter(|&id| id > 0)
        .or_else(|| {
            req.game_id
                .strip_prefix("steam-")
                .and_then(|s| s.parse::<u32>().ok())
                .filter(|&id| id > 0)
        })?;

    let mut tracked_names = Vec::new();
    add_exe_filename(&mut tracked_names, exe_path);

    let fallback_exe = find_steam_exe().map(|steam_exe| {
        (
            steam_exe,
            vec!["-applaunch".to_string(), app_id.to_string()],
        )
    });

    Some(UriLaunchInfo {
        uri: format!("steam://rungameid/{app_id}"),
        fallback_exe,
        install_dir: install_dir.map(Path::to_path_buf),
        tracked_process_names: tracked_names,
        label: format!("Steam (AppID {app_id})"),
    })
}

#[derive(Debug, Clone)]
pub struct EpicManifestEntry {
    pub install_dir: String,
    pub namespace: Option<String>,
    pub item_id: Option<String>,
    pub app_name: String,
    pub launch_executable: Option<String>,
}

impl EpicManifestEntry {
    pub fn build_launch_uri(&self) -> String {
        match (&self.namespace, &self.item_id) {
            (Some(ns), Some(item)) if !ns.is_empty() && !item.is_empty() => format!(
                "com.epicgames.launcher://apps/{ns}:{item}:{}?action=launch&silent=true",
                self.app_name
            ),
            _ => format!(
                "com.epicgames.launcher://apps/{}?action=launch&silent=true",
                self.app_name
            ),
        }
    }
}

/// Parse le journal `installations.jsonl` du nouveau Epic Games Launcher v2 (`%LOCALAPPDATA%\com.epicgames.eglv2`).
pub fn parse_egl_v2_installations_jsonl(content: &str) -> Vec<EpicManifestEntry> {
    let mut by_id: HashMap<String, EpicManifestEntry> = HashMap::new();

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) else {
            continue;
        };
        let Some(install_id) = val.get("installationId").and_then(|v| v.as_str()) else {
            continue;
        };
        if val
            .get("deleted")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            by_id.remove(install_id);
            continue;
        }
        let Some(dir) = val.get("dir").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(artifact_id) = val.get("artifactId").and_then(|v| v.as_str()) else {
            continue;
        };
        let namespace = val
            .get("namespace")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let item_id = val
            .get("itemId")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let launch_executable = val
            .get("launchExecutable")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .map(str::to_string);

        by_id.insert(
            install_id.to_string(),
            EpicManifestEntry {
                install_dir: dir.to_string(),
                namespace,
                item_id,
                app_name: artifact_id.to_string(),
                launch_executable,
            },
        );
    }

    by_id.into_values().collect()
}

fn load_all_epic_entries() -> Vec<EpicManifestEntry> {
    let mut entries = Vec::new();

    // 1. Epic Games Launcher v2 (%LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl)
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let jsonl_path = PathBuf::from(local_app_data)
            .join("com.epicgames.eglv2")
            .join("installations.jsonl");
        if let Ok(content) = std::fs::read_to_string(&jsonl_path) {
            entries.extend(parse_egl_v2_installations_jsonl(&content));
        }
    }

    // 2. Epic Games Launcher v1 / Legacy (%ProgramData%\Epic\EpicGamesLauncher\Data\Manifests\*.item)
    let program_data = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
    let mut manifest_dirs = vec![PathBuf::from(&program_data)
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

    for dir in manifest_dirs {
        let Ok(read_dir) = std::fs::read_dir(&dir) else {
            continue;
        };
        for item in read_dir.flatten() {
            let p = item.path();
            if p.extension().and_then(|e| e.to_str()) != Some("item") {
                continue;
            }
            let Ok(content) = std::fs::read_to_string(&p) else {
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
            let Some(install_loc) = json.get("InstallLocation").and_then(|v| v.as_str()) else {
                continue;
            };
            let Some(app_name) = json
                .get("MainGameAppName")
                .or_else(|| json.get("AppName"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
            else {
                continue;
            };
            entries.push(EpicManifestEntry {
                install_dir: install_loc.to_string(),
                namespace: json
                    .get("CatalogNamespace")
                    .and_then(|v| v.as_str())
                    .map(str::to_string),
                item_id: json
                    .get("CatalogItemId")
                    .and_then(|v| v.as_str())
                    .map(str::to_string),
                app_name: app_name.to_string(),
                launch_executable: json
                    .get("LaunchExecutable")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(str::to_string),
            });
        }
    }

    // 3. Legacy LauncherInstalled.dat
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
                    let Some(app_name) = item.get("AppName").and_then(|v| v.as_str()) else {
                        continue;
                    };
                    entries.push(EpicManifestEntry {
                        install_dir: loc.to_string(),
                        namespace: item
                            .get("NamespaceId")
                            .and_then(|v| v.as_str())
                            .map(str::to_string),
                        item_id: item
                            .get("ItemId")
                            .and_then(|v| v.as_str())
                            .map(str::to_string),
                        app_name: app_name.to_string(),
                        launch_executable: None,
                    });
                }
            }
        }
    }

    entries
}

fn epic_extra_tracked_names(install_dir_norm: &str, title_low: &str) -> Vec<&'static str> {
    if install_dir_norm.contains("fallguys") || title_low.contains("fall guys") {
        vec!["FallGuys_client_game.exe", "RunFallGuys.exe"]
    } else if install_dir_norm.contains("gtav")
        || title_low.contains("grand theft auto v")
        || title_low.contains("gta v")
    {
        vec!["GTA5.exe", "GTA5_Enhanced.exe", "PlayGTAV.exe"]
    } else if install_dir_norm.contains("rocketleague") || title_low.contains("rocket league") {
        vec!["RocketLeague.exe"]
    } else if install_dir_norm.contains("fortnite") || title_low.contains("fortnite") {
        vec!["FortniteClient-Win64-Shipping.exe"]
    } else {
        Vec::new()
    }
}

fn resolve_epic_launch(
    req: &LaunchGameRequest,
    install_dir: Option<&Path>,
    exe_path: Option<&Path>,
) -> Option<UriLaunchInfo> {
    let source = req.source.as_deref().unwrap_or("").to_ascii_lowercase();
    let dir_norm = install_dir
        .map(|p| normalize_path_key(&p.to_string_lossy()))
        .unwrap_or_default();
    let exe_norm = exe_path
        .map(|p| normalize_path_key(&p.to_string_lossy()))
        .unwrap_or_default();

    let is_epic_hint = source == "epic"
        || dir_norm.contains("/epic games/")
        || exe_norm.contains("/epic games/");

    if !is_epic_hint {
        return None;
    }

    let entries = load_all_epic_entries();
    let matched = entries.into_iter().find(|entry| {
        let entry_dir = normalize_path_key(&entry.install_dir);
        if entry_dir.is_empty() {
            return false;
        }
        (!dir_norm.is_empty() && dir_norm == entry_dir)
            || (!exe_norm.is_empty()
                && (exe_norm == entry_dir || exe_norm.starts_with(&format!("{entry_dir}/"))))
    })?;

    let uri = matched.build_launch_uri();
    let resolved_dir = install_dir
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from(&matched.install_dir));

    let mut tracked_names = Vec::new();
    add_exe_filename(&mut tracked_names, exe_path);
    if let Some(ref rel_exe) = matched.launch_executable {
        add_exe_filename(&mut tracked_names, Some(Path::new(rel_exe)));
    }
    let title_low = req.title.as_deref().unwrap_or("").to_ascii_lowercase();
    let resolved_norm = normalize_path_key(&resolved_dir.to_string_lossy());
    for extra in epic_extra_tracked_names(&resolved_norm, &title_low) {
        push_unique_name(&mut tracked_names, extra);
    }

    Some(UriLaunchInfo {
        uri,
        fallback_exe: None,
        install_dir: Some(resolved_dir),
        tracked_process_names: tracked_names,
        label: format!("Epic Games ({})", matched.app_name),
    })
}

fn find_riot_client_exe(install_dir: Option<&str>) -> Option<PathBuf> {
    let program_data = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
    let installs_json = PathBuf::from(&program_data)
        .join("Riot Games")
        .join("RiotClientInstalls.json");

    if let Ok(raw) = std::fs::read_to_string(&installs_json) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let (Some(target_dir), Some(assoc)) = (
                install_dir.map(normalize_path_key),
                val.get("associated_client").and_then(|v| v.as_object()),
            ) {
                for (k, v) in assoc {
                    let k_norm = normalize_path_key(k);
                    if k_norm == target_dir || target_dir.starts_with(&format!("{k_norm}/")) {
                        if let Some(s) = v.as_str() {
                            let candidate = PathBuf::from(s);
                            if candidate.is_file() {
                                return Some(candidate);
                            }
                        }
                    }
                }
            }

            for key in ["rc_live", "rc_default"] {
                if let Some(s) = val.get(key).and_then(|v| v.as_str()) {
                    let candidate = PathBuf::from(s);
                    if candidate.is_file() {
                        return Some(candidate);
                    }
                }
            }

            if let Some(patchlines) = val.get("patchlines").and_then(|v| v.as_object()) {
                for v in patchlines.values() {
                    if let Some(s) = v.as_str() {
                        let candidate = PathBuf::from(s);
                        if candidate.is_file() {
                            return Some(candidate);
                        }
                    }
                }
            }
        }
    }

    for drive in ['C', 'D', 'E', 'F', 'G'] {
        let fallback = PathBuf::from(format!(r"{drive}:\Riot Games\Riot Client\RiotClientServices.exe"));
        if fallback.is_file() {
            return Some(fallback);
        }
    }
    None
}

fn riot_tracked_processes(product: &str, original_exe: Option<&Path>) -> Vec<String> {
    let mut names: Vec<String> = match product {
        "valorant" => vec![
            "VALORANT-Win64-Shipping.exe".into(),
            "VALORANT.exe".into(),
        ],
        "league_of_legends" | "teamfighttactics" => vec![
            "League of Legends.exe".into(),
            "LeagueClientUx.exe".into(),
            "LeagueClient.exe".into(),
        ],
        "bacon" => vec!["LoR.exe".into()],
        "lion" => vec!["Lion-Win64-Shipping.exe".into(), "2XKO.exe".into()],
        _ => Vec::new(),
    };

    add_exe_filename(&mut names, original_exe);
    names
}

fn extract_yaml_install_path(content: &str) -> Option<String> {
    let mut lines = content.lines().peekable();
    while let Some(line) = lines.next() {
        if let Some(rest) = line.trim().strip_prefix("product_install_full_path:") {
            let trimmed = rest.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.trim_matches('"').trim_matches('\'').to_string());
            }
            // Certains YAML Riot placent la valeur sur la ligne suivante
            if let Some(next_line) = lines.next() {
                let next_trimmed = next_line.trim().trim_matches('"').trim_matches('\'');
                if !next_trimmed.is_empty() {
                    return Some(next_trimmed.to_string());
                }
            }
        }
    }
    None
}

fn resolve_riot_launch(
    req: &LaunchGameRequest,
    install_dir: Option<&Path>,
    exe_path: Option<&Path>,
) -> Option<RiotLaunchInfo> {
    let source = req.source.as_deref().unwrap_or("").to_ascii_lowercase();
    let exe_norm = exe_path
        .map(|p| normalize_path_key(&p.to_string_lossy()))
        .unwrap_or_default();
    if exe_norm.ends_with("riotclientservices.exe") {
        return None;
    }

    let dir_norm = install_dir
        .map(|p| normalize_path_key(&p.to_string_lossy()))
        .unwrap_or_default();
    let title_low = req.title.as_deref().unwrap_or("").to_ascii_lowercase();

    let program_data = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
    let metadata_dir = PathBuf::from(&program_data)
        .join("Riot Games")
        .join("Metadata");

    let mut matched: Option<(String, String, String)> = None;

    if metadata_dir.exists() && (!dir_norm.is_empty() || !exe_norm.is_empty()) {
        for entry in WalkDir::new(&metadata_dir).max_depth(3).into_iter().flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) != Some("yaml") {
                continue;
            }
            let Some(parent_name) = p.parent().and_then(|d| d.file_name()).and_then(|n| n.to_str())
            else {
                continue;
            };
            if parent_name.eq_ignore_ascii_case("Riot Client")
                || parent_name.eq_ignore_ascii_case("RiotGamesApi")
            {
                continue;
            }
            let Some((product, patchline)) = parent_name.rsplit_once('.') else {
                continue;
            };
            let Ok(content) = std::fs::read_to_string(p) else {
                continue;
            };
            if let Some(clean) = extract_yaml_install_path(&content) {
                let yaml_dir_norm = normalize_path_key(&clean);
                let matches_dir = !dir_norm.is_empty()
                    && (dir_norm == yaml_dir_norm
                        || dir_norm.starts_with(&format!("{yaml_dir_norm}/"))
                        || yaml_dir_norm.starts_with(&format!("{dir_norm}/")));
                let matches_exe = !exe_norm.is_empty()
                    && (exe_norm == yaml_dir_norm
                        || exe_norm.starts_with(&format!("{yaml_dir_norm}/")));
                if !yaml_dir_norm.is_empty() && (matches_dir || matches_exe) {
                    matched = Some((
                        product.to_ascii_lowercase(),
                        patchline.to_ascii_lowercase(),
                        clean,
                    ));
                    break;
                }
            }
        }
    }

    let (product, patchline, resolved_install_dir) = if let Some((p, pl, dir)) = matched {
        (p, pl, Some(dir))
    } else if source == "riot"
        || exe_norm.contains("riot games")
        || dir_norm.contains("riot games")
    {
        let combined = format!("{dir_norm} {exe_norm} {title_low}");
        let patchline = if combined.contains("pbe") {
            "pbe"
        } else {
            "live"
        };
        let inferred = if combined.contains("valorant") {
            Some("valorant")
        } else if combined.contains("teamfight") || combined.contains("tft") {
            Some("teamfighttactics")
        } else if combined.contains("league of legends") || combined.contains("leagueclient") {
            Some("league_of_legends")
        } else if combined.contains("runeterra") || exe_norm.ends_with("/lor.exe") {
            Some("bacon")
        } else if combined.contains("2xko") || combined.contains("lion") {
            Some("lion")
        } else {
            None
        };
        (
            inferred?.to_string(),
            patchline.to_string(),
            install_dir.map(|p| p.to_string_lossy().to_string()),
        )
    } else {
        return None;
    };

    let riot_client_exe = find_riot_client_exe(resolved_install_dir.as_deref())?;
    let tracked_process_names = riot_tracked_processes(&product, exe_path);

    Some(RiotLaunchInfo {
        riot_client_exe,
        product,
        patchline,
        install_dir: resolved_install_dir
            .map(PathBuf::from)
            .or_else(|| install_dir.map(Path::to_path_buf)),
        tracked_process_names,
    })
}

fn resolve_ubisoft_launch(
    req: &LaunchGameRequest,
    install_dir: Option<&Path>,
    exe_path: Option<&Path>,
) -> Option<UriLaunchInfo> {
    let source = req.source.as_deref().unwrap_or("").to_ascii_lowercase();
    if source != "ubisoft" {
        return None;
    }
    let dir_norm = install_dir.map(|p| normalize_path_key(&p.to_string_lossy()))?;
    if dir_norm.is_empty() {
        return None;
    }

    for subkey in reg_list_subkeys(r"HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs") {
        let Some(install_loc) = reg_get_value(&subkey, "InstallDir") else {
            continue;
        };
        if normalize_path_key(&install_loc) == dir_norm {
            let game_id_num = subkey.rsplit('\\').next()?.trim();
            if game_id_num.chars().all(|c| c.is_ascii_digit()) && !game_id_num.is_empty() {
                let mut tracked = Vec::new();
                add_exe_filename(&mut tracked, exe_path);
                return Some(UriLaunchInfo {
                    uri: format!("uplay://launch/{game_id_num}/0"),
                    fallback_exe: None,
                    install_dir: install_dir.map(Path::to_path_buf),
                    tracked_process_names: tracked,
                    label: format!("Ubisoft Connect ({game_id_num})"),
                });
            }
        }
    }
    None
}

fn resolve_launch_plan(req: &LaunchGameRequest) -> Result<LaunchPlan, String> {
    let exe_path_opt = req
        .exe_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let install_dir_opt = req
        .install_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            exe_path_opt
                .as_ref()
                .and_then(|p| p.parent())
                .map(Path::to_path_buf)
        });

    // 1. URI explicite enregistrée sur le jeu (steam://, com.epicgames.launcher://, uplay://, etc.)
    if let Some(uri) = req
        .launch_uri
        .as_deref()
        .map(str::trim)
        .filter(|s| s.contains("://"))
    {
        let mut tracked = Vec::new();
        add_exe_filename(&mut tracked, exe_path_opt.as_deref());
        return Ok(LaunchPlan::Uri(UriLaunchInfo {
            uri: uri.to_string(),
            fallback_exe: None,
            install_dir: install_dir_opt,
            tracked_process_names: tracked,
            label: uri.to_string(),
        }));
    }

    // 2. Steam (steam://rungameid/<appId>)
    if let Some(steam) =
        resolve_steam_launch(req, install_dir_opt.as_deref(), exe_path_opt.as_deref())
    {
        return Ok(LaunchPlan::Uri(steam));
    }

    // 3. Epic Games (com.epicgames.launcher://apps/...)
    if let Some(epic) =
        resolve_epic_launch(req, install_dir_opt.as_deref(), exe_path_opt.as_deref())
    {
        return Ok(LaunchPlan::Uri(epic));
    }

    // 4. Riot Games (RiotClientServices.exe --launch-product=... --launch-patchline=...)
    if let Some(riot) =
        resolve_riot_launch(req, install_dir_opt.as_deref(), exe_path_opt.as_deref())
    {
        return Ok(LaunchPlan::Riot(riot));
    }

    // 5. Ubisoft Connect (uplay://launch/<id>/0)
    if let Some(ubi) =
        resolve_ubisoft_launch(req, install_dir_opt.as_deref(), exe_path_opt.as_deref())
    {
        return Ok(LaunchPlan::Uri(ubi));
    }

    // 6. Exécutable local direct (GOG, jeux locaux, cracks, EA, etc.)
    let resolved_exe = match exe_path_opt {
        Some(p) if p.is_file() => p,
        Some(p) if p.is_dir() => find_main_exe_in_dir(&p)
            .map(|(exe, _)| exe)
            .ok_or_else(|| format!("Aucun exécutable trouvé dans {}", p.display()))?,
        _ => {
            if let Some(ref dir) = install_dir_opt {
                if dir.is_dir() {
                    find_main_exe_in_dir(dir)
                        .map(|(exe, _)| exe)
                        .ok_or_else(|| {
                            format!("Exécutable introuvable dans {}", dir.display())
                        })?
                } else {
                    return Err("Exécutable et dossier d'installation introuvables.".into());
                }
            } else {
                return Err("Aucun chemin d'exécutable configuré pour ce jeu.".into());
            }
        }
    };

    let mut tracked_names = Vec::new();
    add_exe_filename(&mut tracked_names, Some(&resolved_exe));

    Ok(LaunchPlan::Direct {
        exe_path: resolved_exe,
        install_dir: install_dir_opt,
        tracked_process_names: tracked_names,
    })
}

async fn find_running_game_pids(
    install_dir: Option<PathBuf>,
    tracked_names: Vec<String>,
) -> Vec<u32> {
    #[cfg(windows)]
    {
        tokio::task::spawn_blocking(move || {
            win32::find_matching_pids(install_dir.as_deref(), &tracked_names)
        })
        .await
        .unwrap_or_default()
    }
    #[cfg(not(windows))]
    {
        let _ = (install_dir, tracked_names);
        Vec::new()
    }
}

async fn kill_pids(pids: &[u32]) {
    #[cfg(windows)]
    {
        for &pid in pids {
            let mut cmd = Command::new("taskkill");
            cmd.args(["/F", "/T", "/PID", &pid.to_string()]);
            cmd.creation_flags(CREATE_NO_WINDOW);
            let _ = cmd.status().await;
        }
    }
    #[cfg(not(windows))]
    {
        let _ = pids;
    }
}

async fn monitor_by_folder_and_names(
    install_dir: Option<PathBuf>,
    tracked_names: Vec<String>,
    mut kill_rx: oneshot::Receiver<()>,
    mut optional_child: Option<tokio::process::Child>,
    startup_checks: usize,
) -> bool {
    let mut game_seen = false;

    for _ in 0..startup_checks {
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_secs(3)) => {
                if let Some(ref mut ch) = optional_child {
                    let _ = ch.try_wait();
                }
                let pids = find_running_game_pids(install_dir.clone(), tracked_names.clone()).await;
                if !pids.is_empty() {
                    game_seen = true;
                    break;
                }
            }
            _ = &mut kill_rx => {
                let pids = find_running_game_pids(install_dir.clone(), tracked_names.clone()).await;
                kill_pids(&pids).await;
                if let Some(ref mut ch) = optional_child {
                    let _ = ch.kill().await;
                }
                return false;
            }
        }
    }

    if game_seen {
        loop {
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(3)) => {
                    if let Some(ref mut ch) = optional_child {
                        let _ = ch.try_wait();
                    }
                    let pids = find_running_game_pids(install_dir.clone(), tracked_names.clone()).await;
                    if pids.is_empty() {
                        break;
                    }
                }
                _ = &mut kill_rx => {
                    let pids = find_running_game_pids(install_dir.clone(), tracked_names.clone()).await;
                    kill_pids(&pids).await;
                    if let Some(ref mut ch) = optional_child {
                        let _ = ch.kill().await;
                    }
                    break;
                }
            }
        }
    }

    game_seen
}

struct ActiveGameProcess {
    game_id: String,
    kill_tx: Option<oneshot::Sender<()>>,
}

pub struct LauncherState {
    active: Mutex<Option<ActiveGameProcess>>,
}

impl Default for LauncherState {
    fn default() -> Self {
        Self {
            active: Mutex::new(None),
        }
    }
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GameStoppedEvent {
    pub game_id: String,
    pub playtime_minutes: i64,
    pub last_played: String,
    pub weekly_activity: Vec<serde_json::Value>,
}

fn finish_session(
    app_handle: &AppHandle,
    tracked_game_id: String,
    started_at: chrono::DateTime<Utc>,
    record_playtime: bool,
) {
    let ended_at = Utc::now();
    let elapsed_secs = (ended_at - started_at).num_seconds().max(0);
    let duration_minutes = if record_playtime {
        ((elapsed_secs + 30) / 60).max(1)
    } else {
        0
    };

    if let Some(state) = app_handle.try_state::<LauncherState>() {
        if let Ok(mut guard) = state.active.lock() {
            if guard
                .as_ref()
                .map(|p| p.game_id == tracked_game_id)
                .unwrap_or(false)
            {
                *guard = None;
            }
        }
    }

    if let Some(fps) =
        app_handle.try_state::<std::sync::Arc<crate::fps_monitor::FpsMonitorState>>()
    {
        fps.on_game_stopped(app_handle);
    }

    if record_playtime {
        if let Some(db) = app_handle.try_state::<DbState>() {
            let started_iso = started_at.to_rfc3339();
            let ended_iso = ended_at.to_rfc3339();
            if let Ok((total_playtime, weekly)) = db.record_play_session(
                &tracked_game_id,
                &started_iso,
                &ended_iso,
                duration_minutes,
            ) {
                crate::refresh_tray_menu(app_handle);
                let _ = app_handle.emit(
                    "gmcl://game-stopped",
                    GameStoppedEvent {
                        game_id: tracked_game_id,
                        playtime_minutes: total_playtime,
                        last_played: ended_iso,
                        weekly_activity: weekly,
                    },
                );
                return;
            }
        }
    }

    let existing_playtime = app_handle
        .try_state::<DbState>()
        .and_then(|db| db.get_game_playtime(&tracked_game_id))
        .unwrap_or(0);

    let _ = app_handle.emit(
        "gmcl://game-stopped",
        GameStoppedEvent {
            game_id: tracked_game_id,
            playtime_minutes: existing_playtime + duration_minutes,
            last_played: ended_at.to_rfc3339(),
            weekly_activity: Vec::new(),
        },
    );
}

pub fn spawn_game_process(mut req: LaunchGameRequest, app: AppHandle) -> Result<u32, String> {
    // Enrichit automatiquement la requête depuis SQLite si certains champs manquent
    if let Some(db) = app.try_state::<DbState>() {
        if let Some(db_req) = db.get_game_launch_request(&req.game_id) {
            if req.exe_path.as_deref().map(str::trim).unwrap_or("").is_empty() {
                req.exe_path = db_req.exe_path;
            }
            if req.install_path.as_deref().map(str::trim).unwrap_or("").is_empty() {
                req.install_path = db_req.install_path;
            }
            if req.source.as_deref().map(str::trim).unwrap_or("").is_empty() {
                req.source = db_req.source;
            }
            if req.steam_app_id.unwrap_or(0) == 0 {
                req.steam_app_id = db_req.steam_app_id;
            }
            if req.launch_uri.as_deref().map(str::trim).unwrap_or("").is_empty() {
                req.launch_uri = db_req.launch_uri;
            }
            if req.title.as_deref().map(str::trim).unwrap_or("").is_empty() {
                req.title = db_req.title;
            }
        }
    }

    let plan = resolve_launch_plan(&req)?;

    let launcher = app.state::<LauncherState>();
    {
        let guard = launcher
            .active
            .lock()
            .map_err(|_| "Verrou launcher corrompu")?;
        if guard.is_some() {
            return Err("Un jeu est déjà en cours d'exécution.".into());
        }
    }

    let started_at = Utc::now();
    let mut pid: u32 = 0;

    enum SpawnedHandle {
        TrackedExternal {
            install_dir: Option<PathBuf>,
            tracked_names: Vec<String>,
            optional_child: Option<tokio::process::Child>,
            startup_checks: usize,
        },
        DirectChild {
            child: tokio::process::Child,
            install_dir: Option<PathBuf>,
            tracked_names: Vec<String>,
        },
    }

    let handle = match plan {
        LaunchPlan::Uri(info) => {
            #[cfg(windows)]
            {
                let shell_res = win32::shell_execute_open(&info.uri, None, None);
                if let Err((code, err_msg)) = shell_res {
                    if let Some((ref fb_exe, ref fb_args)) = info.fallback_exe {
                        let mut c = Command::new(fb_exe);
                        if let Some(parent) = fb_exe.parent() {
                            c.current_dir(parent);
                        }
                        c.args(fb_args);
                        let child = c.spawn().map_err(|e| {
                            format!(
                                "Impossible de lancer {} ({err_msg}; fallback {} échoué: {e})",
                                info.label,
                                fb_exe.display()
                            )
                        })?;
                        pid = child.id().unwrap_or(0);
                        SpawnedHandle::TrackedExternal {
                            install_dir: info.install_dir,
                            tracked_names: info.tracked_process_names,
                            optional_child: Some(child),
                            startup_checks: 40,
                        }
                    } else {
                        return Err(format!(
                            "Impossible de lancer {} (code {code}): {err_msg}",
                            info.label
                        ));
                    }
                } else {
                    SpawnedHandle::TrackedExternal {
                        install_dir: info.install_dir,
                        tracked_names: info.tracked_process_names,
                        optional_child: None,
                        startup_checks: 40,
                    }
                }
            }
            #[cfg(not(windows))]
            {
                let _ = info;
                return Err("Lancement par protocole non supporté sur cette plateforme.".into());
            }
        }
        LaunchPlan::Riot(riot) => {
            let arg_product = format!("--launch-product={}", riot.product);
            let arg_patchline = format!("--launch-patchline={}", riot.patchline);

            let mut c = Command::new(&riot.riot_client_exe);
            if let Some(parent) = riot.riot_client_exe.parent() {
                c.current_dir(parent);
            }
            c.arg(&arg_product);
            c.arg(&arg_patchline);

            match c.spawn() {
                Ok(child) => {
                    pid = child.id().unwrap_or(0);
                    SpawnedHandle::TrackedExternal {
                        install_dir: riot.install_dir,
                        tracked_names: riot.tracked_process_names,
                        optional_child: Some(child),
                        startup_checks: 40,
                    }
                }
                Err(e) => {
                    #[cfg(windows)]
                    {
                        let params = format!("{arg_product} {arg_patchline}");
                        let work_dir = riot
                            .riot_client_exe
                            .parent()
                            .map(|p| p.to_string_lossy().to_string());
                        win32::shell_execute_open(
                            &riot.riot_client_exe.to_string_lossy(),
                            Some(&params),
                            work_dir.as_deref(),
                        )
                        .map_err(|(_, se)| {
                            format!(
                                "Impossible de lancer Riot Client ({}): {e} / {se}",
                                riot.riot_client_exe.display()
                            )
                        })?;
                        SpawnedHandle::TrackedExternal {
                            install_dir: riot.install_dir,
                            tracked_names: riot.tracked_process_names,
                            optional_child: None,
                            startup_checks: 40,
                        }
                    }
                    #[cfg(not(windows))]
                    {
                        return Err(format!(
                            "Impossible de lancer {}: {e}",
                            riot.riot_client_exe.display()
                        ));
                    }
                }
            }
        }
        LaunchPlan::Direct {
            exe_path,
            install_dir,
            tracked_process_names,
        } => {
            let ext_low = exe_path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let needs_shell = matches!(ext_low.as_str(), "lnk" | "url" | "bat" | "cmd");

            if needs_shell {
                #[cfg(windows)]
                {
                    let work_dir = exe_path.parent().map(|p| p.to_string_lossy().to_string());
                    win32::shell_execute_open(
                        &exe_path.to_string_lossy(),
                        None,
                        work_dir.as_deref(),
                    )
                    .map_err(|(_, se)| format!("Impossible de lancer {}: {se}", exe_path.display()))?;
                    SpawnedHandle::TrackedExternal {
                        install_dir,
                        tracked_names: tracked_process_names,
                        optional_child: None,
                        startup_checks: 20,
                    }
                }
                #[cfg(not(windows))]
                {
                    return Err("Format de raccourci non supporté sur cette plateforme.".into());
                }
            } else {
                let mut c = Command::new(&exe_path);
                if let Some(parent) = exe_path.parent() {
                    c.current_dir(parent);
                }
                match c.spawn() {
                    Ok(child) => {
                        pid = child.id().unwrap_or(0);
                        SpawnedHandle::DirectChild {
                            child,
                            install_dir,
                            tracked_names: tracked_process_names,
                        }
                    }
                    Err(e) => {
                        // Fallback UAC (OS error 740 ERROR_ELEVATION_REQUIRED) ou blocage CreateProcessW
                        #[cfg(windows)]
                        {
                            let work_dir = exe_path.parent().map(|p| p.to_string_lossy().to_string());
                            win32::shell_execute_open(
                                &exe_path.to_string_lossy(),
                                None,
                                work_dir.as_deref(),
                            )
                            .map_err(|(_, se)| {
                                format!("Impossible de lancer {}: {e} / {se}", exe_path.display())
                            })?;
                            SpawnedHandle::TrackedExternal {
                                install_dir,
                                tracked_names: tracked_process_names,
                                optional_child: None,
                                startup_checks: 20,
                            }
                        }
                        #[cfg(not(windows))]
                        {
                            return Err(format!("Impossible de lancer {}: {e}", exe_path.display()));
                        }
                    }
                }
            }
        }
    };

    let (kill_tx, mut kill_rx) = oneshot::channel::<()>();
    {
        let mut guard = launcher
            .active
            .lock()
            .map_err(|_| "Verrou launcher corrompu")?;
        *guard = Some(ActiveGameProcess {
            game_id: req.game_id.clone(),
            kill_tx: Some(kill_tx),
        });
    }

    if let Some(fps) = app.try_state::<std::sync::Arc<crate::fps_monitor::FpsMonitorState>>() {
        fps.on_game_started(&app);
    }

    let app_handle = app.clone();
    let tracked_game_id = req.game_id;

    tauri::async_runtime::spawn(async move {
        let record_playtime = match handle {
            SpawnedHandle::TrackedExternal {
                install_dir,
                tracked_names,
                optional_child,
                startup_checks,
            } => {
                monitor_by_folder_and_names(
                    install_dir,
                    tracked_names,
                    kill_rx,
                    optional_child,
                    startup_checks,
                )
                .await
            }
            SpawnedHandle::DirectChild {
                mut child,
                install_dir,
                tracked_names,
            } => {
                let mut killed = false;
                tokio::select! {
                    _ = child.wait() => {}
                    _ = &mut kill_rx => {
                        killed = true;
                        let _ = child.kill().await;
                        let _ = child.wait().await;
                        let pids = find_running_game_pids(install_dir.clone(), tracked_names.clone()).await;
                        kill_pids(&pids).await;
                    }
                }

                // Si le binaire initial était un bootstrapper/launcher qui s'est fermé vite,
                // bascule en suivi de dossier pour suivre le vrai processus du jeu.
                if !killed && (Utc::now() - started_at).num_seconds() < 8 {
                    let _ = monitor_by_folder_and_names(
                        install_dir,
                        tracked_names,
                        kill_rx,
                        None,
                        8,
                    )
                    .await;
                }
                true
            }
        };

        finish_session(&app_handle, tracked_game_id, started_at, record_playtime);
    });

    Ok(pid)
}

#[tauri::command]
pub async fn launch_game(req: LaunchGameRequest, app: AppHandle) -> Result<u32, String> {
    log_info!(
        "launcher",
        "Lancement jeu id={} exe={:?} install={:?} source={:?} uri={:?}",
        req.game_id,
        req.exe_path,
        req.install_path,
        req.source,
        req.launch_uri
    );
    match spawn_game_process(req, app) {
        Ok(pid) => {
            log_info!("launcher", "Jeu lancé avec succès (pid={pid})");
            Ok(pid)
        }
        Err(e) => {
            log_error!("launcher", "Échec lancement jeu: {e}");
            Err(e)
        }
    }
}

#[tauri::command]
pub fn stop_game(launcher: State<'_, LauncherState>) -> Result<(), String> {
    log_info!("launcher", "Arrêt du jeu actif demandé");
    let mut guard = launcher
        .active
        .lock()
        .map_err(|_| "Verrou launcher corrompu")?;
    if let Some(mut proc_info) = guard.take() {
        if let Some(tx) = proc_info.kill_tx.take() {
            let _ = tx.send(());
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn uninstall_game(
    game_id: String,
    install_path: Option<String>,
    delete_files: bool,
    launcher: State<'_, LauncherState>,
) -> Result<(), String> {
    log_info!(
        "launcher",
        "Désinstallation jeu id={game_id} delete_files={delete_files} path={install_path:?}"
    );
    let kill_tx = {
        let mut guard = launcher
            .active
            .lock()
            .map_err(|_| "Verrou launcher corrompu")?;
        if guard.as_ref().map(|p| p.game_id.as_str()) == Some(game_id.as_str()) {
            guard.take().and_then(|mut p| p.kill_tx.take())
        } else {
            None
        }
    };
    if let Some(tx) = kill_tx {
        let _ = tx.send(());
    }

    if delete_files {
        let raw_path = install_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Dossier d'installation introuvable.".to_string())?
            .to_string();

        tokio::task::spawn_blocking(move || {
            let path = Path::new(&raw_path);
            if !path.exists() {
                return Ok(());
            }
            if !path.is_dir() {
                std::fs::remove_file(path)
                    .map_err(|e| format!("Impossible de supprimer le fichier: {e}"))?;
                return Ok(());
            }
            if path.components().count() < 3 {
                return Err(format!(
                    "Chemin refusé par sécurité (trop proche de la racine): {}",
                    path.display()
                ));
            }
            std::fs::remove_dir_all(path)
                .map_err(|e| format!("Impossible de supprimer le dossier {}: {e}", path.display()))
        })
        .await
        .map_err(|e| format!("Erreur thread désinstallation: {e}"))??;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_egl_v2_jsonl_with_deletions() {
        let sample = r#"
{"version":1,"entries":3}
{"installationId":"A","complete":true,"dir":"G:\\Epic Games\\GTAV","namespace":"ns1","itemId":"it1","artifactId":"art1","launchExecutable":"PlayGTAV.exe"}
{"installationId":"B","complete":true,"dir":"G:\\Epic Games\\Old","namespace":"ns2","itemId":"it2","artifactId":"art2"}
{"installationId":"B","deleted":true}
"#;
        let entries = parse_egl_v2_installations_jsonl(sample);
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].app_name, "art1");
        assert_eq!(
            entries[0].build_launch_uri(),
            "com.epicgames.launcher://apps/ns1:it1:art1?action=launch&silent=true"
        );
    }

    #[test]
    fn steam_launch_only_for_steam_source() {
        let steam_req = LaunchGameRequest {
            game_id: "steam-311210".into(),
            exe_path: Some(r"G:\SteamLibrary\steamapps\common\BO3\BlackOps3.exe".into()),
            install_path: Some(r"G:\SteamLibrary\steamapps\common\BO3".into()),
            source: Some("steam".into()),
            steam_app_id: Some(311210),
            launch_uri: None,
            title: Some("Black Ops III".into()),
        };
        let resolved = resolve_steam_launch(&steam_req, None, None).expect("steam plan");
        assert_eq!(resolved.uri, "steam://rungameid/311210");

        // Un jeu Epic ou crack enrichi avec un steamAppId ne doit PAS passer par Steam
        let crack_req = LaunchGameRequest {
            game_id: "steam-3405340".into(),
            exe_path: Some(r"G:\Games\Crack\Megabonk\Megabonk.exe".into()),
            install_path: Some(r"G:\Games\Crack\Megabonk".into()),
            source: Some("source".into()),
            steam_app_id: Some(3405340),
            launch_uri: None,
            title: Some("Megabonk".into()),
        };
        assert!(resolve_steam_launch(&crack_req, None, None).is_none());
    }

    #[test]
    fn extracts_riot_yaml_install_path_multiline() {
        let yaml_inline = "product_install_full_path: \"G:/Riot Games/VALORANT/live\"\n";
        assert_eq!(
            extract_yaml_install_path(yaml_inline).as_deref(),
            Some("G:/Riot Games/VALORANT/live")
        );
        let yaml_nextline = "product_install_full_path:\n\"G:/Riot Games/VALORANT/live\"\n";
        assert_eq!(
            extract_yaml_install_path(yaml_nextline).as_deref(),
            Some("G:/Riot Games/VALORANT/live")
        );
    }

    #[test]
    fn resolves_local_installed_stores_if_present() {
        // Steam: Deadlock (même avec un mauvais exePath comme vconsole2.exe)
        let steam_req = LaunchGameRequest {
            game_id: "steam-1422450".into(),
            exe_path: Some(r"G:\SteamLibrary\steamapps\common\Deadlock\game\bin\win64\vconsole2.exe".into()),
            install_path: Some(r"G:\SteamLibrary\steamapps\common\Deadlock".into()),
            source: Some("steam".into()),
            steam_app_id: Some(1422450),
            launch_uri: None,
            title: Some("Deadlock".into()),
        };
        match resolve_launch_plan(&steam_req).expect("steam deadlock") {
            LaunchPlan::Uri(u) => assert_eq!(u.uri, "steam://rungameid/1422450"),
            other => panic!("attendu Uri Steam, reçu {other:?}"),
        }

        // Epic v2: si installations.jsonl existe sur ce poste, vérifie la résolution URI
        let epic_entries = load_all_epic_entries();
        if let Some(first) = epic_entries.first() {
            let epic_req = LaunchGameRequest {
                game_id: "epic-test".into(),
                exe_path: None,
                install_path: Some(first.install_dir.clone()),
                source: Some("epic".into()),
                steam_app_id: Some(3240220), // même si enrichi avec un steamAppId
                launch_uri: None,
                title: Some("Epic Test".into()),
            };
            match resolve_launch_plan(&epic_req).expect("epic plan") {
                LaunchPlan::Uri(u) => {
                    assert!(u.uri.starts_with("com.epicgames.launcher://apps/"));
                    assert!(u.uri.contains("?action=launch&silent=true"));
                }
                other => panic!("attendu Uri Epic, reçu {other:?}"),
            }
        }

        // Riot: si RiotClientServices.exe est présent sur ce poste, vérifie VALORANT
        if find_riot_client_exe(None).is_some() {
            let riot_req = LaunchGameRequest {
                game_id: "riot-test".into(),
                exe_path: Some(r"G:\Riot Games\VALORANT\live\VALORANT.exe".into()),
                install_path: Some("G:/Riot Games/VALORANT/live".into()),
                source: Some("riot".into()),
                steam_app_id: None,
                launch_uri: None,
                title: Some("VALORANT".into()),
            };
            match resolve_launch_plan(&riot_req).expect("riot plan") {
                LaunchPlan::Riot(r) => {
                    assert_eq!(r.product, "valorant");
                    assert_eq!(r.patchline, "live");
                    assert!(r.riot_client_exe.is_file());
                }
                other => panic!("attendu Riot, reçu {other:?}"),
            }
        }
    }
}
