use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const LUDUSAVI_MANIFEST_URL: &str =
    "https://raw.githubusercontent.com/mtkennerly/ludusavi-manifest/refs/heads/data/data/manifest.yaml";
const MANIFEST_TTL_SECS: u64 = 7 * 24 * 60 * 60; // 7 jours

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedSaveLocation {
    pub path: String,
    pub source: String,     // "custom" | "pcgamingwiki" | "emulator" | "steam" | "heuristic"
    pub label: String,      // ex: "PCGamingWiki", "Goldberg SteamEmu", "RUNE", "Steam Cloud"
    pub confidence: String, // "exact" | "high" | "medium"
    pub exists: bool,
    pub file_count: u64,
    pub total_bytes: u64,
    pub last_modified_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveBackupResult {
    pub zip_path: String,
    pub file_count: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRestoreResult {
    pub target_dir: String,
    pub file_count: u64,
    pub total_bytes: u64,
    pub safety_backup_path: Option<String>,
}

// =============================================================================
// Parseur léger du manifeste Ludusavi (PCGamingWiki)
// =============================================================================

#[derive(Debug, Deserialize)]
struct RawManifestGame {
    #[serde(default)]
    files: HashMap<String, RawFileConstraint>,
    #[serde(default)]
    steam: Option<RawSteamMeta>,
    #[serde(default, rename = "installDir")]
    install_dir: HashMap<String, serde_yml::Value>,
}

#[derive(Debug, Deserialize, Default)]
struct RawFileConstraint {
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    when: Vec<RawWhenConstraint>,
}

#[derive(Debug, Deserialize, Default)]
struct RawWhenConstraint {
    #[serde(default)]
    os: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct RawSteamMeta {
    #[serde(default)]
    id: Option<u64>,
}

#[derive(Debug, Clone)]
struct ManifestFileRule {
    pattern: String,
    is_save: bool,
}

#[derive(Debug, Clone)]
struct ManifestGame {
    #[allow(dead_code)]
    name: String,
    rules: Vec<ManifestFileRule>,
}

#[derive(Debug, Default)]
struct ManifestIndex {
    entries: Vec<ManifestGame>,
    by_steam_id: HashMap<u64, usize>,
    by_title: HashMap<String, usize>,
    by_install_dir: HashMap<String, Vec<usize>>,
}

static MANIFEST_CACHE: OnceLock<RwLock<Option<ManifestIndex>>> = OnceLock::new();

fn manifest_lock() -> &'static RwLock<Option<ManifestIndex>> {
    MANIFEST_CACHE.get_or_init(|| RwLock::new(None))
}

fn cache_dir() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    base.join("Gmcl").join("cache")
}

fn manifest_cache_path() -> PathBuf {
    cache_dir().join("ludusavi-manifest.yaml")
}

fn pre_restore_backup_dir() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    base.join("Gmcl").join("save-backups")
}

fn is_cache_fresh(path: &Path) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if meta.len() < 10_000 {
        return false;
    }
    let Ok(modified) = meta.modified() else {
        return false;
    };
    SystemTime::now()
        .duration_since(modified)
        .map(|d| d.as_secs() < MANIFEST_TTL_SECS)
        .unwrap_or(false)
}

pub fn normalize_name(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if ch.is_alphanumeric() {
            for lc in ch.to_lowercase() {
                out.push(lc);
            }
        }
    }
    out
}

fn parse_manifest_yaml(raw: &str) -> Result<ManifestIndex, String> {
    let parsed: HashMap<String, RawManifestGame> =
        serde_yml::from_str(raw).map_err(|e| format!("Erreur parsing manifest.yaml: {e}"))?;

    let mut index = ManifestIndex::default();
    index.entries.reserve(parsed.len());

    for (game_name, raw_game) in parsed {
        let mut rules = Vec::new();
        for (pattern, constraint) in raw_game.files {
            // Filtrer les règles qui ne ciblent pas Windows
            if !constraint.when.is_empty() {
                let allows_windows = constraint
                    .when
                    .iter()
                    .any(|w| w.os.as_deref().map(|o| o.eq_ignore_ascii_case("windows")).unwrap_or(true));
                if !allows_windows {
                    continue;
                }
            }
            let is_save = constraint.tags.is_empty()
                || constraint.tags.iter().any(|t| t.eq_ignore_ascii_case("save"));
            // On privilégie les sauvegardes (exclure les entrées purement config)
            if !is_save {
                continue;
            }
            rules.push(ManifestFileRule { pattern, is_save });
        }

        if rules.is_empty() {
            continue;
        }

        let idx = index.entries.len();
        if let Some(steam_id) = raw_game.steam.and_then(|s| s.id) {
            index.by_steam_id.insert(steam_id, idx);
        }
        let norm_title = normalize_name(&game_name);
        if !norm_title.is_empty() {
            index.by_title.entry(norm_title).or_insert(idx);
        }
        for dir_name in raw_game.install_dir.keys() {
            let norm_dir = normalize_name(dir_name);
            if !norm_dir.is_empty() {
                index.by_install_dir.entry(norm_dir).or_default().push(idx);
            }
        }

        index.entries.push(ManifestGame {
            name: game_name,
            rules,
        });
    }

    Ok(index)
}

