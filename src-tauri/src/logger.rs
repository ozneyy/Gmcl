use chrono::Local;
use regex::Regex;
use serde::Serialize;
use std::backtrace::Backtrace;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

const MAX_LOG_FILE_BYTES: u64 = 5 * 1024 * 1024; // 5 MiB
const MAX_ROTATED_FILES: usize = 3;

struct LoggerInner {
    file: File,
    path: PathBuf,
    dir: PathBuf,
    current_size: u64,
}

static LOGGER: OnceLock<Mutex<LoggerInner>> = OnceLock::new();
static REDACT_PATTERNS: OnceLock<Vec<(Regex, &'static str)>> = OnceLock::new();

fn redact_sensitive(input: &str) -> String {
    let patterns = REDACT_PATTERNS.get_or_init(|| {
        vec![
            (
                Regex::new(r"(?i)(authorization\s*[:=]\s*bearer\s+)[^\s,;\x22'\]]+").unwrap(),
                "${1}[REDACTED]",
            ),
            (
                Regex::new(r"(?i)(bearer\s+)[A-Za-z0-9._\-]{16,}").unwrap(),
                "${1}[REDACTED]",
            ),
            (
                Regex::new(r"(?i)([?&](?:apikey|api_key|token|auth_token|key|password|pass)=)[^&\s\x22']+").unwrap(),
                "${1}[REDACTED]",
            ),
            (
                Regex::new(r"(?i)(\x22(?:apiKey|api_key|token|accessToken|password)\x22\s*:\s*\x22)[^\x22]+(\x22)").unwrap(),
                "${1}[REDACTED]${2}",
            ),
        ]
    });

    let mut out = input.to_string();
    for (re, replacement) in patterns {
        if re.is_match(&out) {
            out = re.replace_all(&out, *replacement).into_owned();
        }
    }
    out
}

fn rotate_if_needed(inner: &mut LoggerInner) {
    if inner.current_size < MAX_LOG_FILE_BYTES {
        return;
    }

    let _ = inner.file.flush();

    // Rotate gmcl.2.log -> gmcl.3.log, gmcl.1.log -> gmcl.2.log, gmcl.log -> gmcl.1.log
    for idx in (1..MAX_ROTATED_FILES).rev() {
        let src = inner.dir.join(format!("gmcl.{idx}.log"));
        let dst = inner.dir.join(format!("gmcl.{}.log", idx + 1));
        if src.exists() {
            let _ = fs::remove_file(&dst);
            let _ = fs::rename(&src, &dst);
        }
    }

    let first_backup = inner.dir.join("gmcl.1.log");
    let _ = fs::remove_file(&first_backup);
    let _ = fs::rename(&inner.path, &first_backup);

    if let Ok(new_file) = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&inner.path)
    {
        inner.file = new_file;
        inner.current_size = 0;
    }
}

pub fn init(app_data_dir: &Path, app_version: &str) -> Result<PathBuf, String> {
    let logs_dir = app_data_dir.join("logs");
    fs::create_dir_all(&logs_dir)
        .map_err(|e| format!("Impossible de créer le dossier logs ({}): {e}", logs_dir.display()))?;

    let log_path = logs_dir.join("gmcl.log");
    let existing_size = fs::metadata(&log_path).map(|m| m.len()).unwrap_or(0);

    let file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|e| format!("Impossible d'ouvrir le fichier log ({}): {e}", log_path.display()))?;

    let inner = LoggerInner {
        file,
        path: log_path.clone(),
        dir: logs_dir,
        current_size: existing_size,
    };

    let _ = LOGGER.set(Mutex::new(inner));

    write_session_header(app_version, &log_path);
    install_panic_hook();

    Ok(log_path)
}

fn write_session_header(app_version: &str, log_path: &Path) {
    let ts = Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
    let pid = std::process::id();
    let header = format!(
        "\n================================================================================\n\
         {ts} [INFO] [app] === Démarrage Gmcl v{app_version} | OS={} ARCH={} | PID={pid} ===\n\
         {ts} [INFO] [app] Fichier log: {}\n\
         ================================================================================\n",
        std::env::consts::OS,
        std::env::consts::ARCH,
        log_path.display()
    );
    write_raw(&header);
}

fn install_panic_hook() {
    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "unknown".to_string());
        let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "panic payload non-string".to_string()
        };
        let bt = Backtrace::force_capture();
        log_entry(
            "FATAL",
            "panic",
            &format!("PANIC à {location}: {payload}\nBacktrace:\n{bt}"),
        );
        prev_hook(info);
    }));
}

fn write_raw(text: &str) {
    if let Some(mutex) = LOGGER.get() {
        if let Ok(mut guard) = mutex.lock() {
            rotate_if_needed(&mut guard);
            if guard.file.write_all(text.as_bytes()).is_ok() {
                let _ = guard.file.flush();
                guard.current_size += text.len() as u64;
            }
        }
    }
}

