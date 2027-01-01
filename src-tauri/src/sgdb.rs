use crate::db::DbState;
use crate::network::{is_private_or_local_host, NetworkState};
use crate::secrets;
use reqwest::header::{ACCEPT, AUTHORIZATION};
use serde::{Deserialize, Serialize};
use tauri::State;
use url::Url;

/// URL par défaut du proxy Cloudflare Worker (injectée au build via GMCL_SGDB_PROXY_URL).
pub const DEFAULT_SGDB_PROXY_URL: &str = match option_env!("GMCL_SGDB_PROXY_URL") {
    Some(url) => url,
    None => "",
};

const SGDB_DIRECT_BASE: &str = "https://www.steamgriddb.com/api/v2";
const CACHE_TTL_SECS: i64 = 7 * 24 * 60 * 60; // 7 jours

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SgdbStatus {
    pub mode: String, // "api_key" | "proxy" | "unconfigured"
    pub has_api_key: bool,
    pub proxy_url: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SgdbGame {
    pub id: u64,
    pub name: String,
    #[serde(default)]
    pub types: Vec<String>,
    #[serde(default)]
    pub verified: bool,
    #[serde(default)]
    pub release_date: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SgdbAsset {
    pub id: u64,
    pub score: i64,
    #[serde(default)]
    pub style: String,
    #[serde(default)]
    pub width: u32,
    #[serde(default)]
    pub height: u32,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub thumb: String,
    #[serde(default)]
    pub mime: String,
    #[serde(default)]
    pub is_animated: bool,
}

#[derive(Debug, Deserialize)]
struct SgdbEnvelope<T> {
    success: bool,
    data: Option<T>,
}

#[derive(Debug, Deserialize)]
struct RawSgdbGame {
    id: u64,
    name: String,
    #[serde(default)]
    types: Vec<String>,
    #[serde(default)]
    verified: bool,
    #[serde(default)]
    release_date: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct RawSgdbAsset {
    id: u64,
    #[serde(default)]
    score: i64,
    #[serde(default)]
    style: String,
    #[serde(default)]
    width: u32,
    #[serde(default)]
    height: u32,
    #[serde(default)]
    url: String,
    #[serde(default)]
    thumb: String,
    #[serde(default)]
    mime: String,
}

enum SgdbTarget {
    Direct { api_key: String },
    Proxy { base_url: String },
}

fn sanitize_proxy_url(raw: Option<&str>) -> Option<String> {
    let trimmed = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            let def = DEFAULT_SGDB_PROXY_URL.trim();
            if def.is_empty() {
                None
            } else {
                Some(def)
            }
        })?;

    let parsed = Url::parse(trimmed).ok()?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return None;
    }
    let host = parsed.host_str()?;
    // On autorise localhost uniquement en http pour le dev local wrangler dev
    if parsed.scheme() == "https" && is_private_or_local_host(host) {
        return None;
    }
    let normalized = trimmed.trim_end_matches('/').to_string();
    Some(normalized)
}

fn resolve_target(
    override_api_key: Option<&str>,
    proxy_url: Option<&str>,
) -> Result<SgdbTarget, String> {
    if let Some(key) = override_api_key.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(SgdbTarget::Direct {
            api_key: key.to_string(),
        });
    }
    if let Some(key) = secrets::get_sgdb_api_key() {
        return Ok(SgdbTarget::Direct { api_key: key });
    }
    if let Some(base) = sanitize_proxy_url(proxy_url) {
        let base_url = if base.ends_with("/api/v2") {
            base
        } else {
            format!("{base}/api/v2")
        };
        return Ok(SgdbTarget::Proxy { base_url });
    }
    Err("SGDB_NOT_CONFIGURED".into())
}

fn build_endpoint_url(
    base: &str,
    segments: &[&str],
    query_pairs: &[(&str, &str)],
) -> Result<Url, String> {
    let mut url =
        Url::parse(base).map_err(|e| format!("URL SteamGridDB invalide ({base}): {e}"))?;
    {
        let mut path = url
            .path_segments_mut()
            .map_err(|_| "Impossible de construire le chemin SteamGridDB".to_string())?;
        for seg in segments {
            path.push(seg);
        }
    }
    if !query_pairs.is_empty() {
        let mut qp = url.query_pairs_mut();
        for (k, v) in query_pairs {
            qp.append_pair(k, v);
        }
    }
    Ok(url)
}