async fn download_manifest_to_cache() -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent("Gmcl/1.1 (+https://github.com)")
        .build()
        .map_err(|e| format!("Erreur client HTTP manifest: {e}"))?;

    let resp = client
        .get(LUDUSAVI_MANIFEST_URL)
        .send()
        .await
        .map_err(|e| format!("Impossible de télécharger ludusavi-manifest: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {} lors du téléchargement du manifeste", resp.status()));
    }

    let text = resp
        .text()
        .await
        .map_err(|e| format!("Erreur lecture manifeste: {e}"))?;

    let path = manifest_cache_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(&path, &text);
    Ok(text)
}

async fn ensure_manifest_loaded(force_refresh: bool) -> Result<(), String> {
    if !force_refresh {
        if let Ok(guard) = manifest_lock().read() {
            if guard.is_some() {
                return Ok(());
            }
        }
    }

    let cache_path = manifest_cache_path();
    let raw = if !force_refresh && is_cache_fresh(&cache_path) {
        fs::read_to_string(&cache_path)
            .map_err(|e| format!("Erreur lecture cache manifeste: {e}"))?
    } else {
        match download_manifest_to_cache().await {
            Ok(text) => text,
            Err(err) => {
                // Fallback sur le cache existant même expiré si hors-ligne
                if cache_path.exists() {
                    fs::read_to_string(&cache_path).map_err(|_| err)?
                } else {
                    return Err(err);
                }
            }
        }
    };

    let parsed = tokio::task::spawn_blocking(move || parse_manifest_yaml(&raw))
        .await
        .map_err(|e| format!("Erreur thread parsing manifest: {e}"))??;

    if let Ok(mut guard) = manifest_lock().write() {
        *guard = Some(parsed);
    }
    Ok(())
}

// =============================================================================
// Résolution des chemins Windows & placeholders Ludusavi
// =============================================================================

#[derive(Debug, Clone)]
struct WinEnvPaths {
    home: Option<String>,
    documents: Vec<String>,
    saved_games: Option<String>,
    app_data: Option<String>,
    local_app_data: Option<String>,
    local_app_data_low: Option<String>,
    public_dir: Option<String>,
    program_data: Option<String>,
    win_dir: Option<String>,
    username: Option<String>,
    steam_install: Option<String>,
}

impl WinEnvPaths {
    fn detect() -> Self {
        let home = std::env::var("USERPROFILE").ok();
        let mut documents = Vec::new();
        if let Some(ref h) = home {
            let std_docs = PathBuf::from(h).join("Documents");
            if std_docs.exists() {
                documents.push(std_docs.to_string_lossy().to_string());
            }
            // Support OneDrive Documents redirigé sur Windows 10/11
            if let Ok(od) = std::env::var("OneDrive") {
                let od_docs = PathBuf::from(&od).join("Documents");
                if od_docs.exists() {
                    let s = od_docs.to_string_lossy().to_string();
                    if !documents.iter().any(|d| d.eq_ignore_ascii_case(&s)) {
                        documents.push(s);
                    }
                }
            }
            if documents.is_empty() {
                documents.push(std_docs.to_string_lossy().to_string());
            }
        }

        let saved_games = home
            .as_ref()
            .map(|h| PathBuf::from(h).join("Saved Games").to_string_lossy().to_string());
        let local_app_data_low = home.as_ref().map(|h| {
            PathBuf::from(h)
                .join("AppData")
                .join("LocalLow")
                .to_string_lossy()
                .to_string()
        });

        let steam_install = detect_steam_install_dir();

        Self {
            home,
            documents,
            saved_games,
            app_data: std::env::var("APPDATA").ok(),
            local_app_data: std::env::var("LOCALAPPDATA").ok(),
            local_app_data_low,
            public_dir: std::env::var("PUBLIC").ok(),
            program_data: std::env::var("PROGRAMDATA").ok(),
            win_dir: std::env::var("WINDIR").ok(),
            username: std::env::var("USERNAME").ok(),
            steam_install,
        }
    }
}

fn detect_steam_install_dir() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        for (key, val) in [
            (r"HKLM\SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
            (r"HKCU\Software\Valve\Steam", "SteamPath"),
        ] {
            if let Ok(out) = Command::new("reg")
                .args(["query", key, "/v", val])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
            {
                if out.status.success() {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    for line in stdout.lines() {
                        if let Some(pos) = line.find("REG_SZ") {
                            let v = line[pos + 6..].trim().replace('/', "\\");
                            if !v.is_empty() && Path::new(&v).exists() {
                                return Some(v);
                            }
                        }
                    }
                }
            }
        }
    }
    let fallback = r"C:\Program Files (x86)\Steam";
    if Path::new(fallback).exists() {
        Some(fallback.to_string())
    } else {
        None
    }
}

