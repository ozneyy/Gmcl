use crate::fps_overlay::{
    FpsOverlayConfig, NativeOverlayHandle, OverlayRenderPayload, OverlayScope,
};
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const WINDOW_SECS: f64 = 0.5;
const MAX_SAMPLES_PER_PID: usize = 600;

/// Processus système / UI à ne jamais considérer comme un jeu au premier plan.
const OVERLAY_IGNORED_EXES: &[&str] = &[
    "gmcl.exe",
    "explorer.exe",
    "dwm.exe",
    "searchhost.exe",
    "startmenuexperiencehost.exe",
    "shellexperiencehost.exe",
    "applicationframehost.exe",
    "lockapp.exe",
    "taskmgr.exe",
    "code.exe",
    "chrome.exe",
    "msedge.exe",
    "firefox.exe",
    "brave.exe",
    "opera.exe",
    "discord.exe",
    "steamwebhelper.exe",
    "presentmon.exe",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FpsMonitorStatus {
    pub presentmon_found: bool,
    pub has_etw_permission: bool,
    pub is_running: bool,
    pub active_game_session: bool,
}

#[derive(Debug, Clone, Default)]
pub struct FpsMetrics {
    pub fps: f32,
    pub one_percent_low: f32,
    pub frametime_ms: f32,
}

/// Indices des colonnes CSV résolus dynamiquement depuis l'en-tête PresentMon (v1 & v2).
#[derive(Debug, Clone, Default)]
struct CsvColumns {
    application: Option<usize>,
    process_id: Option<usize>,
    frame_time_ms: Option<usize>,
    dropped: Option<usize>,
}

impl CsvColumns {
    fn from_header(header_line: &str) -> Self {
        let mut cols = Self::default();
        let mut fallback_ms_between_presents = None;
        for (idx, raw) in header_line.split(',').enumerate() {
            let name = raw.trim().to_ascii_lowercase();
            match name.as_str() {
                "application" => cols.application = Some(idx),
                "processid" => cols.process_id = Some(idx),
                // PresentMon v2 : FrameTime ou MsBetweenDisplayChange ; v1 : msBetweenPresents
                "frametime" => cols.frame_time_ms = Some(idx),
                "msbetweenpresents" => fallback_ms_between_presents = Some(idx),
                "dropped" => cols.dropped = Some(idx),
                _ => {}
            }
        }
        if cols.frame_time_ms.is_none() {
            cols.frame_time_ms = fallback_ms_between_presents;
        }
        cols
    }

    fn is_valid(&self) -> bool {
        self.process_id.is_some() && self.frame_time_ms.is_some()
    }
}

/// Fenêtre glissante par PID pour calculer FPS moyen, 1% Low et Frametime.
#[derive(Debug, Default)]
struct PidFrameWindow {
    samples: VecDeque<(Instant, f64)>,
}

impl PidFrameWindow {
    fn push(&mut self, now: Instant, frame_ms: f64) {
        if !frame_ms.is_finite() || frame_ms <= 0.05 || frame_ms > 5000.0 {
            return;
        }
        self.samples.push_back((now, frame_ms));
        while self.samples.len() > MAX_SAMPLES_PER_PID {
            self.samples.pop_front();
        }
        let cutoff = now - Duration::from_secs_f64(WINDOW_SECS);
        while let Some((ts, _)) = self.samples.front() {
            if *ts < cutoff && self.samples.len() > 2 {
                self.samples.pop_front();
            } else {
                break;
            }
        }
    }

    fn compute(&self, now: Instant) -> Option<FpsMetrics> {
        let cutoff = now - Duration::from_secs_f64(WINDOW_SECS * 2.0);
        let mut values: Vec<f64> = self
            .samples
            .iter()
            .filter(|(ts, _)| *ts >= cutoff)
            .map(|(_, ms)| *ms)
            .collect();
        if values.is_empty() {
            return None;
        }

        let sum: f64 = values.iter().sum();
        let avg_ms = sum / values.len() as f64;
        if avg_ms <= 0.0 {
            return None;
        }

        // 1% Low = moyenne du pire 1 % des frametimes (ou du pire échantillon si < 100 frames)
        values.sort_by(|a, b| b.partial_cmp(a).unwrap_or(std::cmp::Ordering::Equal));
        let worst_count = ((values.len() as f64) * 0.01).ceil().max(1.0) as usize;
        let worst_avg_ms: f64 =
            values.iter().take(worst_count).sum::<f64>() / worst_count as f64;

        Some(FpsMetrics {
            fps: (1000.0 / avg_ms) as f32,
            one_percent_low: (1000.0 / worst_avg_ms.max(avg_ms)) as f32,
            frametime_ms: avg_ms as f32,
        })
    }
}

struct ParsedCsvRow {
    pid: u32,
    frame_ms: f64,
    dropped: bool,
}

fn parse_csv_row(line: &str, cols: &CsvColumns) -> Option<ParsedCsvRow> {
    let fields: Vec<&str> = line.split(',').collect();
    let pid_idx = cols.process_id?;
    let ms_idx = cols.frame_time_ms?;

    let pid: u32 = fields.get(pid_idx)?.trim().parse().ok()?;
    let frame_ms: f64 = fields.get(ms_idx)?.trim().parse().ok()?;
    let dropped = cols
        .dropped
        .and_then(|i| fields.get(i))
        .map(|v| {
            let t = v.trim();
            t == "1" || t.eq_ignore_ascii_case("true")
        })
        .unwrap_or(false);

    Some(ParsedCsvRow {
        pid,
        frame_ms,
        dropped,
    })
}

pub struct FpsMonitorState {
    config: Arc<Mutex<FpsOverlayConfig>>,
    overlay: Arc<NativeOverlayHandle>,
    game_session_active: Arc<AtomicBool>,
    monitor_running: Arc<AtomicBool>,
    preview_until: Arc<Mutex<Option<Instant>>>,
    stop_flag: Arc<AtomicBool>,
    child_pid: Arc<Mutex<Option<u32>>>,
}

impl FpsMonitorState {
    pub fn new() -> Self {
        Self {
            config: Arc::new(Mutex::new(FpsOverlayConfig::default())),
            overlay: Arc::new(NativeOverlayHandle::spawn()),
            game_session_active: Arc::new(AtomicBool::new(false)),
            monitor_running: Arc::new(AtomicBool::new(false)),
            preview_until: Arc::new(Mutex::new(None)),
            stop_flag: Arc::new(AtomicBool::new(false)),
            child_pid: Arc::new(Mutex::new(None)),
        }
    }

    pub fn update_config(&self, app: &AppHandle, new_cfg: FpsOverlayConfig) {
        let hotkey_enabled = new_cfg.enabled && new_cfg.hotkey_enabled;
        if let Ok(mut guard) = self.config.lock() {
            *guard = new_cfg;
        }
        self.overlay.sync_hotkey(hotkey_enabled);
        self.reconcile(app);
    }

    pub fn on_game_started(&self, app: &AppHandle) {
        self.game_session_active.store(true, Ordering::Release);
        self.overlay.set_user_hidden(false);
        self.reconcile(app);
    }

    pub fn on_game_stopped(&self, app: &AppHandle) {
        self.game_session_active.store(false, Ordering::Release);
        self.reconcile(app);
    }

    pub fn trigger_preview(&self, duration_secs: u64) {
        let cfg = self
            .config
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let until = Instant::now() + Duration::from_secs(duration_secs);
        if let Ok(mut guard) = self.preview_until.lock() {
            *guard = Some(until);
        }

        self.overlay.set_user_hidden(false);
        self.overlay.update(OverlayRenderPayload {
            visible: true,
            fps: 144.0,
            one_percent_low: 128.0,
            frametime_ms: 6.9,
            target_rect: None,
            config: cfg,
        });

        let overlay = self.overlay.clone();
        let preview_until = self.preview_until.clone();
        let monitor_running = self.monitor_running.clone();
        let config = self.config.clone();

        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(duration_secs)).await;
            let still_expired = preview_until
                .lock()
                .ok()
                .and_then(|g| *g)
                .map(|t| Instant::now() >= t)
                .unwrap_or(true);
            if still_expired {
                if let Ok(mut guard) = preview_until.lock() {
                    *guard = None;
                }
                if !monitor_running.load(Ordering::Acquire) {
                    let cfg = config.lock().map(|g| g.clone()).unwrap_or_default();
                    overlay.update(OverlayRenderPayload {
                        visible: false,
                        config: cfg,
                        ..Default::default()
                    });
                }
            }
        });
    }

    pub fn get_status(&self, app: &AppHandle) -> FpsMonitorStatus {
        FpsMonitorStatus {
            presentmon_found: resolve_presentmon_binary(app).is_some(),
            has_etw_permission: check_etw_permission(),
            is_running: self.monitor_running.load(Ordering::Acquire),
            active_game_session: self.game_session_active.load(Ordering::Acquire),
        }
    }

    pub fn shutdown(&self) {
        self.stop_flag.store(true, Ordering::Release);
        kill_child_pid(&self.child_pid);
        self.overlay.shutdown();
    }

    fn should_be_running(&self) -> bool {
        let cfg = match self.config.lock() {
            Ok(g) => g.clone(),
            Err(_) => return false,
        };
        if !cfg.enabled {
            return false;
        }
        match cfg.scope {
            OverlayScope::All => true,
            OverlayScope::Gmcl => self.game_session_active.load(Ordering::Acquire),
        }
    }

    fn reconcile(&self, app: &AppHandle) {
        let want_run = self.should_be_running();
        let is_running = self.monitor_running.load(Ordering::Acquire);

        if want_run && !is_running {
            let Some(bin_path) = resolve_presentmon_binary(app) else {
                return;
            };
            self.stop_flag.store(false, Ordering::Release);
            self.monitor_running.store(true, Ordering::Release);
            self.spawn_monitor_task(bin_path);
        } else if !want_run && is_running {
            self.stop_flag.store(true, Ordering::Release);
            kill_child_pid(&self.child_pid);
            let cfg = self.config.lock().map(|g| g.clone()).unwrap_or_default();
            self.overlay.update(OverlayRenderPayload {
                visible: false,
                config: cfg,
                ..Default::default()
            });
        } else if !want_run {
            let cfg = self.config.lock().map(|g| g.clone()).unwrap_or_default();
            let in_preview = self
                .preview_until
                .lock()
                .ok()
                .and_then(|g| *g)
                .map(|t| Instant::now() < t)
                .unwrap_or(false);
            if !in_preview {
                self.overlay.update(OverlayRenderPayload {
                    visible: false,
                    config: cfg,
                    ..Default::default()
                });
            }
        }
    }

    fn spawn_monitor_task(&self, bin_path: PathBuf) {
        let config = self.config.clone();
        let overlay = self.overlay.clone();
        let monitor_running = self.monitor_running.clone();
        let stop_flag = self.stop_flag.clone();
        let child_pid = self.child_pid.clone();
        let preview_until = self.preview_until.clone();

        tauri::async_runtime::spawn(async move {
            let mut cmd = Command::new(&bin_path);
            cmd.args([
                "--output_stdout",
                "--no_console_stats",
                "--exclude_dropped",
                "--no_track_input",
                "--no_track_gpu",
                "--v2_metrics",
                "--session_name",
                "GmclFpsMonitor",
                "--stop_existing_session",
                "--exclude",
                "explorer.exe",
                "--exclude",
                "dwm.exe",
                "--exclude",
                "gmcl.exe",
            ]);
            cmd.stdout(std::process::Stdio::piped());
            cmd.stderr(std::process::Stdio::null());
            cmd.stdin(std::process::Stdio::null());

            #[cfg(windows)]
            {
                cmd.creation_flags(CREATE_NO_WINDOW);
            }

            let mut child: Child = match cmd.spawn() {
                Ok(c) => c,
                Err(_) => {
                    monitor_running.store(false, Ordering::Release);
                    return;
                }
            };

            if let Ok(mut pid_guard) = child_pid.lock() {
                *pid_guard = child.id();
            }

            let Some(stdout) = child.stdout.take() else {
                let _ = child.kill().await;
                monitor_running.store(false, Ordering::Release);
                return;
            };

            let mut lines = BufReader::new(stdout).lines();
            let mut cols = CsvColumns::default();
            let mut windows: HashMap<u32, PidFrameWindow> = HashMap::new();
            let mut last_push = Instant::now() - Duration::from_secs(1);

            loop {
                if stop_flag.load(Ordering::Acquire) {
                    break;
                }

                let read_res =
                    tokio::time::timeout(Duration::from_millis(350), lines.next_line()).await;

                match read_res {
                    Ok(Ok(Some(line))) => {
                        let trimmed = line.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        if !cols.is_valid() {
                            let parsed = CsvColumns::from_header(trimmed);
                            if parsed.is_valid() {
                                cols = parsed;
                            }
                            continue;
                        }

                        if let Some(row) = parse_csv_row(trimmed, &cols) {
                            if !row.dropped {
                                let now = Instant::now();
                                windows
                                    .entry(row.pid)
                                    .or_default()
                                    .push(now, row.frame_ms);
                            }
                        }
                    }
                    Ok(Ok(None)) | Ok(Err(_)) => {
                        break;
                    }
                    Err(_) => {
                        // Timeout 350ms : permet de masquer l'overlay si le jeu a perdu le focus ou ne rend plus
                    }
                }

                let now = Instant::now();
                if now.duration_since(last_push) >= Duration::from_millis(300) {
                    last_push = now;

                    let in_preview = preview_until
                        .lock()
                        .ok()
                        .and_then(|g| *g)
                        .map(|t| now < t)
                        .unwrap_or(false);
                    if in_preview {
                        continue;
                    }

                    let cfg = config.lock().map(|g| g.clone()).unwrap_or_default();
                    let fg = get_foreground_window_info();

                    let payload = if let Some((fg_pid, fg_exe, fg_rect)) = fg {
                        let ignored = OVERLAY_IGNORED_EXES
                            .iter()
                            .any(|ex| fg_exe.eq_ignore_ascii_case(ex));
                        if !ignored {
                            if let Some(metrics) =
                                windows.get(&fg_pid).and_then(|w| w.compute(now))
                            {
                                OverlayRenderPayload {
                                    visible: true,
                                    fps: metrics.fps,
                                    one_percent_low: metrics.one_percent_low,
                                    frametime_ms: metrics.frametime_ms,
                                    target_rect: Some(fg_rect),
                                    config: cfg,
                                }
                            } else {
                                OverlayRenderPayload {
                                    visible: false,
                                    config: cfg,
                                    ..Default::default()
                                }
                            }
                        } else {
                            OverlayRenderPayload {
                                visible: false,
                                config: cfg,
                                ..Default::default()
                            }
                        }
                    } else {
                        OverlayRenderPayload {
                            visible: false,
                            config: cfg,
                            ..Default::default()
                        }
                    };

                    overlay.update(payload);

                    // Nettoyage périodique des PID inactifs
                    if windows.len() > 24 {
                        windows.retain(|_, w| w.compute(now).is_some());
                    }
                }
            }

            let _ = child.kill().await;
            let _ = child.wait().await;
            if let Ok(mut pid_guard) = child_pid.lock() {
                *pid_guard = None;
            }
            monitor_running.store(false, Ordering::Release);

            let cfg = config.lock().map(|g| g.clone()).unwrap_or_default();
            overlay.update(OverlayRenderPayload {
                visible: false,
                config: cfg,
                ..Default::default()
            });
        });
    }
}

