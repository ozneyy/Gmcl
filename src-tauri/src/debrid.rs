use crate::network::NetworkState;
use crate::secrets;
use serde::Serialize;
use serde_json::Value;
use tauri::State;

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DebridTestResult {
    pub connected: bool,
    pub plan_label: String,
    pub username: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedDirectLink {
    pub url: String,
    pub filename: Option<String>,
    pub file_size: Option<u64>,
}

pub async fn resolve_release_url(
    client: &reqwest::Client,
    provider_id: &str,
    api_key: &str,
    uri: &str,
) -> Result<Vec<ResolvedDirectLink>, String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err("Clé API débrideur manquante".into());
    }
    let is_magnet = uri.trim().to_ascii_lowercase().starts_with("magnet:");
    log_info!(
        "debrid",
        "Résolution release via {provider_id} (type={})",
        if is_magnet { "magnet" } else { "ddl" }
    );

    let res = match provider_id {
        "realdebrid" => {
            if is_magnet {
                rd_resolve_magnet(client, key, uri).await
            } else {
                Ok(vec![rd_unrestrict(client, key, uri).await?])
            }
        }
        "torbox" => {
            if is_magnet {
                torbox_resolve_magnet(client, key, uri).await
            } else {
                torbox_resolve_webdl(client, key, uri).await
            }
        }
        "alldebrid" => {
            if is_magnet {
                ad_resolve_magnet(client, key, uri).await
            } else {
                Ok(vec![ad_unlock(client, key, uri).await?])
            }
        }
        _ => Err(format!("Débrideur non supporté: {provider_id}")),
    };
    match &res {
        Ok(links) => log_info!(
            "debrid",
            "Résolution {provider_id} OK ({} lien(s))",
            links.len()
        ),
        Err(e) => log_error!("debrid", "Échec résolution {provider_id}: {e}"),
    }
    res
}

#[tauri::command]
pub async fn debrid_test_account(
    provider_id: String,
    api_key: String,
    net: State<'_, NetworkState>,
) -> Result<DebridTestResult, String> {
    let key = api_key.trim().to_string();
    let effective_key = if key.is_empty() {
        secrets::get_debrid_api_key(&provider_id).unwrap_or_default()
    } else {
        key
    };

    if effective_key.is_empty() {
        return Ok(DebridTestResult {
            connected: false,
            plan_label: "Non configuré".into(),
            username: None,
            error: Some("Clé API vide".into()),
        });
    }

    log_info!("debrid", "Test de connexion compte {provider_id}");
    let res = match provider_id.as_str() {
        "realdebrid" => test_realdebrid(&net.client, &effective_key).await,
        "torbox" => test_torbox(&net.client, &effective_key).await,
        "alldebrid" => test_alldebrid(&net.client, &effective_key).await,
        _ => Err(format!("Débrideur inconnu: {provider_id}")),
    };
    match &res {
        Ok(r) if r.connected => log_info!("debrid", "Compte {provider_id} connecté ({})", r.plan_label),
        Ok(r) => log_warn!("debrid", "Compte {provider_id} non connecté: {:?}", r.error),
        Err(e) => log_error!("debrid", "Erreur test compte {provider_id}: {e}"),
    }
    res
}

#[tauri::command]
pub async fn debrid_resolve_release(
    provider_id: String,
    uri: String,
    api_key: Option<String>,
    net: State<'_, NetworkState>,
) -> Result<Vec<ResolvedDirectLink>, String> {
    let effective_key = api_key
        .filter(|s| !s.trim().is_empty())
        .or_else(|| secrets::get_debrid_api_key(&provider_id))
        .unwrap_or_default();
    resolve_release_url(&net.client, &provider_id, &effective_key, &uri).await
}