/// Expands a Ludusavi manifest pattern into one or more concrete Windows paths (or glob patterns).
fn expand_ludusavi_pattern(
    pattern: &str,
    env: &WinEnvPaths,
    install_path: Option<&str>,
) -> Vec<String> {
    let mut variants = vec![pattern.replace('/', "\\")];

    let apply_single = |list: &mut Vec<String>, token: &str, val: Option<&str>| -> bool {
        let needs = list.iter().any(|p| p.contains(token));
        if !needs {
            return true;
        }
        let Some(v) = val else {
            return false;
        };
        let clean = v.trim_end_matches(['\\', '/']);
        for item in list.iter_mut() {
            *item = item.replace(token, clean);
        }
        true
    };

    // <winDocuments> peut correspondre à Documents local + OneDrive\Documents
    if variants.iter().any(|p| p.contains("<winDocuments>")) {
        if env.documents.is_empty() {
            return Vec::new();
        }
        let mut expanded = Vec::new();
        for p in &variants {
            for doc in &env.documents {
                expanded.push(p.replace("<winDocuments>", doc.trim_end_matches(['\\', '/'])));
            }
        }
        variants = expanded;
    }

    if !apply_single(&mut variants, "<winAppData>", env.app_data.as_deref()) {
        return Vec::new();
    }
    if !apply_single(&mut variants, "<winLocalAppData>", env.local_app_data.as_deref()) {
        return Vec::new();
    }
    if !apply_single(&mut variants, "<winLocalAppDataLow>", env.local_app_data_low.as_deref()) {
        return Vec::new();
    }
    if !apply_single(&mut variants, "<winPublic>", env.public_dir.as_deref()) {
        return Vec::new();
    }
    if !apply_single(&mut variants, "<winProgramData>", env.program_data.as_deref()) {
        return Vec::new();
    }
    if !apply_single(&mut variants, "<winDir>", env.win_dir.as_deref()) {
        return Vec::new();
    }
    if !apply_single(&mut variants, "<home>", env.home.as_deref()) {
        return Vec::new();
    }
    if !apply_single(&mut variants, "<osUserName>", env.username.as_deref()) {
        return Vec::new();
    }
    if !apply_single(&mut variants, "<base>", install_path) {
        return Vec::new();
    }
    if !apply_single(&mut variants, "<game>", install_path) {
        return Vec::new();
    }
    if !apply_single(&mut variants, "<root>", env.steam_install.as_deref().or(install_path)) {
        return Vec::new();
    }

    // <storeUserId> devient un wildcard '*' pour matcher n'importe quel compte Steam/Epic/etc.
    for item in variants.iter_mut() {
        if item.contains("<storeUserId>") {
            *item = item.replace("<storeUserId>", "*");
        }
    }

    // Exclure tout chemin contenant encore un placeholder non résolu (ex: <xdgConfig>)
    variants.retain(|p| !p.contains('<') && !p.contains('>'));
    variants
}

/// Normalise un motif fichier (ex: `...\Saves\*.sav`) vers son dossier parent si le dernier segment est un wildcard fichier.
fn resolve_candidate_paths(expanded_pattern: &str) -> Vec<(PathBuf, bool)> {
    let mut results = Vec::new();

    if expanded_pattern.contains('*') || expanded_pattern.contains('?') {
        // Essayer d'abord le glob réel sur le disque
        if let Ok(paths) = glob::glob(expanded_pattern) {
            let mut parents = HashSet::new();
            for entry in paths.flatten() {
                let target = if entry.is_file() {
                    entry.parent().map(Path::to_path_buf).unwrap_or(entry)
                } else {
                    entry
                };
                if parents.insert(target.clone()) {
                    results.push((target, true));
                }
            }
        }
        // Si rien trouvé mais qu'un préfixe parent concret existe (avant le premier '*'), on peut noter le dossier attendu
        if results.is_empty() {
            let prefix = expanded_pattern
                .split(['*', '?'])
                .next()
                .unwrap_or("")
                .trim_end_matches(['\\', '/']);
            if !prefix.is_empty() && prefix.len() > 4 {
                let p = PathBuf::from(prefix);
                let exists = p.exists();
                if exists && p.is_dir() {
                    // Ne pas retourner un dossier système générique (Documents, AppData, etc.)
                    if !is_generic_system_root(&p) {
                        results.push((p, true));
                    }
                }
            }
        }
    } else {
        let p = PathBuf::from(expanded_pattern);
        if p.exists() {
            let target = if p.is_file() {
                p.parent().map(Path::to_path_buf).unwrap_or(p)
            } else {
                p
            };
            results.push((target, true));
        } else {
            // Si le chemin attendu ressemble à un fichier (a une extension courante), remonter au parent
            let expected = if p.extension().is_some() {
                p.parent().map(Path::to_path_buf).unwrap_or(p)
            } else {
                p
            };
            if !is_generic_system_root(&expected) {
                results.push((expected, false));
            }
        }
    }

    results
}