fn kill_child_pid(child_pid: &Arc<Mutex<Option<u32>>>) {
    let pid = child_pid.lock().ok().and_then(|mut g| g.take());
    if let Some(pid) = pid {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = std::process::Command::new("taskkill")
                .args(["/PID", &pid.to_string(), "/F", "/T"])
                .creation_flags(CREATE_NO_WINDOW)
                .status();
        }
        #[cfg(not(windows))]
        {
            let _ = pid;
        }
    }
}

pub fn resolve_presentmon_binary(app: &AppHandle) -> Option<PathBuf> {
    let candidates = [
        app.path()
            .resource_dir()
            .ok()
            .map(|d| d.join("PresentMon.exe")),
        app.path()
            .resource_dir()
            .ok()
            .map(|d| d.join("binaries").join("PresentMon.exe")),
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.join("PresentMon.exe"))),
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.join("binaries").join("PresentMon.exe"))),
        Some(PathBuf::from("src-tauri/binaries/PresentMon.exe")),
        Some(PathBuf::from("binaries/PresentMon.exe")),
    ];

    for c in candidates.into_iter().flatten() {
        if c.is_file() {
            return Some(c);
        }
    }
    None
}

#[cfg(windows)]
pub fn check_etw_permission() -> bool {
    use windows::Win32::Foundation::BOOL;
    use windows::Win32::Security::{
        AllocateAndInitializeSid, CheckTokenMembership, FreeSid, PSID, SECURITY_NT_AUTHORITY,
    };

    const SECURITY_BUILTIN_DOMAIN_RID: u32 = 0x0000_0020; // 32
    const DOMAIN_ALIAS_RID_ADMINS: u32 = 0x0000_0220; // 544 = S-1-5-32-544
    const DOMAIN_ALIAS_RID_PERF_LOG_USERS: u32 = 0x0000_022F; // 559 = S-1-5-32-559

    unsafe fn is_member_of(sub_auth1: u32) -> bool {
        let mut sid = PSID::default();
        let ok = AllocateAndInitializeSid(
            &SECURITY_NT_AUTHORITY,
            2,
            SECURITY_BUILTIN_DOMAIN_RID,
            sub_auth1,
            0,
            0,
            0,
            0,
            0,
            0,
            &mut sid,
        );
        if ok.is_err() {
            return false;
        }
        let mut is_member = BOOL(0);
        let check = CheckTokenMembership(None, sid, &mut is_member);
        let _ = FreeSid(sid);
        check.is_ok() && is_member.as_bool()
    }

    unsafe {
        is_member_of(DOMAIN_ALIAS_RID_ADMINS)
            || is_member_of(DOMAIN_ALIAS_RID_PERF_LOG_USERS)
    }
}