async fn sgdb_get_json<T: for<'de> Deserialize<'de>>(
    net: &NetworkState,
    target: &SgdbTarget,
    segments: &[&str],
    query_pairs: &[(&str, &str)],
) -> Result<T, String> {
    let (base, api_key) = match target {
        SgdbTarget::Direct { api_key } => (SGDB_DIRECT_BASE, Some(api_key.as_str())),
        SgdbTarget::Proxy { base_url } => (base_url.as_str(), None),
    };

    let url = build_endpoint_url(base, segments, query_pairs)?;
    let mut req = net.client.get(url).header(ACCEPT, "application/json");
    if let Some(key) = api_key {
        req = req.header(AUTHORIZATION, format!("Bearer {key}"));
    } else {
        req = req.header("X-Gmcl-Client", "gmcl-desktop");
    }

    let res = req
        .send()
        .await
        .map_err(|e| format!("Erreur réseau SteamGridDB: {e}"))?;

    let status = res.status();
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Err("Clé API SteamGridDB invalide ou refusée (HTTP 401/403)".into());
    }
    if status.as_u16() == 429 {
        let retry = res
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("quelques secondes");
        return Err(format!(
            "Limite de requêtes SteamGridDB atteinte (HTTP 429, réessayer dans {retry})"
        ));
    }
    if status.as_u16() == 404 {
        return Err("SGDB_NOT_FOUND".into());
    }
    if !status.is_success() {
        return Err(format!("SteamGridDB HTTP {}", status.as_u16()));
    }

    let envelope: SgdbEnvelope<T> = res
        .json()
        .await
        .map_err(|e| format!("Réponse SteamGridDB invalide: {e}"))?;

    if !envelope.success {
        return Err("Requête SteamGridDB refusée".into());
    }
    envelope
        .data
        .ok_or_else(|| "Réponse SteamGridDB vide".to_string())
}

fn map_asset(raw: RawSgdbAsset) -> SgdbAsset {
    let is_animated = raw.mime.contains("webp")
        || raw.mime.contains("apng")
        || raw.url.to_ascii_lowercase().ends_with(".webp");
    SgdbAsset {
        id: raw.id,
        score: raw.score,
        style: raw.style,
        width: raw.width,
        height: raw.height,
        url: raw.url,
        thumb: if raw.thumb.is_empty() {
            String::new()
        } else {
            raw.thumb
        },
        mime: raw.mime,
        is_animated,
    }
}

#[tauri::command]
pub fn sgdb_get_status(proxy_url: Option<String>) -> SgdbStatus {
    let has_api_key = secrets::get_sgdb_api_key().is_some();
    let resolved_proxy = sanitize_proxy_url(proxy_url.as_deref()).unwrap_or_default();
    let mode = if has_api_key {
        "api_key"
    } else if !resolved_proxy.is_empty() {
        "proxy"
    } else {
        "unconfigured"
    };
    SgdbStatus {
        mode: mode.to_string(),
        has_api_key,
        proxy_url: resolved_proxy,
    }
}

#[tauri::command]
pub fn sgdb_save_api_key(api_key: String) -> Result<(), String> {
    secrets::set_sgdb_api_key(&api_key)
}

#[tauri::command]
pub async fn sgdb_test_connection(
    api_key: Option<String>,
    proxy_url: Option<String>,
    net: State<'_, NetworkState>,
) -> Result<bool, String> {
    let target = resolve_target(api_key.as_deref(), proxy_url.as_deref())?;
    let games: Vec<RawSgdbGame> =
        sgdb_get_json(&net, &target, &["search", "autocomplete", "portal"], &[]).await?;
    Ok(!games.is_empty())
}

#[tauri::command]
pub async fn sgdb_search_games(
    query: String,
    proxy_url: Option<String>,
    net: State<'_, NetworkState>,
    db: State<'_, DbState>,
) -> Result<Vec<SgdbGame>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    let cache_key = format!("search:{}", trimmed.to_ascii_lowercase());
    if let Some(cached) = db.get_sgdb_cache(&cache_key, CACHE_TTL_SECS) {
        if let Ok(parsed) = serde_json::from_str::<Vec<SgdbGame>>(&cached) {
            return Ok(parsed);
        }
    }

    let target = resolve_target(None, proxy_url.as_deref())?;
    let raw: Vec<RawSgdbGame> =
        sgdb_get_json(&net, &target, &["search", "autocomplete", trimmed], &[]).await?;

    let games: Vec<SgdbGame> = raw
        .into_iter()
        .map(|g| SgdbGame {
            id: g.id,
            name: g.name,
            types: g.types,
            verified: g.verified,
            release_date: g.release_date,
        })
        .collect();

    if let Ok(serialized) = serde_json::to_string(&games) {
        db.set_sgdb_cache(&cache_key, &serialized);
    }
    Ok(games)
}