fn is_generic_system_root(p: &Path) -> bool {
    let lower = p.to_string_lossy().to_lowercase();
    let trimmed = lower.trim_end_matches('\\');
    trimmed.ends_with("\\documents")
        || trimmed.ends_with("\\my games")
        || trimmed.ends_with("\\appdata\\roaming")
        || trimmed.ends_with("\\appdata\\local")
        || trimmed.ends_with("\\appdata\\locallow")
        || trimmed.ends_with("\\saved games")
        || trimmed.ends_with("\\public\\documents")
        || trimmed.ends_with("\\programdata")
        || trimmed.len() <= 3
}

pub(crate) fn inspect_path_stats(path: &Path) -> (bool, u64, u64, Option<i64>) {
    if !path.exists() {
        return (false, 0, 0, None);
    }

    let mut file_count: u64 = 0;
    let mut total_bytes: u64 = 0;
    let mut latest_ms: Option<i64> = None;

    if path.is_file() {
        if let Ok(meta) = fs::metadata(path) {
            file_count = 1;
            total_bytes = meta.len();
            latest_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64);
        }
        return (true, file_count, total_bytes, latest_ms);
    }

    for entry in WalkDir::new(path).max_depth(8).into_iter().flatten() {
        if entry.file_type().is_file() {
            file_count += 1;
            if let Ok(meta) = entry.metadata() {
                total_bytes = total_bytes.saturating_add(meta.len());
                if let Some(ms) = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as i64)
                {
                    latest_ms = Some(latest_ms.map_or(ms, |prev| prev.max(ms)));
                }
            }
            // Limite de sécurité si un utilisateur pointe par erreur un très gros dossier
            if file_count >= 5000 {
                break;
            }
        }
    }

    (true, file_count, total_bytes, latest_ms)
}

