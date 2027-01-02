#[macro_use]
mod logger;
mod cloud_saves;
mod db;
mod debrid;
mod downloads;
mod fps_monitor;
mod fps_overlay;
mod gofile;
mod icons;
mod launcher;
mod network;
mod saves;
mod scanner;
mod secrets;
mod sgdb;

use cloud_saves::{
    cloud_cancel_oauth, cloud_connect_credentials, cloud_connect_oauth, cloud_delete_snapshot,
    cloud_disconnect_remote, cloud_get_device_name, cloud_get_game_status, cloud_install_rclone,
    cloud_rclone_status, cloud_restore_game_save, cloud_test_connection, cloud_upload_game_save,
    CloudRcloneState,
};
use db::{
    db_delete_game, db_load_bootstrap, db_save_debrid_account, db_save_downloads, db_save_settings,
    db_upsert_game, DbState,
};
use debrid::{debrid_resolve_release, debrid_test_account};
use downloads::{download_cancel, download_start, download_toggle_pause, DownloadManagerState};
use fps_monitor::{
    fps_get_status, fps_grant_etw_permission, fps_preview_overlay, fps_update_config,
    FpsMonitorState,
};
use launcher::{launch_game, stop_game, uninstall_game, LauncherState};
use logger::{log_clear, log_get_info, log_open_folder, log_read_recent, log_write};
use network::{
    net_fetch_source_json, net_fetch_steam_search, net_fetch_steam_store, net_fetch_steam_web_api,
    net_fetch_steamspy, NetworkState,
};
use saves::{
    saves_backup_zip, saves_detect_for_game, saves_open_folder, saves_refresh_manifest,
    saves_restore_zip,
};
use scanner::{scan_games_folder, scan_launcher_games};
use sgdb::{
    sgdb_get_artwork, sgdb_get_game_by_steam_id, sgdb_get_status, sgdb_save_api_key,
    sgdb_search_games, sgdb_test_connection,
};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{
    menu::{IconMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, State, WindowEvent,
};

pub struct AppRuntimeState {
    pub minimize_to_tray: AtomicBool,
}

impl Default for AppRuntimeState {
    fn default() -> Self {
        Self {
            minimize_to_tray: AtomicBool::new(true),
        }
    }
}

#[tauri::command]
fn set_minimize_to_tray(enabled: bool, state: State<'_, Arc<AppRuntimeState>>) {
    state.minimize_to_tray.store(enabled, Ordering::Relaxed);
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DiskSpaceInfo {
    free_bytes: u64,
    total_bytes: u64,
}

#[cfg(windows)]
extern "system" {
    fn GetDiskFreeSpaceExW(
        lp_directory_name: *const u16,
        lp_free_bytes_available_to_caller: *mut u64,
        lp_total_number_of_bytes: *mut u64,
        lp_total_number_of_free_bytes: *mut u64,
    ) -> i32;
}

#[tauri::command]
fn get_disk_space(path: String) -> Result<DiskSpaceInfo, String> {
    let trimmed = path.trim();
    let candidate = if trimmed.is_empty() {
        std::path::PathBuf::from("C:\\")
    } else {
        std::path::PathBuf::from(trimmed)
    };

    let mut target = candidate.as_path();
    while !target.exists() {
        match target.parent() {
            Some(p) if p != target => target = p,
            _ => break,
        }
    }

    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        let wide: Vec<u16> = target
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let mut free_available: u64 = 0;
        let mut total: u64 = 0;
        let mut total_free: u64 = 0;
        let ok = unsafe {
            GetDiskFreeSpaceExW(
                wide.as_ptr(),
                &mut free_available,
                &mut total,
                &mut total_free,
            )
        };
        if ok == 0 {
            return Err(format!(
                "Impossible de lire l'espace disque pour {}",
                target.display()
            ));
        }
        Ok(DiskSpaceInfo {
            free_bytes: free_available,
            total_bytes: total,
        })
    }

    #[cfg(not(windows))]
    {
        let _ = target;
        Err("Non supporté sur cette plateforme".to_string())
    }
}

#[tauri::command]
fn app_quit(app: tauri::AppHandle) {
    log_info!("app", "Fermeture de Gmcl demandée (app_quit)");
    if let Some(fps) = app.try_state::<Arc<FpsMonitorState>>() {
        fps.shutdown();
    }
    app.exit(0);
}

#[tauri::command]
fn prepare_for_update(app: tauri::AppHandle) {
    log_info!("app", "Préparation pour mise à jour (arrêt FPS monitor)");
    if let Some(fps) = app.try_state::<Arc<FpsMonitorState>>() {
        fps.shutdown();
    }
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn build_tray_menu(app: &tauri::AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::new(app)?;
    let show_item = MenuItem::with_id(app, "show", "Ouvrir Gmcl", true, None::<&str>)?;
    menu.append(&show_item)?;

    if let Some(db) = app.try_state::<DbState>() {
        let recent = db.get_recent_installed_games(4);
        if !recent.is_empty() {
            menu.append(&PredefinedMenuItem::separator(app)?)?;
            let header = MenuItem::with_id(
                app,
                "recent_header",
                "Jeux récents",
                false,
                None::<&str>,
            )?;
            menu.append(&header)?;
            for g in recent {
                if let Some(icon) = icons::get_tray_game_icon(app, &g.exe_path) {
                    let item = IconMenuItem::with_id(
                        app,
                        format!("launch::{}", g.id),
                        &g.title,
                        true,
                        Some(icon),
                        None::<&str>,
                    )?;
                    menu.append(&item)?;
                } else {
                    let item = MenuItem::with_id(
                        app,
                        format!("launch::{}", g.id),
                        format!("▶  {}", g.title),
                        true,
                        None::<&str>,
                    )?;
                    menu.append(&item)?;
                }
            }
        }
    }

    menu.append(&PredefinedMenuItem::separator(app)?)?;
    let pause_item = MenuItem::with_id(
        app,
        "pause_all",
        "Mettre en pause les téléchargements",
        true,
        None::<&str>,
    )?;
    let quit_item = MenuItem::with_id(app, "quit", "Quitter Gmcl", true, None::<&str>)?;
    menu.append(&pause_item)?;
    menu.append(&quit_item)?;
    Ok(menu)
}

pub fn refresh_tray_menu(app: &tauri::AppHandle) {
    if let Some(tray) = app.tray_by_id("gmcl-tray") {
        if let Ok(menu) = build_tray_menu(app) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let runtime_state = Arc::new(AppRuntimeState::default());
    let network_state = NetworkState::new().expect("failed to init HTTP client");
    let fps_state = Arc::new(FpsMonitorState::new());

    tauri::Builder::default()
        .manage(runtime_state.clone())
        .manage(network_state)
        .manage(fps_state)
        .manage(LauncherState::default())
        .manage(DownloadManagerState::default())
        .manage(CloudRcloneState::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Impossible de résoudre app_data_dir: {e}"))?;

            let version = app.package_info().version.to_string();
            if let Err(e) = logger::init(&app_data_dir, &version) {
                eprintln!("[logger] Échec initialisation logger: {e}");
            }

            let db_path = app_data_dir.join("gmcl.db");
            let db_state = match DbState::open(&db_path) {
                Ok(state) => {
                    log_info!("db", "Base SQLite ouverte: {}", db_path.display());
                    state
                }
                Err(e) => {
                    log_error!("db", "Échec ouverture SQLite ({}): {e}", db_path.display());
                    return Err(e.into());
                }
            };
            app.manage(db_state);

            let menu = build_tray_menu(app.handle())?;

            let mut tray_builder = TrayIconBuilder::with_id("gmcl-tray")
                .menu(&menu)
                .tooltip("Gmcl")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| {
                    let id = event.id.as_ref();
                    if let Some(game_id) = id.strip_prefix("launch::") {
                        if let Some(db) = app.try_state::<DbState>() {
                            if let Some(req) = db.get_game_launch_request(game_id) {
                                let _ = launcher::spawn_game_process(req, app.clone());
                            }
                        }
                        return;
                    }
                    match id {
                        "show" => show_main_window(app),
                        "pause_all" => {
                            let _ = app.emit("gmcl://tray-pause-all", ());
                        }
                        "quit" => {
                            if let Some(fps) = app.try_state::<Arc<FpsMonitorState>>() {
                                fps.shutdown();
                            }
                            app.exit(0);
                        }
                        _ => {}
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _tray = tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(move |window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let state = window.state::<Arc<AppRuntimeState>>();
                    if state.minimize_to_tray.load(Ordering::Relaxed) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            set_minimize_to_tray,
            get_disk_space,
            app_quit,
            prepare_for_update,
            net_fetch_steam_store,
            net_fetch_steam_web_api,
            net_fetch_steam_search,
            net_fetch_steamspy,
            net_fetch_source_json,
            db_load_bootstrap,
            db_upsert_game,
            db_delete_game,
            db_save_settings,
            db_save_debrid_account,
            db_save_downloads,
            launch_game,
            stop_game,
            uninstall_game,
            scan_games_folder,
            scan_launcher_games,
            debrid_test_account,
            debrid_resolve_release,
            download_start,
            download_toggle_pause,
            download_cancel,
            fps_get_status,
            fps_update_config,
            fps_grant_etw_permission,
            fps_preview_overlay,
            sgdb_get_status,
            sgdb_save_api_key,
            sgdb_test_connection,
            sgdb_search_games,
            sgdb_get_game_by_steam_id,
            sgdb_get_artwork,
            log_write,
            log_get_info,
            log_read_recent,
            log_clear,
            log_open_folder,
            saves_detect_for_game,
            saves_open_folder,
            saves_refresh_manifest,
            saves_backup_zip,
            saves_restore_zip,
            cloud_get_device_name,
            cloud_rclone_status,
            cloud_install_rclone,
            cloud_cancel_oauth,
            cloud_connect_oauth,
            cloud_connect_credentials,
            cloud_disconnect_remote,
            cloud_test_connection,
            cloud_get_game_status,
            cloud_upload_game_save,
            cloud_restore_game_save,
            cloud_delete_snapshot
        ])
        .run(tauri::generate_context!())
        .expect("error while running Gmcl Tauri application");
}