async fn test_realdebrid(client: &reqwest::Client, key: &str) -> Result<DebridTestResult, String> {
    let res = client
        .get("https://api.real-debrid.com/rest/1.0/user")
        .bearer_auth(key)
        .send()
        .await
        .map_err(|e| format!("Erreur réseau Real-Debrid: {e}"))?;

    if !res.status().is_success() {
        return Ok(DebridTestResult {
            connected: false,
            plan_label: "Clé invalide".into(),
            username: None,
            error: Some(format!("HTTP {}", res.status().as_u16())),
        });
    }
    let json: Value = res.json().await.map_err(|e| e.to_string())?;
    let username = json.get("username").and_then(|v| v.as_str()).map(String::from);
    let acc_type = json.get("type").and_then(|v| v.as_str()).unwrap_or("free");
    let plan = if acc_type.eq_ignore_ascii_case("premium") {
        format!("Premium · {}", username.as_deref().unwrap_or("Connecté"))
    } else {
        format!("Gratuit · {}", username.as_deref().unwrap_or("Connecté"))
    };

    Ok(DebridTestResult {
        connected: true,
        plan_label: plan,
        username,
        error: None,
    })
}

async fn test_torbox(client: &reqwest::Client, key: &str) -> Result<DebridTestResult, String> {
    let res = client
        .get("https://api.torbox.app/v1/api/user/me")
        .bearer_auth(key)
        .send()
        .await
        .map_err(|e| format!("Erreur réseau TorBox: {e}"))?;

    if !res.status().is_success() {
        return Ok(DebridTestResult {
            connected: false,
            plan_label: "Clé invalide".into(),
            username: None,
            error: Some(format!("HTTP {}", res.status().as_u16())),
        });
    }
    let json: Value = res.json().await.map_err(|e| e.to_string())?;
    let ok = json.get("success").and_then(|v| v.as_bool()).unwrap_or(false);
    if !ok {
        let msg = json
            .get("detail")
            .and_then(|v| v.as_str())
            .unwrap_or("Authentification refusée");
        return Ok(DebridTestResult {
            connected: false,
            plan_label: "Clé invalide".into(),
            username: None,
            error: Some(msg.into()),
        });
    }
    let data = json.get("data");
    let email = data
        .and_then(|d| d.get("email"))
        .and_then(|v| v.as_str())
        .map(String::from);
    let plan_id = data.and_then(|d| d.get("plan")).and_then(|v| v.as_i64()).unwrap_or(0);
    let tier = match plan_id {
        1 => "Essential",
        2 => "Pro",
        3 => "Standard",
        _ => "Free",
    };

    Ok(DebridTestResult {
        connected: true,
        plan_label: format!("{tier} · {}", email.as_deref().unwrap_or("Connecté")),
        username: email,
        error: None,
    })
}

async fn test_alldebrid(client: &reqwest::Client, key: &str) -> Result<DebridTestResult, String> {
    let res = client
        .get("https://api.alldebrid.com/v4/user?agent=Gmcl")
        .bearer_auth(key)
        .send()
        .await
        .map_err(|e| format!("Erreur réseau AllDebrid: {e}"))?;

    if !res.status().is_success() {
        return Ok(DebridTestResult {
            connected: false,
            plan_label: "Clé invalide".into(),
            username: None,
            error: Some(format!("HTTP {}", res.status().as_u16())),
        });
    }
    let json: Value = res.json().await.map_err(|e| e.to_string())?;
    let status = json.get("status").and_then(|v| v.as_str()).unwrap_or("");
    if status != "success" {
        let msg = json
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .unwrap_or("Clé API invalide");
        return Ok(DebridTestResult {
            connected: false,
            plan_label: "Clé invalide".into(),
            username: None,
            error: Some(msg.into()),
        });
    }

    let username = json
        .pointer("/data/user/username")
        .and_then(|v| v.as_str())
        .map(String::from);
    let is_premium = json
        .pointer("/data/user/isPremium")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let plan = if is_premium {
        format!("Premium · {}", username.as_deref().unwrap_or("Connecté"))
    } else {
        format!("Gratuit · {}", username.as_deref().unwrap_or("Connecté"))
    };

    Ok(DebridTestResult {
        connected: true,
        plan_label: plan,
        username,
        error: None,
    })
}