fn canonical_dedup_key(path: &Path) -> String {
    path.to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

// =============================================================================
// Couche 2 : Émulateurs Steam & Repacks (Goldberg, RUNE, CODEX, FLT, TENOKE...)
// =============================================================================

fn detect_emulator_and_steam_saves(
    steam_app_id: Option<u64>,
    install_path: Option<&str>,
    env: &WinEnvPaths,
) -> Vec<(PathBuf, String, String)> {
    // (path, source, label)
    let mut found = Vec::new();

    if let Some(app_id) = steam_app_id {
        let app_str = app_id.to_string();

        // 1. Steam officiel userdata
        if let Some(ref steam_dir) = env.steam_install {
            let pattern = format!(r"{}\userdata\*\{}\remote", steam_dir.trim_end_matches('\\'), app_str);
            if let Ok(entries) = glob::glob(&pattern) {
                for entry in entries.flatten() {
                    if entry.is_dir() {
                        found.push((entry, "steam".to_string(), "Steam Cloud (userdata)".to_string()));
                    }
                }
            }
        }

        // 2. Goldberg / GSE SteamEmu
        if let Some(ref appdata) = env.app_data {
            for (folder, label) in [
                ("Goldberg SteamEmu Saves", "Goldberg SteamEmu"),
                ("GSE Saves", "GSE SteamEmu"),
                ("EMPRESS", "EMPRESS"),
                ("FLT", "FLT (FairLight)"),
                ("SmartSteamEmu", "SmartSteamEmu"),
            ] {
                let p = PathBuf::from(appdata).join(folder).join(&app_str);
                if p.exists() {
                    found.push((p, "emulator".to_string(), label.to_string()));
                }
            }
        }

        // 3. RUNE / CODEX / OnlineFix dans Public\Documents
        if let Some(ref public_dir) = env.public_dir {
            for (sub, label) in [
                (format!(r"Documents\Steam\RUNE\{}", app_str), "RUNE"),
                (format!(r"Documents\Steam\CODEX\{}", app_str), "CODEX"),
                (format!(r"Documents\OnlineFix\{}", app_str), "OnlineFix"),
            ] {
                let p = PathBuf::from(public_dir).join(sub);
                if p.exists() {
                    found.push((p, "emulator".to_string(), label.to_string()));
                }
            }
        }
    }

    // 4. Emplacements locaux dans le dossier du jeu (Goldberg local_save.txt, TENOKE, dossiers Saves)
    if let Some(inst) = install_path {
        let inst_path = Path::new(inst);
        if inst_path.is_dir() {
            // Goldberg local_save.txt (peut être à la racine ou dans un sous-dossier binaire)
            for entry in WalkDir::new(inst_path).max_depth(3).into_iter().flatten() {
                let fname = entry.file_name().to_string_lossy();
                if fname.eq_ignore_ascii_case("local_save.txt") && entry.file_type().is_file() {
                    if let Ok(content) = fs::read_to_string(entry.path()) {
                        let rel = content.trim();
                        if !rel.is_empty() {
                            let target = entry
                                .path()
                                .parent()
                                .unwrap_or(inst_path)
                                .join(rel);
                            if target.exists() {
                                found.push((
                                    target,
                                    "emulator".to_string(),
                                    "Goldberg (local_save.txt)".to_string(),
                                ));
                            }
                        }
                    }
                } else if fname.eq_ignore_ascii_case("tenoke.ini") && entry.file_type().is_file() {
                    let parent = entry.path().parent().unwrap_or(inst_path);
                    let steam_data = parent.join("SteamData");
                    if steam_data.exists() {
                        found.push((steam_data, "emulator".to_string(), "TENOKE".to_string()));
                    }
                }
            }

            // Sous-dossiers locaux classiques de sauvegardes dans installPath
            for sub in ["Saves", "SaveGames", "Saved\\SaveGames", "save", "saves"] {
                let candidate = inst_path.join(sub);
                if candidate.is_dir() {
                    found.push((
                        candidate,
                        "emulator".to_string(),
                        "Dossier du jeu".to_string(),
                    ));
                }
            }
        }
    }

    found
}

// =============================================================================
// Couche 3 : Heuristique rapide sur les dossiers Windows standards
// =============================================================================

fn detect_heuristic_saves(
    title: &str,
    developer: Option<&str>,
    env: &WinEnvPaths,
) -> Vec<(PathBuf, String)> {
    let norm_title = normalize_name(title);
    if norm_title.len() < 3 {
        return Vec::new();
    }
    let norm_dev = developer.map(normalize_name).filter(|d| d.len() >= 3);

    let mut roots: Vec<(PathBuf, &str)> = Vec::new();
    for doc in &env.documents {
        let p = PathBuf::from(doc);
        roots.push((p.join("My Games"), "Documents\\My Games"));
        roots.push((p, "Documents"));
    }
    if let Some(ref sg) = env.saved_games {
        roots.push((PathBuf::from(sg), "Saved Games"));
    }
    if let Some(ref ad) = env.app_data {
        roots.push((PathBuf::from(ad), "AppData\\Roaming"));
    }
    if let Some(ref lad) = env.local_app_data {
        roots.push((PathBuf::from(lad), "AppData\\Local"));
    }
    if let Some(ref low) = env.local_app_data_low {
        roots.push((PathBuf::from(low), "AppData\\LocalLow"));
    }

    let mut matches = Vec::new();
    for (root, root_label) in roots {
        let Ok(read_dir) = fs::read_dir(&root) else {
            continue;
        };
        for entry in read_dir.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            let norm_entry = normalize_name(&name);
            if norm_entry.len() < 3 {
                continue;
            }

            if norm_entry == norm_title
                || (norm_title.len() >= 5 && norm_entry.contains(&norm_title))
                || (norm_entry.len() >= 5 && norm_title.contains(&norm_entry))
            {
                matches.push((path, format!("Heuristique ({root_label})")));
                continue;
            }

            // Niveau 2 : <Developer>/<GameTitle> (très fréquent dans LocalLow / Unity et AppData)
            if let Some(ref dev) = norm_dev {
                if norm_entry == *dev || norm_entry.contains(dev) {
                    if let Ok(sub_dir) = fs::read_dir(&path) {
                        for sub in sub_dir.flatten() {
                            let sub_path = sub.path();
                            if !sub_path.is_dir() {
                                continue;
                            }
                            let sub_norm = normalize_name(&sub.file_name().to_string_lossy());
                            if sub_norm == norm_title
                                || (norm_title.len() >= 5 && sub_norm.contains(&norm_title))
                            {
                                matches.push((sub_path, format!("Heuristique ({root_label})")));
                            }
                        }
                    }
                }
            }
        }
    }

    matches
}

// =============================================================================
// Commandes Tauri publiques
// =============================================================================

#[tauri::command]
pub async fn saves_refresh_manifest() -> Result<usize, String> {
    ensure_manifest_loaded(true).await?;
    let count = manifest_lock()
        .read()
        .ok()
        .and_then(|g| g.as_ref().map(|m| m.entries.len()))
        .unwrap_or(0);
    Ok(count)
}