#[cfg(not(windows))]
pub fn check_etw_permission() -> bool {
    false
}

#[cfg(windows)]
pub fn grant_etw_permission_uac() -> Result<String, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;

    let username = std::env::var("USERNAME")
        .map_err(|_| "Impossible de déterminer le nom d'utilisateur Windows.".to_string())?;
    if username.trim().is_empty() || username.contains('"') {
        return Err("Nom d'utilisateur invalide.".to_string());
    }

    // Utilise le SID universel S-1-5-32-559 (Performance Log Users / Utilisateurs du journal de performances)
    // pour fonctionner quelle que soit la langue de Windows (FR, EN, etc.) !
    let ps_cmd = format!(
        "-NoProfile -WindowStyle Hidden -Command \"$g = ([System.Security.Principal.SecurityIdentifier]'S-1-5-32-559').Translate([System.Security.Principal.NTAccount]).Value.Split('\\')[-1]; net localgroup $g '{}' /add\"",
        username.replace('\'', "''")
    );

    let wide_params: Vec<u16> = std::ffi::OsStr::new(&ps_cmd)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    let hinst = unsafe {
        ShellExecuteW(
            HWND::default(),
            w!("runas"),
            w!("powershell.exe"),
            PCWSTR(wide_params.as_ptr()),
            PCWSTR::null(),
            SW_HIDE,
        )
    };

    if (hinst.0 as isize) <= 32 {
        return Err("Élévation UAC annulée ou refusée.".to_string());
    }

    Ok(
        "Autorisation ETW ajoutée (Performance Log Users). Reconnectez votre session Windows pour qu'elle prenne effet."
            .to_string(),
    )
}

