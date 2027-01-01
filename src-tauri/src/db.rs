use crate::secrets;
use chrono::{Datelike, Duration, Local, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;
use std::sync::Mutex;
use tauri::{AppHandle, State};

pub struct DbState {
    pub conn: Mutex<Connection>,
}

#[derive(Debug, Clone)]
pub struct RecentTrayGame {
    pub id: String,
    pub title: String,
    pub exe_path: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DebridAccountDto {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub api_key: String,
    pub plan_label: String,
    pub status: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapPayload {
    pub games: Vec<Value>,
    pub downloads: Vec<Value>,
    pub settings: Option<Value>,
    pub debrid_accounts: Vec<DebridAccountDto>,
}

impl DbState {
    pub fn open(db_path: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Impossible de créer le dossier de données: {e}"))?;
        }
        let conn = Connection::open(db_path)
            .map_err(|e| format!("Impossible d'ouvrir SQLite: {e}"))?;
        Self::init_schema(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        Self::init_schema(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn init_schema(conn: &Connection) -> Result<(), String> {
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS games (
                id TEXT PRIMARY KEY,
                json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS play_sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                game_id TEXT NOT NULL,
                started_at TEXT NOT NULL,
                ended_at TEXT NOT NULL,
                duration_minutes INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_play_sessions_game
                ON play_sessions (game_id, ended_at);

            CREATE TABLE IF NOT EXISTS downloads (
                id TEXT PRIMARY KEY,
                json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                json TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS debrid_accounts (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 0,
                plan_label TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'disconnected'
            );

            CREATE TABLE IF NOT EXISTS sgdb_cache (
                cache_key TEXT PRIMARY KEY,
                payload TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );
            ",
        )
        .map_err(|e| format!("Erreur initialisation schéma SQLite: {e}"))?;
        Ok(())
    }

    pub fn record_play_session(
        &self,
        game_id: &str,
        started_at: &str,
        ended_at: &str,
        duration_minutes: i64,
    ) -> Result<(i64, Vec<Value>), String> {
        let conn = self.conn.lock().map_err(|_| "Verrou SQLite corrompu")?;
        conn.execute(
            "INSERT INTO play_sessions (game_id, started_at, ended_at, duration_minutes)
             VALUES (?1, ?2, ?3, ?4)",
            params![game_id, started_at, ended_at, duration_minutes],
        )
        .map_err(|e| format!("Erreur enregistrement session de jeu: {e}"))?;

        let mut game_json: Option<String> = conn
            .query_row(
                "SELECT json FROM games WHERE id = ?1",
                params![game_id],
                |row| row.get(0),
            )
            .ok();

        let weekly = compute_weekly_activity(&conn, game_id);
        let mut total_playtime = duration_minutes;

        if let Some(raw) = game_json.take() {
            if let Ok(mut val) = serde_json::from_str::<Value>(&raw) {
                let prev = val
                    .get("playtimeMinutes")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                total_playtime = prev + duration_minutes;
                if let Some(obj) = val.as_object_mut() {
                    obj.insert("playtimeMinutes".into(), Value::from(total_playtime));
                    obj.insert("lastPlayed".into(), Value::from(ended_at));
                    obj.insert("weeklyActivity".into(), Value::Array(weekly.clone()));
                }
                if let Ok(updated_raw) = serde_json::to_string(&val) {
                    let _ = conn.execute(
                        "UPDATE games SET json = ?1, updated_at = ?2 WHERE id = ?3",
                        params![updated_raw, Utc::now().to_rfc3339(), game_id],
                    );
                }
            }
        }

        Ok((total_playtime, weekly))
    }

    pub fn get_sgdb_cache(&self, cache_key: &str, max_age_secs: i64) -> Option<String> {
        let conn = self.conn.lock().ok()?;
        let now = Utc::now().timestamp();
        let (payload, updated_at): (String, i64) = conn
            .query_row(
                "SELECT payload, updated_at FROM sgdb_cache WHERE cache_key = ?1",
                params![cache_key],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .ok()?;
        if now - updated_at > max_age_secs {
            let _ = conn.execute(
                "DELETE FROM sgdb_cache WHERE cache_key = ?1",
                params![cache_key],
            );
            return None;
        }
        Some(payload)
    }

    pub fn set_sgdb_cache(&self, cache_key: &str, payload: &str) {
        if let Ok(conn) = self.conn.lock() {
            let now = Utc::now().timestamp();
            let _ = conn.execute(
                "INSERT INTO sgdb_cache (cache_key, payload, updated_at)
                 VALUES (?1, ?2, ?3)
                 ON CONFLICT(cache_key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at",
                params![cache_key, payload, now],
            );
        }
    }
}

impl DbState {
    pub fn get_recent_installed_games(&self, limit: usize) -> Vec<RecentTrayGame> {
        let Ok(conn) = self.conn.lock() else {
            return Vec::new();
        };
        let Ok(mut stmt) = conn.prepare("SELECT json, updated_at FROM games ORDER BY updated_at DESC") else {
            return Vec::new();
        };
        let Ok(rows) = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        }) else {
            return Vec::new();
        };

        let mut items: Vec<(String, String, RecentTrayGame)> = Vec::new();
        for (raw, updated_at) in rows.flatten() {
            let Ok(val) = serde_json::from_str::<Value>(&raw) else {
                continue;
            };
            if !val.get("installed").and_then(|v| v.as_bool()).unwrap_or(false) {
                continue;
            }
            let Some(id) = val.get("id").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) else {
                continue;
            };
            let Some(title) = val.get("title").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) else {
                continue;
            };
            let Some(exe_path) = val
                .get("exePath")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let last_played = val
                .get("lastPlayed")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            items.push((
                last_played,
                updated_at,
                RecentTrayGame {
                    id: id.to_string(),
                    title: title.to_string(),
                    exe_path: exe_path.to_string(),
                },
            ));
        }

        items.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
        items.into_iter().take(limit).map(|(_, _, g)| g).collect()
    }

    pub fn get_game_launch_request(&self, game_id: &str) -> Option<crate::launcher::LaunchGameRequest> {
        let conn = self.conn.lock().ok()?;
        let raw: String = conn
            .query_row("SELECT json FROM games WHERE id = ?1", params![game_id], |r| r.get(0))
            .ok()?;
        let val = serde_json::from_str::<Value>(&raw).ok()?;
        let get_str = |key: &str| {
            val.get(key)
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        };
        let steam_app_id = val
            .get("steamAppId")
            .and_then(|v| v.as_u64())
            .and_then(|n| u32::try_from(n).ok())
            .filter(|&id| id > 0);
        Some(crate::launcher::LaunchGameRequest {
            game_id: game_id.to_string(),
            exe_path: get_str("exePath"),
            install_path: get_str("installPath"),
            source: get_str("source"),
            steam_app_id,
            launch_uri: get_str("launchUri"),
            title: get_str("title"),
        })
    }

    pub fn get_game_playtime(&self, game_id: &str) -> Option<i64> {
        let conn = self.conn.lock().ok()?;
        let raw: String = conn
            .query_row("SELECT json FROM games WHERE id = ?1", params![game_id], |r| r.get(0))
            .ok()?;
        let val = serde_json::from_str::<Value>(&raw).ok()?;
        val.get("playtimeMinutes").and_then(|v| v.as_i64())
    }
}

fn day_label_fr(weekday: chrono::Weekday) -> &'static str {
    match weekday {
        chrono::Weekday::Mon => "Lun",
        chrono::Weekday::Tue => "Mar",
        chrono::Weekday::Wed => "Mer",
        chrono::Weekday::Thu => "Jeu",
        chrono::Weekday::Fri => "Ven",
        chrono::Weekday::Sat => "Sam",
        chrono::Weekday::Sun => "Dim",
    }
}

fn compute_weekly_activity(conn: &Connection, game_id: &str) -> Vec<Value> {
    let today = Local::now().date_naive();
    let mut days: Vec<(chrono::NaiveDate, i64)> = (0..7)
        .rev()
        .map(|offset| (today - Duration::days(offset), 0))
        .collect();

    if let Ok(mut stmt) = conn.prepare(
        "SELECT ended_at, duration_minutes FROM play_sessions WHERE game_id = ?1",
    ) {
        if let Ok(rows) = stmt.query_map(params![game_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        }) {
            for row in rows.flatten() {
                if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(&row.0) {
                    let d = dt.with_timezone(&Local).date_naive();
                    if let Some(slot) = days.iter_mut().find(|(date, _)| *date == d) {
                        slot.1 += row.1;
                    }
                }
            }
        }
    }

    days.into_iter()
        .map(|(date, minutes)| {
            serde_json::json!({
                "day": day_label_fr(date.weekday()),
                "minutes": minutes
            })
        })
        .collect()
}

#[tauri::command]
pub fn db_load_bootstrap(db: State<'_, DbState>) -> Result<BootstrapPayload, String> {
    let conn = db.conn.lock().map_err(|_| "Verrou SQLite corrompu")?;

    let mut games = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT json FROM games ORDER BY updated_at DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        for raw in rows.flatten() {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                games.push(val);
            }
        }
    }

    let mut downloads = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT json FROM downloads ORDER BY updated_at DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        for raw in rows.flatten() {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                downloads.push(val);
            }
        }
    }

    let settings = conn
        .query_row(
            "SELECT json FROM settings WHERE key = 'engine'",
            [],
            |row| row.get::<_, String>(0),
        )
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok());

    let mut debrid_accounts = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, name, enabled, plan_label, status FROM debrid_accounts")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let id: String = row.get(0)?;
                Ok(DebridAccountDto {
                    api_key: secrets::get_debrid_api_key(&id).unwrap_or_default(),
                    id,
                    name: row.get(1)?,
                    enabled: row.get::<_, i64>(2)? != 0,
                    plan_label: row.get(3)?,
                    status: row.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for acc in rows.flatten() {
            debrid_accounts.push(acc);
        }
    }

    Ok(BootstrapPayload {
        games,
        downloads,
        settings,
        debrid_accounts,
    })
}