#[tauri::command]
pub async fn saves_detect_for_game(
    title: String,
    steam_app_id: Option<u64>,
    developer: Option<String>,
    install_path: Option<String>,
    custom_save_path: Option<String>,
) -> Result<Vec<DetectedSaveLocation>, String> {
    // Charger le manifeste en arrière-plan (ne bloque pas la détection émulateur/heuristique en cas d'erreur réseau)
    let _ = ensure_manifest_loaded(false).await;

    let result = tokio::task::spawn_blocking(move || {
        let env = WinEnvPaths::detect();
        let mut seen = HashSet::new();
        let mut locations: Vec<DetectedSaveLocation> = Vec::new();

        fn push_loc(
            locations: &mut Vec<DetectedSaveLocation>,
            seen: &mut HashSet<String>,
            path: PathBuf,
            source: &str,
            label: String,
            confidence: &str,
        ) {
            let key = canonical_dedup_key(&path);
            if key.is_empty() || !seen.insert(key) {
                return;
            }
            let (exists, file_count, total_bytes, last_modified_ms) = inspect_path_stats(&path);
            locations.push(DetectedSaveLocation {
                path: path.to_string_lossy().to_string(),
                source: source.to_string(),
                label,
                confidence: confidence.to_string(),
                exists,
                file_count,
                total_bytes,
                last_modified_ms,
            });
        }

        // 0. Chemin manuel défini par l'utilisateur (toujours en tête)
        if let Some(ref custom) = custom_save_path {
            let trimmed = custom.trim();
            if !trimmed.is_empty() {
                push_loc(
                    &mut locations,
                    &mut seen,
                    PathBuf::from(trimmed),
                    "custom",
                    "Dossier personnalisé".to_string(),
                    "exact",
                );
            }
        }

        // 1. Couche 1 : Manifeste Ludusavi (PCGamingWiki)
        let manifest_rules: Vec<ManifestFileRule> = manifest_lock()
            .read()
            .ok()
            .and_then(|guard| {
                let idx_map = guard.as_ref()?;
                let entry_idx = steam_app_id
                    .and_then(|id| idx_map.by_steam_id.get(&id).copied())
                    .or_else(|| {
                        install_path.as_deref().and_then(|p| {
                            let folder = Path::new(p).file_name()?.to_string_lossy();
                            let norm = normalize_name(&folder);
                            idx_map.by_install_dir.get(&norm)?.first().copied()
                        })
                    })
                    .or_else(|| {
                        let norm = normalize_name(&title);
                        idx_map.by_title.get(&norm).copied()
                    })?;
                Some(idx_map.entries[entry_idx].rules.clone())
            })
            .unwrap_or_default();

        let mut expected_missing: Vec<PathBuf> = Vec::new();
        for rule in &manifest_rules {
            if !rule.is_save {
                continue;
            }
            let expanded = expand_ludusavi_pattern(&rule.pattern, &env, install_path.as_deref());
            for pattern in expanded {
                for (candidate, exists) in resolve_candidate_paths(&pattern) {
                    if exists {
                        push_loc(
                            &mut locations,
                            &mut seen,
                            candidate,
                            "pcgamingwiki",
                            "PCGamingWiki".to_string(),
                            "exact",
                        );
                    } else if expected_missing.len() < 4 {
                        expected_missing.push(candidate);
                    }
                }
            }
        }

        // 2. Couche 2 : Steam officiel + Émulateurs / Repacks
        for (p, source, label) in
            detect_emulator_and_steam_saves(steam_app_id, install_path.as_deref(), &env)
        {
            push_loc(&mut locations, &mut seen, p, &source, label, "high");
        }

        // 3. Couche 3 : Heuristique locale si aucun dossier existant n'a encore été trouvé
        let has_existing = locations.iter().any(|l| l.exists);
        if !has_existing {
            for (p, label) in detect_heuristic_saves(&title, developer.as_deref(), &env) {
                push_loc(&mut locations, &mut seen, p, "heuristic", label, "medium");
            }
        }

        // Si toujours aucun dossier existant, inclure les emplacements attendus PCGamingWiki (jeu pas encore lancé)
        if !locations.iter().any(|l| l.exists) {
            for p in expected_missing {
                push_loc(
                    &mut locations,
                    &mut seen,
                    p,
                    "pcgamingwiki",
                    "PCGamingWiki (attendu)".to_string(),
                    "exact",
                );
            }
        }

        // Tri : custom > existants > confiance > dernière modif décroissante
        locations.sort_by(|a, b| {
            let rank = |l: &DetectedSaveLocation| -> u8 {
                if l.source == "custom" {
                    0
                } else if l.exists {
                    match l.confidence.as_str() {
                        "exact" => 1,
                        "high" => 2,
                        _ => 3,
                    }
                } else {
                    4
                }
            };
            rank(a)
                .cmp(&rank(b))
                .then_with(|| b.last_modified_ms.cmp(&a.last_modified_ms))
        });

        locations
    })
    .await
    .map_err(|e| format!("Erreur détection sauvegardes: {e}"))?;

    Ok(result)
}

#[tauri::command]
pub fn saves_open_folder(path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Err(format!("Le dossier n'existe pas : {path}"));
    }
    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        if target.is_file() {
            Command::new("explorer")
                .arg(format!("/select,{}", target.to_string_lossy()))
                .spawn()
                .map_err(|e| format!("Impossible d'ouvrir l'Explorateur: {e}"))?;
        } else {
            Command::new("explorer")
                .arg(&target)
                .spawn()
                .map_err(|e| format!("Impossible d'ouvrir l'Explorateur: {e}"))?;
        }
    }
    Ok(())
}

