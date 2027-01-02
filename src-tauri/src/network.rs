use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, IF_MODIFIED_SINCE, IF_NONE_MATCH};
use serde::Serialize;
use std::net::{IpAddr, Ipv4Addr};
use std::time::Duration;
use tauri::State;
use url::Url;

const MAX_SOURCE_BYTES: usize = 55 * 1024 * 1024;

pub struct NetworkState {
    pub client: reqwest::Client,
    pub download_client: reqwest::Client,
}

impl NetworkState {
    pub fn new() -> Result<Self, String> {
        // Force IPv4 pour éviter les timeouts liés à IPv6 sur certains hébergeurs.
        let ipv4 = IpAddr::V4(Ipv4Addr::UNSPECIFIED);

        let client = reqwest::Client::builder()
            .user_agent("GMCL-Desktop/1.0")
            .local_address(ipv4)
            .timeout(Duration::from_secs(25))
            .connect_timeout(Duration::from_secs(10))
            .pool_max_idle_per_host(16)
            .redirect(reqwest::redirect::Policy::limited(8))
            .build()
            .map_err(|e| format!("Impossible d'initialiser le client HTTP: {e}"))?;

        let download_client = reqwest::Client::builder()
            .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
            .local_address(ipv4)
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(60))
            .pool_max_idle_per_host(16)
            .redirect(reqwest::redirect::Policy::limited(12))
            .cookie_store(true)
            .build()
            .map_err(|e| format!("Impossible d'initialiser le client téléchargement: {e}"))?;

        Ok(Self {
            client,
            download_client,
        })
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceFetchResult {
    pub status: u16,
    pub body: String,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub byte_size: usize,
}

pub fn is_private_or_local_host(host: &str) -> bool {
    let h = host.trim().to_ascii_lowercase();
    if h.is_empty() || h == "localhost" || h == "::1" || h.ends_with(".local") {
        return true;
    }
    if let Ok(ip) = h.parse::<IpAddr>() {
        return match ip {
            IpAddr::V4(v4) => {
                v4.is_loopback()
                    || v4.is_private()
                    || v4.is_link_local()
                    || v4.is_unspecified()
                    || v4.is_broadcast()
            }
            IpAddr::V6(v6) => v6.is_loopback() || v6.is_unspecified(),
        };
    }
    false
}

#[tauri::command]
pub async fn net_fetch_steam_store(
    path_and_query: String,
    net: State<'_, NetworkState>,
) -> Result<String, String> {
    let clean = path_and_query.trim_start_matches('/');
    if clean.contains("://") || clean.starts_with('.') {
        return Err("Chemin Steam Store invalide".into());
    }
    let url = format!("https://store.steampowered.com/api/{clean}");
    let res = net
        .client
        .get(&url)
        .header(ACCEPT, "application/json")
        .send()
        .await
        .map_err(|e| {
            log_error!("network", "Erreur réseau Steam Store ({clean}): {e}");
            format!("Erreur réseau Steam Store: {e}")
        })?;

    let status = res.status();
    if !status.is_success() {
        log_warn!("network", "Steam Store HTTP {} pour {clean}", status.as_u16());
        return Err(format!("Steam Store HTTP {}", status.as_u16()));
    }
    res.text()
        .await
        .map_err(|e| format!("Lecture réponse Steam Store échouée: {e}"))
}

#[tauri::command]
pub async fn net_fetch_steam_web_api(
    path_and_query: String,
    net: State<'_, NetworkState>,
) -> Result<String, String> {
    let clean = path_and_query.trim_start_matches('/');
    if clean.contains("://") || clean.starts_with('.') {
        return Err("Chemin Steam Web API invalide".into());
    }
    let url = format!("https://api.steampowered.com/{clean}");
    let res = net
        .client
        .get(&url)
        .header(ACCEPT, "application/json")
        .send()
        .await
        .map_err(|e| {
            log_error!("network", "Erreur réseau Steam Web API ({clean}): {e}");
            format!("Erreur réseau Steam Web API: {e}")
        })?;

    let status = res.status();
    if !status.is_success() {
        log_warn!("network", "Steam Web API HTTP {} pour {clean}", status.as_u16());
        return Err(format!("Steam Web API HTTP {}", status.as_u16()));
    }
    res.text()
        .await
        .map_err(|e| format!("Lecture réponse Steam Web API échouée: {e}"))
}

#[tauri::command]
pub async fn net_fetch_steam_search(
    query: String,
    net: State<'_, NetworkState>,
) -> Result<String, String> {
    let clean = query.trim_start_matches('?');
    if clean.contains("://") || clean.starts_with('.') {
        return Err("Requête Steam Search invalide".into());
    }
    let url = format!("https://store.steampowered.com/search/results/?{clean}");
    let res = net
        .client
        .get(&url)
        .header(ACCEPT, "application/json")
        .send()
        .await
        .map_err(|e| {
            log_error!("network", "Erreur réseau Steam Search ({clean}): {e}");
            format!("Erreur réseau Steam Search: {e}")
        })?;

    let status = res.status();
    if !status.is_success() {
        log_warn!("network", "Steam Search HTTP {} pour {clean}", status.as_u16());
        return Err(format!("Steam Search HTTP {}", status.as_u16()));
    }
    res.text()
        .await
        .map_err(|e| format!("Lecture réponse Steam Search échouée: {e}"))
}

#[tauri::command]
pub async fn net_fetch_steamspy(
    query: String,
    net: State<'_, NetworkState>,
) -> Result<String, String> {
    let clean = query.trim_start_matches('?');
    let url = format!("https://steamspy.com/api.php?{clean}");
    let res = net
        .client
        .get(&url)
        .header(ACCEPT, "application/json")
        .send()
        .await
        .map_err(|e| format!("Erreur réseau SteamSpy: {e}"))?;

    let status = res.status();
    if !status.is_success() {
        return Err(format!("SteamSpy HTTP {}", status.as_u16()));
    }
    res.text()
        .await
        .map_err(|e| format!("Lecture réponse SteamSpy échouée: {e}"))
}

#[tauri::command]
pub async fn net_fetch_source_json(
    url: String,
    etag: Option<String>,
    last_modified: Option<String>,
    net: State<'_, NetworkState>,
) -> Result<SourceFetchResult, String> {
    let parsed = Url::parse(url.trim()).map_err(|_| "URL de source invalide".to_string())?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("Protocole non autorisé (http/https uniquement)".into());
    }
    let host = parsed.host_str().unwrap_or_default();
    if is_private_or_local_host(host) {
        return Err("Hôte local ou privé non autorisé".into());
    }