#[cfg(not(windows))]
pub fn grant_etw_permission_uac() -> Result<String, String> {
    Err("Uniquement supporté sous Windows.".to_string())
}

#[cfg(windows)]
fn get_foreground_window_info() -> Option<(u32, String, (i32, i32, i32, i32))> {
    use windows::Win32::Foundation::{CloseHandle, RECT};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId,
    };

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return None;
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return None;
        }

        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return None;
        }
        if rect.right - rect.left < 160 || rect.bottom - rect.top < 120 {
            return None;
        }

        let mut exe_name = String::new();
        if let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            let mut buf = [0u16; 512];
            let mut len = buf.len() as u32;
            if QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                windows::core::PWSTR(buf.as_mut_ptr()),
                &mut len,
            )
            .is_ok()
            {
                let full = String::from_utf16_lossy(&buf[..len as usize]);
                if let Some(name) = Path::new(&full).file_name().and_then(|n| n.to_str()) {
                    exe_name = name.to_ascii_lowercase();
                }
            }
            let _ = CloseHandle(handle);
        }

        Some((pid, exe_name, (rect.left, rect.top, rect.right, rect.bottom)))
    }
}

#[cfg(not(windows))]
fn get_foreground_window_info() -> Option<(u32, String, (i32, i32, i32, i32))> {
    None
}