async fn rd_unrestrict(
    client: &reqwest::Client,
    key: &str,
    link: &str,
) -> Result<ResolvedDirectLink, String> {
    let res = client
        .post("https://api.real-debrid.com/rest/1.0/unrestrict/link")
        .bearer_auth(key)
        .form(&[("link", link)])
        .send()
        .await
        .map_err(|e| format!("Real-Debrid unrestrict échoué: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("Real-Debrid HTTP {}", res.status().as_u16()));
    }
    let json: Value = res.json().await.map_err(|e| e.to_string())?;
    let url = json
        .get("download")
        .and_then(|v| v.as_str())
        .ok_or("Lien direct absent de la réponse Real-Debrid")?
        .to_string();
    Ok(ResolvedDirectLink {
        url,
        filename: json.get("filename").and_then(|v| v.as_str()).map(String::from),
        file_size: json.get("filesize").and_then(|v| v.as_u64()),
    })
}

async fn rd_resolve_magnet(
    client: &reqwest::Client,
    key: &str,
    magnet: &str,
) -> Result<Vec<ResolvedDirectLink>, String> {
    let add = client
        .post("https://api.real-debrid.com/rest/1.0/torrents/addMagnet")
        .bearer_auth(key)
        .form(&[("magnet", magnet)])
        .send()
        .await
        .map_err(|e| format!("Real-Debrid addMagnet échoué: {e}"))?;
    if !add.status().is_success() {
        return Err(format!("Real-Debrid addMagnet HTTP {}", add.status().as_u16()));
    }
    let add_json: Value = add.json().await.map_err(|e| e.to_string())?;
    let torrent_id = add_json
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or("ID torrent Real-Debrid manquant")?;

    let _ = client
        .post(format!(
            "https://api.real-debrid.com/rest/1.0/torrents/selectFiles/{torrent_id}"
        ))
        .bearer_auth(key)
        .form(&[("files", "all")])
        .send()
        .await;

    let info_res = client
        .get(format!(
            "https://api.real-debrid.com/rest/1.0/torrents/info/{torrent_id}"
        ))
        .bearer_auth(key)
        .send()
        .await
        .map_err(|e| format!("Real-Debrid info échoué: {e}"))?;
    let info: Value = info_res.json().await.map_err(|e| e.to_string())?;
    let links = info
        .get("links")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    if links.is_empty() {
        return Err("Torrent non encore en cache sur Real-Debrid (mise en cache démarrée)".into());
    }

    let mut out = Vec::new();
    for l in links {
        if let Some(s) = l.as_str() {
            out.push(rd_unrestrict(client, key, s).await?);
        }
    }
    Ok(out)
}

async fn torbox_resolve_magnet(
    client: &reqwest::Client,
    key: &str,
    magnet: &str,
) -> Result<Vec<ResolvedDirectLink>, String> {
    let create = client
        .post("https://api.torbox.app/v1/api/torrents/createtorrent")
        .bearer_auth(key)
        .form(&[("magnet", magnet)])
        .send()
        .await
        .map_err(|e| format!("TorBox createtorrent échoué: {e}"))?;
    let json: Value = create.json().await.map_err(|e| e.to_string())?;
    let torrent_id = json
        .pointer("/data/torrent_id")
        .and_then(|v| v.as_i64())
        .ok_or("TorBox: torrent_id non retourné")?;

    let dl_res = client
        .get("https://api.torbox.app/v1/api/torrents/requestdl")
        .query(&[
            ("token", key),
            ("torrent_id", &torrent_id.to_string()),
            ("zip_link", "true"),
        ])
        .send()
        .await
        .map_err(|e| format!("TorBox requestdl échoué: {e}"))?;
    let dl_json: Value = dl_res.json().await.map_err(|e| e.to_string())?;
    let url = dl_json
        .get("data")
        .and_then(|v| v.as_str())
        .ok_or("TorBox: lien non prêt (mise en cache en cours)")?
        .to_string();

    Ok(vec![ResolvedDirectLink {
        url,
        filename: None,
        file_size: None,
    }])
}

async fn torbox_resolve_webdl(
    client: &reqwest::Client,
    key: &str,
    link: &str,
) -> Result<Vec<ResolvedDirectLink>, String> {
    let create = client
        .post("https://api.torbox.app/v1/api/webdl/createwebdownload")
        .bearer_auth(key)
        .form(&[("link", link)])
        .send()
        .await
        .map_err(|e| format!("TorBox webdl échoué: {e}"))?;
    let json: Value = create.json().await.map_err(|e| e.to_string())?;
    let web_id = json
        .pointer("/data/webdownload_id")
        .and_then(|v| v.as_i64())
        .ok_or("TorBox: webdownload_id non retourné")?;

    let dl_res = client
        .get("https://api.torbox.app/v1/api/webdl/requestdl")
        .query(&[("token", key), ("web_id", &web_id.to_string())])
        .send()
        .await
        .map_err(|e| format!("TorBox webdl requestdl échoué: {e}"))?;
    let dl_json: Value = dl_res.json().await.map_err(|e| e.to_string())?;
    let url = dl_json
        .get("data")
        .and_then(|v| v.as_str())
        .ok_or("TorBox: lien DDL non prêt")?
        .to_string();

    Ok(vec![ResolvedDirectLink {
        url,
        filename: None,
        file_size: None,
    }])
}

async fn ad_unlock(
    client: &reqwest::Client,
    key: &str,
    link: &str,
) -> Result<ResolvedDirectLink, String> {
    let res = client
        .get("https://api.alldebrid.com/v4/link/unlock")
        .bearer_auth(key)
        .query(&[("agent", "Gmcl"), ("link", link)])
        .send()
        .await
        .map_err(|e| format!("AllDebrid unlock échoué: {e}"))?;
    let json: Value = res.json().await.map_err(|e| e.to_string())?;
    let url = json
        .pointer("/data/link")
        .and_then(|v| v.as_str())
        .ok_or("AllDebrid: lien débridé absent")?
        .to_string();
    Ok(ResolvedDirectLink {
        url,
        filename: json
            .pointer("/data/filename")
            .and_then(|v| v.as_str())
            .map(String::from),
        file_size: json.pointer("/data/filesize").and_then(|v| v.as_u64()),
    })
}

async fn ad_resolve_magnet(
    client: &reqwest::Client,
    key: &str,
    magnet: &str,
) -> Result<Vec<ResolvedDirectLink>, String> {
    let res = client
        .get("https://api.alldebrid.com/v4/magnet/upload")
        .bearer_auth(key)
        .query(&[("agent", "Gmcl"), ("magnets[]", magnet)])
        .send()
        .await
        .map_err(|e| format!("AllDebrid magnet upload échoué: {e}"))?;
    let json: Value = res.json().await.map_err(|e| e.to_string())?;
    let id = json
        .pointer("/data/magnets/0/id")
        .and_then(|v| v.as_i64())
        .ok_or("AllDebrid: ID magnet manquant")?;

    let status_res = client
        .get("https://api.alldebrid.com/v4/magnet/status")
        .bearer_auth(key)
        .query(&[("agent", "Gmcl"), ("id", &id.to_string())])
        .send()
        .await
        .map_err(|e| format!("AllDebrid status échoué: {e}"))?;
    let status_json: Value = status_res.json().await.map_err(|e| e.to_string())?;
    let links = status_json
        .pointer("/data/magnets/links")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    if links.is_empty() {
        return Err("AllDebrid: magnet non encore prêt en cache".into());
    }

    let mut out = Vec::new();
    for item in links {
        if let Some(l) = item.get("link").and_then(|v| v.as_str()) {
            out.push(ad_unlock(client, key, l).await?);
        }
    }
    Ok(out)
}