    let mut headers = HeaderMap::new();
    headers.insert(ACCEPT, HeaderValue::from_static("application/json, text/plain, */*"));
    if let Some(ref val) = etag {
        if let Ok(hv) = HeaderValue::from_str(val) {
            headers.insert(IF_NONE_MATCH, hv);
        }
    }
    if let Some(ref val) = last_modified {
        if let Ok(hv) = HeaderValue::from_str(val) {
            headers.insert(IF_MODIFIED_SINCE, hv);
        }
    }

    let res = net
        .client
        .get(parsed)
        .headers(headers)
        .send()
        .await
        .map_err(|e| {
            log_error!("network", "Erreur réseau source ({url}): {e}");
            format!("Erreur réseau source: {e}")
        })?;

    let status = res.status().as_u16();
    let res_etag = res
        .headers()
        .get("etag")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let res_last_mod = res
        .headers()
        .get("last-modified")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    if status == 304 {
        return Ok(SourceFetchResult {
            status,
            body: String::new(),
            etag: res_etag,
            last_modified: res_last_mod,
            byte_size: 0,
        });
    }

    if !(200..300).contains(&status) {
        log_warn!("network", "Source HTTP {status} pour {url}");
        return Err(format!("HTTP {status} lors du téléchargement de la source"));
    }

    let mut bytes = Vec::new();
    let mut stream = res.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("Erreur lecture flux source: {e}"))?;
        if bytes.len() + chunk.len() > MAX_SOURCE_BYTES {
            return Err("Payload source trop volumineux (>55 Mo)".into());
        }
        bytes.extend_from_slice(&chunk);
    }

    let byte_size = bytes.len();
    let body = String::from_utf8(bytes)
        .map_err(|_| "Encodage UTF-8 invalide pour la source JSON".to_string())?;

    Ok(SourceFetchResult {
        status,
        body,
        etag: res_etag,
        last_modified: res_last_mod,
        byte_size,
    })
}

#[cfg(test)]
mod tests {
    use super::is_private_or_local_host;

    #[test]
    fn blocks_local_and_private_hosts() {
        assert!(is_private_or_local_host("localhost"));
        assert!(is_private_or_local_host("127.0.0.1"));
        assert!(is_private_or_local_host("192.168.1.10"));
        assert!(is_private_or_local_host("10.0.0.1"));
        assert!(is_private_or_local_host("172.16.0.5"));
        assert!(is_private_or_local_host("nas.local"));
        assert!(!is_private_or_local_host("hydralinks.cloud"));
        assert!(!is_private_or_local_host("raw.githubusercontent.com"));
    }
}