#[tauri::command]
pub fn db_upsert_game(game: Value, app: AppHandle, db: State<'_, DbState>) -> Result<(), String> {
    let id = game
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or("Champ id manquant sur le jeu")?;
    let raw = serde_json::to_string(&game).map_err(|e| e.to_string())?;
    {
        let conn = db.conn.lock().map_err(|_| "Verrou SQLite corrompu")?;
        conn.execute(
            "INSERT INTO games (id, json, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at",
            params![id, raw, Utc::now().to_rfc3339()],
        )
        .map_err(|e| format!("Erreur sauvegarde jeu SQLite: {e}"))?;
    }
    crate::refresh_tray_menu(&app);
    Ok(())
}

#[tauri::command]
pub fn db_delete_game(game_id: String, app: AppHandle, db: State<'_, DbState>) -> Result<(), String> {
    {
        let conn = db.conn.lock().map_err(|_| "Verrou SQLite corrompu")?;
        conn.execute("DELETE FROM games WHERE id = ?1", params![game_id])
            .map_err(|e| format!("Erreur suppression jeu SQLite: {e}"))?;
    }
    crate::refresh_tray_menu(&app);
    Ok(())
}

#[tauri::command]
pub fn db_save_settings(settings: Value, db: State<'_, DbState>) -> Result<(), String> {
    let raw = serde_json::to_string(&settings).map_err(|e| e.to_string())?;
    let conn = db.conn.lock().map_err(|_| "Verrou SQLite corrompu")?;
    conn.execute(
        "INSERT INTO settings (key, json) VALUES ('engine', ?1)
         ON CONFLICT(key) DO UPDATE SET json = excluded.json",
        params![raw],
    )
    .map_err(|e| format!("Erreur sauvegarde paramètres SQLite: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn db_save_debrid_account(
    account: DebridAccountDto,
    db: State<'_, DbState>,
) -> Result<(), String> {
    secrets::set_debrid_api_key(&account.id, &account.api_key)?;
    let conn = db.conn.lock().map_err(|_| "Verrou SQLite corrompu")?;
    conn.execute(
        "INSERT INTO debrid_accounts (id, name, enabled, plan_label, status)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           enabled = excluded.enabled,
           plan_label = excluded.plan_label,
           status = excluded.status",
        params![
            account.id,
            account.name,
            if account.enabled { 1 } else { 0 },
            account.plan_label,
            account.status
        ],
    )
    .map_err(|e| format!("Erreur sauvegarde compte débrideur SQLite: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn db_save_downloads(downloads: Vec<Value>, db: State<'_, DbState>) -> Result<(), String> {
    let mut conn = db.conn.lock().map_err(|_| "Verrou SQLite corrompu")?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM downloads", [])
        .map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    for dl in downloads {
        if let Some(id) = dl.get("id").and_then(|v| v.as_str()) {
            if let Ok(raw) = serde_json::to_string(&dl) {
                let _ = tx.execute(
                    "INSERT INTO downloads (id, json, updated_at) VALUES (?1, ?2, ?3)",
                    params![id, raw, now],
                );
            }
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_roundtrip_and_sessions() {
        let db = DbState::open_in_memory().unwrap();
        let conn = db.conn.lock().unwrap();
        let game = serde_json::json!({
            "id": "test-game",
            "title": "Test Game",
            "playtimeMinutes": 10
        });
        conn.execute(
            "INSERT INTO games (id, json, updated_at) VALUES (?1, ?2, ?3)",
            params!["test-game", game.to_string(), Utc::now().to_rfc3339()],
        )
        .unwrap();
        drop(conn);

        let now = Utc::now().to_rfc3339();
        let (total, weekly) = db.record_play_session("test-game", &now, &now, 25).unwrap();
        assert_eq!(total, 35);
        assert_eq!(weekly.len(), 7);
    }
}