pub fn log_entry(level: &str, target: &str, message: &str) {
    let ts = Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
    let lvl = match level.to_ascii_uppercase().as_str() {
        "TRACE" => "TRACE",
        "DEBUG" => "DEBUG",
        "INFO" => "INFO",
        "WARN" | "WARNING" => "WARN",
        "ERROR" | "ERR" => "ERROR",
        "FATAL" => "FATAL",
        _ => "INFO",
    };
    let clean_msg = redact_sensitive(message);
    let line = format!("{ts} [{lvl:<5}] [{target}] {clean_msg}\n");

    #[cfg(debug_assertions)]
    {
        eprint!("{line}");
    }

    write_raw(&line);
}

#[macro_export]
macro_rules! log_debug {
    ($target:expr, $($arg:tt)*) => {
        $crate::logger::log_entry("DEBUG", $target, &format!($($arg)*))
    };
}

#[macro_export]
macro_rules! log_info {
    ($target:expr, $($arg:tt)*) => {
        $crate::logger::log_entry("INFO", $target, &format!($($arg)*))
    };
}

#[macro_export]
macro_rules! log_warn {
    ($target:expr, $($arg:tt)*) => {
        $crate::logger::log_entry("WARN", $target, &format!($($arg)*))
    };
}

#[macro_export]
macro_rules! log_error {
    ($target:expr, $($arg:tt)*) => {
        $crate::logger::log_entry("ERROR", $target, &format!($($arg)*))
    };
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogInfo {
    pub path: String,
    pub dir: String,
    pub size_bytes: u64,
    pub line_count: usize,
}

#[tauri::command]
pub fn log_write(level: String, target: String, message: String, details: Option<String>) {
    let full_msg = match details {
        Some(d) if !d.trim().is_empty() => format!("{message} | {d}"),
        _ => message,
    };
    log_entry(&level, &target, &full_msg);
}

#[tauri::command]
pub fn log_get_info() -> Result<LogInfo, String> {
    let mutex = LOGGER
        .get()
        .ok_or_else(|| "Le système de logs n'est pas initialisé".to_string())?;
    let guard = mutex
        .lock()
        .map_err(|_| "Impossible de verrouiller le logger".to_string())?;

    let path = guard.path.clone();
    let dir = guard.dir.clone();
    drop(guard);

    let size_bytes = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let line_count = File::open(&path)
        .map(|f| BufReader::new(f).lines().count())
        .unwrap_or(0);

    Ok(LogInfo {
        path: path.to_string_lossy().to_string(),
        dir: dir.to_string_lossy().to_string(),
        size_bytes,
        line_count,
    })
}

#[tauri::command]
pub fn log_read_recent(
    max_lines: Option<usize>,
    level_filter: Option<String>,
) -> Result<Vec<String>, String> {
    let mutex = LOGGER
        .get()
        .ok_or_else(|| "Le système de logs n'est pas initialisé".to_string())?;
    let path = {
        let guard = mutex
            .lock()
            .map_err(|_| "Impossible de verrouiller le logger".to_string())?;
        guard.path.clone()
    };

    let file = File::open(&path)
        .map_err(|e| format!("Impossible de lire le fichier log: {e}"))?;
    let reader = BufReader::new(file);
    let limit = max_lines.unwrap_or(200).clamp(10, 2000);
    let filter_upper = level_filter
        .map(|s| s.trim().to_ascii_uppercase())
        .filter(|s| !s.is_empty() && s != "ALL");

    let mut lines: Vec<String> = Vec::new();
    for line in reader.lines().map_while(Result::ok) {
        if let Some(ref lvl) = filter_upper {
            let tag = format!("[{lvl:<5}]");
            let tag_trimmed = format!("[{lvl}]");
            if !line.contains(&tag) && !line.contains(&tag_trimmed) {
                continue;
            }
        }
        lines.push(line);
    }

    if lines.len() > limit {
        let start = lines.len() - limit;
        Ok(lines.split_off(start))
    } else {
        Ok(lines)
    }
}

#[tauri::command]
pub fn log_clear(app: tauri::AppHandle) -> Result<(), String> {
    let mutex = LOGGER
        .get()
        .ok_or_else(|| "Le système de logs n'est pas initialisé".to_string())?;
    let mut guard = mutex
        .lock()
        .map_err(|_| "Impossible de verrouiller le logger".to_string())?;

    let path = guard.path.clone();
    guard.file = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(&path)
        .map_err(|e| format!("Impossible de vider le fichier log: {e}"))?;
    guard.current_size = 0;
    drop(guard);

    let version = app.package_info().version.to_string();
    write_session_header(&version, &path);
    log_entry("INFO", "app", "Fichier log vidé par l'utilisateur");
    Ok(())
}

#[tauri::command]
pub fn log_open_folder() -> Result<(), String> {
    let mutex = LOGGER
        .get()
        .ok_or_else(|| "Le système de logs n'est pas initialisé".to_string())?;
    let (path, dir) = {
        let guard = mutex
            .lock()
            .map_err(|_| "Impossible de verrouiller le logger".to_string())?;
        (guard.path.clone(), guard.dir.clone())
    };

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let arg = format!("/select,{}", path.to_string_lossy());
        std::process::Command::new("explorer.exe")
            .arg(arg)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Impossible d'ouvrir l'Explorateur ({}): {e}", dir.display()))?;
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Impossible d'ouvrir Finder: {e}"))?;
        Ok(())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Impossible d'ouvrir le dossier logs: {e}"))?;
        Ok(())
    }
}