// ── Commandes Tauri ──────────────────────────────────────────────────────────

#[tauri::command]
pub fn fps_get_status(
    app: AppHandle,
    state: State<'_, Arc<FpsMonitorState>>,
) -> FpsMonitorStatus {
    state.get_status(&app)
}

#[tauri::command]
pub fn fps_update_config(
    config: FpsOverlayConfig,
    app: AppHandle,
    state: State<'_, Arc<FpsMonitorState>>,
) {
    state.update_config(&app, config);
}

#[tauri::command]
pub fn fps_grant_etw_permission() -> Result<String, String> {
    grant_etw_permission_uac()
}

#[tauri::command]
pub fn fps_preview_overlay(state: State<'_, Arc<FpsMonitorState>>) {
    state.trigger_preview(4);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_presentmon_v2_and_v1_headers() {
        let v2 = "Application,ProcessID,SwapChainAddress,PresentRuntime,SyncInterval,PresentFlags,AllowsTearing,PresentMode,FrameType,TimeInSeconds,MsBetweenSimulationStart,MsBetweenPresents,MsBetweenDisplayChange,FrameTime,Dropped";
        let cols_v2 = CsvColumns::from_header(v2);
        assert!(cols_v2.is_valid());
        let row = parse_csv_row(
            "Cyberpunk2077.exe,4242,0x1,DXGI,0,0,1,Flip,App,1.2,0,8.33,8.33,8.33,0",
            &cols_v2,
        )
        .expect("v2 row should parse");
        assert_eq!(row.pid, 4242);
        assert!((row.frame_ms - 8.33).abs() < 0.01);
        assert!(!row.dropped);

        let v1 = "Application,ProcessID,SwapChainAddress,Runtime,SyncInterval,PresentFlags,Dropped,TimeInSeconds,msBetweenPresents";
        let cols_v1 = CsvColumns::from_header(v1);
        assert!(cols_v1.is_valid());
        let row1 = parse_csv_row("game.exe,100,0x1,DXGI,0,0,1,1.0,16.67", &cols_v1)
            .expect("v1 row should parse");
        assert_eq!(row1.pid, 100);
        assert!(row1.dropped);
    }

    #[test]
    fn computes_fps_and_one_percent_low() {
        let mut win = PidFrameWindow::default();
        let start = Instant::now();
        // 99 frames à 10ms (100 FPS) + 1 frame lente à 25ms (40 FPS)
        for i in 0..99 {
            win.push(start + Duration::from_millis(i * 4), 10.0);
        }
        win.push(start + Duration::from_millis(400), 25.0);

        let m = win
            .compute(start + Duration::from_millis(410))
            .expect("metrics expected");
        assert!((m.fps - 98.5).abs() < 1.5, "fps={}", m.fps);
        assert!((m.one_percent_low - 40.0).abs() < 1.0, "1%={}", m.one_percent_low);
        assert!((m.frametime_ms - 10.15).abs() < 0.2);
    }
}