#[tauri::command]
pub async fn sgdb_get_game_by_steam_id(
    steam_app_id: u32,
    proxy_url: Option<String>,
    net: State<'_, NetworkState>,
    db: State<'_, DbState>,
) -> Result<Option<SgdbGame>, String> {
    if steam_app_id == 0 {
        return Ok(None);
    }

    let cache_key = format!("steam:{steam_app_id}");
    if let Some(cached) = db.get_sgdb_cache(&cache_key, CACHE_TTL_SECS) {
        if let Ok(parsed) = serde_json::from_str::<Option<SgdbGame>>(&cached) {
            return Ok(parsed);
        }
    }

    let target = resolve_target(None, proxy_url.as_deref())?;
    let id_str = steam_app_id.to_string();
    let result = match sgdb_get_json::<RawSgdbGame>(&net, &target, &["games", "steam", &id_str], &[])
        .await
    {
        Ok(g) => Some(SgdbGame {
            id: g.id,
            name: g.name,
            types: g.types,
            verified: g.verified,
            release_date: g.release_date,
        }),
        Err(e) if e == "SGDB_NOT_FOUND" => None,
        Err(e) => return Err(e),
    };

    if let Ok(serialized) = serde_json::to_string(&result) {
        db.set_sgdb_cache(&cache_key, &serialized);
    }
    Ok(result)
}

#[tauri::command]
pub async fn sgdb_get_artwork(
    sgdb_game_id: u64,
    kind: String,
    animated: bool,
    proxy_url: Option<String>,
    net: State<'_, NetworkState>,
    db: State<'_, DbState>,
) -> Result<Vec<SgdbAsset>, String> {
    let valid_kind = match kind.as_str() {
        "grids" | "heroes" | "logos" | "icons" => kind.as_str(),
        _ => return Err(format!("Type d'artwork SteamGridDB invalide: {kind}")),
    };

    let cache_key = format!("art:{valid_kind}:{sgdb_game_id}:anim={animated}");
    if let Some(cached) = db.get_sgdb_cache(&cache_key, CACHE_TTL_SECS) {
        if let Ok(parsed) = serde_json::from_str::<Vec<SgdbAsset>>(&cached) {
            return Ok(parsed);
        }
    }

    let target = resolve_target(None, proxy_url.as_deref())?;
    let id_str = sgdb_game_id.to_string();

    let mut query_pairs: Vec<(&str, &str)> = vec![("nsfw", "false"), ("humor", "false")];
    if valid_kind == "grids" {
        query_pairs.push(("dimensions", "600x900"));
    }
    if animated {
        query_pairs.push(("types", "static,animated"));
    } else {
        query_pairs.push(("types", "static"));
    }

    let raw_assets: Vec<RawSgdbAsset> =
        match sgdb_get_json(&net, &target, &[valid_kind, "game", &id_str], &query_pairs).await {
            Ok(list) => list,
            Err(e) if e == "SGDB_NOT_FOUND" => Vec::new(),
            Err(e) => return Err(e),
        };

    let mut assets: Vec<SgdbAsset> = raw_assets
        .into_iter()
        .filter(|a| !a.url.is_empty())
        .map(map_asset)
        .collect();
    assets.sort_by(|a, b| b.score.cmp(&a.score));

    if let Ok(serialized) = serde_json::to_string(&assets) {
        db.set_sgdb_cache(&cache_key, &serialized);
    }
    Ok(assets)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_encoded_search_url() {
        let url = build_endpoint_url(
            SGDB_DIRECT_BASE,
            &["search", "autocomplete", "Hollow Knight: Silksong"],
            &[],
        )
        .unwrap();
        assert_eq!(
            url.as_str(),
            "https://www.steamgriddb.com/api/v2/search/autocomplete/Hollow%20Knight:%20Silksong"
        );
    }

    #[test]
    fn builds_grids_query_url() {
        let url = build_endpoint_url(
            "https://gmcl-sgdb-proxy.example.workers.dev/api/v2",
            &["grids", "game", "1234"],
            &[("dimensions", "600x900"), ("types", "static")],
        )
        .unwrap();
        assert_eq!(
            url.as_str(),
            "https://gmcl-sgdb-proxy.example.workers.dev/api/v2/grids/game/1234?dimensions=600x900&types=static"
        );
    }

    #[test]
    fn sanitizes_proxy_urls() {
        assert_eq!(
            sanitize_proxy_url(Some("https://proxy.example.workers.dev/")),
            Some("https://proxy.example.workers.dev".to_string())
        );
        assert_eq!(sanitize_proxy_url(Some("ftp://invalid.com")), None);
        let expected_default = if DEFAULT_SGDB_PROXY_URL.trim().is_empty() {
            None
        } else {
            Some(DEFAULT_SGDB_PROXY_URL.trim_end_matches('/').to_string())
        };
        assert_eq!(sanitize_proxy_url(Some("   ")), expected_default);
    }
}