pub(crate) fn create_zip_from_path(source: &Path, dest_zip: &Path) -> Result<(u64, u64), String> {
    if !source.exists() {
        return Err(format!("Source introuvable : {}", source.display()));
    }
    if let Some(parent) = dest_zip.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Impossible de créer le dossier destination: {e}"))?;
    }

    let file = File::create(dest_zip)
        .map_err(|e| format!("Impossible de créer l'archive ZIP: {e}"))?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut file_count: u64 = 0;
    let mut total_bytes: u64 = 0;
    let mut buf = Vec::new();

    if source.is_file() {
        let name = source
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("save.dat");
        zip.start_file(name, options).map_err(|e| e.to_string())?;
        let mut f = File::open(source).map_err(|e| e.to_string())?;
        buf.clear();
        f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        zip.write_all(&buf).map_err(|e| e.to_string())?;
        file_count = 1;
        total_bytes = buf.len() as u64;
    } else {
        for entry in WalkDir::new(source).into_iter().flatten() {
            let entry_path = entry.path();
            if entry_path == source {
                continue;
            }
            let rel = entry_path
                .strip_prefix(source)
                .map_err(|e| e.to_string())?;
            let zip_name = rel.to_string_lossy().replace('\\', "/");

            if entry.file_type().is_dir() {
                let dir_name = if zip_name.ends_with('/') {
                    zip_name
                } else {
                    format!("{zip_name}/")
                };
                zip.add_directory(dir_name, options)
                    .map_err(|e| e.to_string())?;
            } else if entry.file_type().is_file() {
                zip.start_file(&zip_name, options)
                    .map_err(|e| e.to_string())?;
                let mut f = File::open(entry_path).map_err(|e| e.to_string())?;
                buf.clear();
                f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
                zip.write_all(&buf).map_err(|e| e.to_string())?;
                file_count += 1;
                total_bytes = total_bytes.saturating_add(buf.len() as u64);
            }
        }
    }

    zip.finish().map_err(|e| e.to_string())?;
    Ok((file_count, total_bytes))
}

#[tauri::command]
pub async fn saves_backup_zip(
    source_path: String,
    dest_zip_path: String,
) -> Result<SaveBackupResult, String> {
    tokio::task::spawn_blocking(move || {
        let (file_count, total_bytes) =
            create_zip_from_path(Path::new(&source_path), Path::new(&dest_zip_path))?;
        Ok(SaveBackupResult {
            zip_path: dest_zip_path,
            file_count,
            total_bytes,
        })
    })
    .await
    .map_err(|e| format!("Erreur backup ZIP: {e}"))?
}

pub(crate) fn compute_dir_content_hash(source: &Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};

    if !source.exists() {
        return Err(format!("Source introuvable : {}", source.display()));
    }

    let mut files: Vec<(String, PathBuf)> = Vec::new();
    if source.is_file() {
        let name = source
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("save.dat")
            .to_string();
        files.push((name, source.to_path_buf()));
    } else {
        for entry in WalkDir::new(source).into_iter().flatten() {
            if !entry.file_type().is_file() {
                continue;
            }
            let p = entry.path();
            let Ok(rel) = p.strip_prefix(source) else {
                continue;
            };
            let rel_norm = rel.to_string_lossy().replace('\\', "/");
            files.push((rel_norm, p.to_path_buf()));
        }
    }

    files.sort_by(|a, b| a.0.cmp(&b.0));

    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];

    for (rel_norm, full_path) in files {
        hasher.update(rel_norm.as_bytes());
        hasher.update([0u8]);
        let mut f = File::open(&full_path)
            .map_err(|e| format!("Erreur lecture fichier pour hash ({}): {e}", rel_norm))?;
        loop {
            let n = f
                .read(&mut buf)
                .map_err(|e| format!("Erreur lecture flux ({}): {e}", rel_norm))?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        hasher.update([0xffu8]);
    }

    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{b:02x}")).collect())
}

pub(crate) fn restore_zip_to_dir(src_zip: &Path, dst: &Path) -> Result<SaveRestoreResult, String> {
    if !src_zip.is_file() {
        return Err(format!("Archive ZIP introuvable : {}", src_zip.display()));
    }

    // Sauvegarde de sécurité avant écrasement si le dossier cible contient déjà des fichiers
    let safety_backup_path = if dst.exists() && inspect_path_stats(dst).1 > 0 {
        let stamp = Utc::now().format("%Y%m%d-%H%M%S");
        let backup_file = pre_restore_backup_dir().join(format!("pre-restore-{stamp}.zip"));
        if create_zip_from_path(dst, &backup_file).is_ok() {
            Some(backup_file.to_string_lossy().to_string())
        } else {
            None
        }
    } else {
        None
    };

    let extract_dir = if dst.is_file() {
        dst.parent().unwrap_or(dst)
    } else {
        dst
    };
    fs::create_dir_all(extract_dir)
        .map_err(|e| format!("Impossible de créer le dossier cible: {e}"))?;

    let file = File::open(src_zip).map_err(|e| format!("Erreur ouverture ZIP: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("Archive ZIP invalide: {e}"))?;

    let mut file_count: u64 = 0;
    let mut total_bytes: u64 = 0;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(enclosed) = entry.enclosed_name() else {
            continue; // Protection Zip Slip
        };
        let out_path = extract_dir.join(enclosed);

        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| e.to_string())?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut out_file = File::create(&out_path).map_err(|e| e.to_string())?;
            let written = io::copy(&mut entry, &mut out_file).map_err(|e| e.to_string())?;
            file_count += 1;
            total_bytes = total_bytes.saturating_add(written);
        }
    }

    Ok(SaveRestoreResult {
        target_dir: dst.to_string_lossy().to_string(),
        file_count,
        total_bytes,
        safety_backup_path,
    })
}

#[tauri::command]
pub async fn saves_restore_zip(
    zip_path: String,
    target_dir: String,
) -> Result<SaveRestoreResult, String> {
    tokio::task::spawn_blocking(move || restore_zip_to_dir(Path::new(&zip_path), Path::new(&target_dir)))
        .await
        .map_err(|e| format!("Erreur restauration ZIP: {e}"))?
}

// =============================================================================
// Tests unitaires
// =============================================================================

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_name() {
        assert_eq!(normalize_name("Cyberpunk 2077: Phantom Liberty"), "cyberpunk2077phantomliberty");
        assert_eq!(normalize_name("ELDEN RING"), "eldenring");
    }

    #[test]
    fn test_parse_manifest_and_expand_placeholders() {
        let yaml = r#"
Cyberpunk 2077:
  files:
    <home>/Saved Games/CD Projekt Red/Cyberpunk 2077:
      tags:
        - save
    <winAppData>/IgnoreLinuxOnly:
      when:
        - os: linux
      tags:
        - save
  steam:
    id: 1091500
  installDir:
    Cyberpunk 2077: {}
"#;
        let idx = parse_manifest_yaml(yaml).expect("parse yaml");
        assert_eq!(idx.by_steam_id.get(&1091500), Some(&0));
        assert_eq!(idx.entries[0].rules.len(), 1);

        let env = WinEnvPaths {
            home: Some(r"C:\Users\Test".to_string()),
            documents: vec![r"C:\Users\Test\Documents".to_string()],
            saved_games: Some(r"C:\Users\Test\Saved Games".to_string()),
            app_data: Some(r"C:\Users\Test\AppData\Roaming".to_string()),
            local_app_data: Some(r"C:\Users\Test\AppData\Local".to_string()),
            local_app_data_low: Some(r"C:\Users\Test\AppData\LocalLow".to_string()),
            public_dir: Some(r"C:\Users\Public".to_string()),
            program_data: Some(r"C:\ProgramData".to_string()),
            win_dir: Some(r"C:\Windows".to_string()),
            username: Some("Test".to_string()),
            steam_install: Some(r"C:\Program Files (x86)\Steam".to_string()),
        };

        let expanded = expand_ludusavi_pattern(
            &idx.entries[0].rules[0].pattern,
            &env,
            Some(r"D:\Games\Cyberpunk 2077"),
        );
        assert_eq!(expanded, vec![r"C:\Users\Test\Saved Games\CD Projekt Red\Cyberpunk 2077"]);
    }

    #[test]
    fn test_zip_backup_and_restore_roundtrip() {
        let tmp = std::env::temp_dir().join(format!("gmcl_save_test_{}", uuid::Uuid::new_v4()));
        let src = tmp.join("src");
        let dst = tmp.join("dst");
        let zip_file = tmp.join("backup.zip");
        fs::create_dir_all(src.join("slot1")).unwrap();
        fs::write(src.join("slot1").join("save.dat"), b"hello-gmcl-save").unwrap();

        let (count, bytes) = create_zip_from_path(&src, &zip_file).unwrap();
        assert_eq!(count, 1);
        assert_eq!(bytes, 15);
        assert!(zip_file.exists());

        // Restore via sync helper test
        let rt = tokio::runtime::Runtime::new().unwrap();
        let res = rt
            .block_on(saves_restore_zip(
                zip_file.to_string_lossy().to_string(),
                dst.to_string_lossy().to_string(),
            ))
            .unwrap();
        assert_eq!(res.file_count, 1);
        assert_eq!(
            fs::read(dst.join("slot1").join("save.dat")).unwrap(),
            b"hello-gmcl-save"
        );

        let _ = fs::remove_dir_all(&tmp);
    }
}
