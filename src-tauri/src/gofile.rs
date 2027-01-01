//! Résolveur Gofile répliquant l'approche de Hydra Launcher.
//!
//! GoFile protège son API avec un « website token » (`wt`) calculé par un
//! script JavaScript obfusqué (`wt.obf.js`). Hydra exécute ce script dans un
//! moteur JS embarqué (rquickjs) pour en extraire le « secret », puis calcule
//! le token et l'envoie via l'en-tête `X-Website-Token`. On reproduit ici le
//! même flux.

use std::collections::HashSet;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use regex::Regex;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

const LANGUAGE: &str = "en-US";
const TIMEOUT: Duration = Duration::from_millis(15_000);
const WEBSITE_URL: &str = "https://gofile.io/";
const WEBSITE_TOKEN_SCRIPT_URLS: [&str; 2] = [
    "https://gofile.io/js/wt.obf.js",
    "https://gofile.io/dist/js/wt.obf.js",
];
const PAGE_SIZE: u32 = 1000;

struct State {
    token: Option<String>,
    secret: Option<String>,
}

impl Default for State {
    fn default() -> Self {
        Self {
            token: None,
            secret: None,
        }
    }
}

fn state() -> &'static Mutex<State> {
    static STATE: OnceLock<Mutex<State>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(State::default()))
}

fn user_agent() -> &'static str {
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
}

fn sha256_hex(input: &str) -> String {
    Sha256::digest(input.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Le website token, identique au calcul de Hydra :
/// `sha256("{ua}::{lang}::{account_token}::{slot}::{secret}")`.
fn website_token(user_agent: &str, account_token: &str, secret: &str, now_ms: i64) -> String {
    let slot = now_ms / 1000 / 14400;
    sha256_hex(&format!(
        "{user_agent}::{LANGUAGE}::{account_token}::{slot}::{secret}"
    ))
}

/// Exécute le script `wt.obf.js` de GoFile dans un moteur JS sandboxé et lit
/// le secret en interceptant la fonction `_sha256` qu'il appelle.
fn extract_website_token_secret(script: &str) -> Result<String, String> {
    use rquickjs::{Context as JsContext, Runtime};

    const PROBE_UA: &str = "HydraGofileUserAgent";
    const PROBE_LANGUAGE: &str = "HydraGofileLanguage";
    const PROBE_TOKEN: &str = "HydraGofileToken";

    let runtime = Runtime::new().map_err(|e| format!("rquickjs Runtime: {e}"))?;
    runtime.set_memory_limit(64 * 1024 * 1024);
    runtime.set_max_stack_size(1024 * 1024);

    let context = JsContext::full(&runtime).map_err(|e| format!("rquickjs Context: {e}"))?;

    let prelude = format!(
        r#"var navigator = {{ userAgent: {ua}, language: {lang} }};
var appdata = {{}};
var console = {{ error: function () {{}}, log: function () {{}}, warn: function () {{}} }};
var window = {{ location: {{ hostname: "gofile.io", search: "" }}, navigator: navigator }};"#,
        ua = json!(PROBE_UA),
        lang = json!(PROBE_LANGUAGE),
    );

    let raw = context.with(|ctx| -> Result<String, String> {
        ctx.eval::<(), _>(prelude.as_str())
            .map_err(|e| format!("eval prelude: {e}"))?;
        ctx.eval::<(), _>(script)
            .map_err(|e| format!("eval script: {e}"))?;

        let is_function: bool = ctx
            .eval("typeof generateWT === 'function'")
            .map_err(|e| format!("eval typeof generateWT: {e}"))?;
        if !is_function {
            return Err("Gofile WT generator was not found".to_string());
        }

        ctx.eval::<(), _>(
            r#"var __hydraRawHashInput;
_sha256 = function (input) { __hydraRawHashInput = String(input); return "0".repeat(64); };"#,
        )
        .map_err(|e| format!("eval _sha256 shim: {e}"))?;

        ctx.eval::<rquickjs::Value, _>(format!("generateWT({})", json!(PROBE_TOKEN)))
            .map_err(|e| format!("eval generateWT: {e}"))?;

        let raw: Option<String> = ctx
            .eval("typeof __hydraRawHashInput === 'string' ? __hydraRawHashInput : null")
            .map_err(|e| format!("read raw hash input: {e}"))?;

        raw.ok_or_else(|| "Gofile WT generator did not hash any input".to_string())
    })?;

    let prefix = format!("{PROBE_UA}::{PROBE_LANGUAGE}::{PROBE_TOKEN}::");
    let Some(rest) = raw.strip_prefix(&prefix) else {
        return Err("Gofile WT generator format is unsupported".to_string());
    };
    // `${timeSlot}::${secret}` : tout ce qui suit le slot.
    let mut parts = rest.split("::");
    parts.next();
    let secret = parts.collect::<Vec<_>>().join("::").trim().to_string();
    if secret.is_empty() {
        return Err("Gofile WT secret was empty".to_string());
    }
    Ok(secret)
}

/// Extrait l'URL du `<script src="…wt….js">` depuis le HTML de gofile.io.
fn website_token_script_url(html: &str) -> Option<String> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| {
        Regex::new(r#"(?i)<script[^>]+src=["']([^"']*wt[^"'/]*\.js)["']"#).expect("regex")
    });
    let src = re.captures(html)?.get(1)?.as_str();
    let url = reqwest::Url::parse(WEBSITE_URL).ok()?.join(src).ok()?;
    let host = url.host_str().unwrap_or_default();
    if url.scheme() != "https" || !(host == "gofile.io" || host.ends_with(".gofile.io")) {
        return None;
    }
    Some(url.to_string())
}

async fn discover_script_url(client: &reqwest::Client) -> Option<String> {
    let res = client
        .get(WEBSITE_URL)
        .header("User-Agent", user_agent())
        .header("Accept", "text/html,application/xhtml+xml")
        .timeout(TIMEOUT)
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let html = res.text().await.ok()?;
    website_token_script_url(&html)
}

async fn fetch_script(client: &reqwest::Client, url: &str) -> Result<String, String> {
    let res = client
        .get(url)
        .header("User-Agent", user_agent())
        .header("Accept", "application/javascript, text/javascript, */*;q=0.8")
        .header("Referer", WEBSITE_URL)
        .timeout(TIMEOUT)
        .send()
        .await
        .map_err(|e| format!("Gofile script téléchargement: {e}"))?;
    if !res.status().is_success() {
        return Err(format!(
            "Script WT Gofile indisponible: HTTP {}",
            res.status().as_u16()
        ));
    }
    let script = res
        .text()
        .await
        .map_err(|e| format!("Lecture script WT Gofile: {e}"))?;
    if script.trim_start().starts_with('<') {
        return Err(format!("L'URL du script WT renvoie du HTML: {url}"));
    }
    Ok(script)
}

async fn website_token_secret(client: &reqwest::Client) -> Result<String, String> {
    if let Some(secret) = state().lock().unwrap().secret.clone() {
        return Ok(secret);
    }

    let mut urls: Vec<String> = Vec::new();
    if let Some(found) = discover_script_url(client).await {
        urls.push(found);
    }
    for url in WEBSITE_TOKEN_SCRIPT_URLS {
        if !urls.iter().any(|u| u == url) {
            urls.push(url.to_string());
        }
    }

    let mut last = Err("Impossible de charger le script WT Gofile".to_string());
    for url in urls {
        let attempt = async {
            let script = fetch_script(client, &url).await?;
            let script = script.clone();
            tokio::task::spawn_blocking(move || extract_website_token_secret(&script))
                .await
                .map_err(|e| e.to_string())?
        }
        .await;
        match attempt {
            Ok(secret) => {
                let mut s = state().lock().unwrap();
                s.secret = Some(secret.clone());
                return Ok(secret);
            }
            Err(error) => {
                log_warn!("gofile", "Échec script WT depuis {url}: {error}");
                last = Err(error);
            }
        }
    }

    last
}

async fn generate_website_token(
    client: &reqwest::Client,
    account_token: &str,
) -> Result<String, String> {
    let secret = website_token_secret(client).await?;
    Ok(website_token(
        user_agent(),
        account_token,
        &secret,
        chrono::Utc::now().timestamp_millis(),
    ))
}

fn base_headers(
    request: reqwest::RequestBuilder,
    account_token: Option<&str>,
) -> reqwest::RequestBuilder {
    let request = request
        .header("User-Agent", user_agent())
        .header("Accept", "application/json")
        .header("Connection", "keep-alive")
        .header("Origin", "https://gofile.io")
        .header("Referer", "https://gofile.io/");
    match account_token {
        Some(token) if !token.is_empty() => request.bearer_auth(token),
        _ => request,
    }
}

async fn create_guest_token(client: &reqwest::Client) -> Result<String, String> {
    let website_token = generate_website_token(client, "").await?;
    let url = "https://api.gofile.io/accounts";
    let res = base_headers(client.post(url), None)
        .header("X-Website-Token", website_token)
        .header("X-BL", LANGUAGE)
        .timeout(TIMEOUT)
        .send()
        .await
        .map_err(|e| format!("Gofile API compte indisponible: {e}"))?;

    let status = res.status().as_u16();
    let payload: Value = res
        .json()
        .await
        .map_err(|e| format!("Réponse Gofile compte invalide: {e}"))?;

    let api_status = payload
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if api_status == "error-rateLimit" || status == 429 {
        return Err("Gofile rate limit atteint — activez un VPN et réessayez.".to_string());
    }
    if api_status == "ok" {
        if let Some(token) = payload
            .get("data")
            .and_then(|d| d.get("token"))
            .and_then(Value::as_str)
            .filter(|t| !t.is_empty())
        {
            return Ok(token.to_string());
        }
    }
    Err(format!(
        "Création du compte Gofile échouée: {}",
        if api_status.is_empty() {
            status.to_string()
        } else {
            api_status.to_string()
        }
    ))
}

async fn authorize(client: &reqwest::Client) -> Result<String, String> {
    if let Some(token) = state().lock().unwrap().token.clone() {
        return Ok(token);
    }
    let token = create_guest_token(client).await?;
    state().lock().unwrap().token = Some(token.clone());
    Ok(token)
}

async fn content_page(
    client: &reqwest::Client,
    id: &str,
    account_token: &str,
    page: u32,
) -> Result<(Value, u32), String> {
    let query = format!(
        "page={page}&pageSize={PAGE_SIZE}&sortField=createTime&sortDirection=-1"
    );
    let website_token = generate_website_token(client, account_token).await?;
    let url = format!("https://api.gofile.io/contents/{id}?{query}");

    let res = base_headers(client.get(&url), Some(account_token))
        .header("X-Website-Token", website_token)
        .header("X-BL", LANGUAGE)
        .timeout(TIMEOUT)
        .send()
        .await
        .map_err(|e| format!("Gofile API contenu indisponible: {e}"))?;

    let status = res.status().as_u16();
    let payload: Value = res
        .json()
        .await
        .map_err(|e| format!("Réponse Gofile contenu invalide: {e}"))?;

    let api_status = payload
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if api_status == "error-rateLimit" || status == 429 {
        return Err("Gofile rate limit atteint — activez un VPN et réessayez.".to_string());
    }
    if api_status != "ok" {
        return Err(format!(
            "Gofile contenu indisponible ({})",
            if api_status.is_empty() {
                status.to_string()
            } else {
                api_status.to_string()
            }
        ));
    }

    let data = payload
        .get("data")
        .cloned()
        .filter(|d| d.is_object())
        .unwrap_or(Value::Null);
    let total = payload
        .get("metadata")
        .and_then(|m| m.get("totalPages"))
        .and_then(Value::as_u64)
        .unwrap_or(1)
        .max(1) as u32;

    Ok((data, total))
}

/// Parcourt l'arbre de contenu (dossiers/fichiers) pour trouver le premier
/// lien de fichier, de façon itérative.
async fn find_file_link(
    client: &reqwest::Client,
    root_id: &str,
    account_token: &str,
) -> Result<String, String> {
    let mut stack: Vec<String> = vec![root_id.to_string()];
    let mut visited: HashSet<String> = HashSet::new();

    while let Some(id) = stack.pop() {
        if !visited.insert(id.clone()) {
            continue;
        }

        let (data, total) = content_page(client, &id, account_token, 1).await?;
        let mut pages: Vec<Value> = vec![data];
        for page in 2..=total {
            pages.push(content_page(client, &id, account_token, page).await?.0);
        }

        for content in pages {
            if content.is_null() {
                continue;
            }
            // Fichier direct ?
            if content.get("type").and_then(Value::as_str) == Some("file") {
                if let Some(link) = content
                    .get("link")
                    .and_then(Value::as_str)
                    .filter(|l| !l.is_empty())
                {
                    return Ok(link.to_string());
                }
            }
            // Sinon, parcourt les enfants de ce dossier.
            let children: Vec<Value> = match content.get("children") {
                Some(Value::Object(map)) => map.values().cloned().collect(),
                _ => Vec::new(),
            };
            for child in children {
                let kind = child.get("type").and_then(Value::as_str);
                if kind == Some("file") {
                    if let Some(link) = child
                        .get("link")
                        .and_then(Value::as_str)
                        .filter(|l| !l.is_empty())
                    {
                        return Ok(link.to_string());
                    }
                } else if kind == Some("folder") {
                    if child.get("canAccess").and_then(Value::as_bool) == Some(false) {
                        continue;
                    }
                    if let Some(child_id) = child
                        .get("id")
                        .and_then(Value::as_str)
                        .filter(|s| !s.is_empty())
                    {
                        stack.push(child_id.to_string());
                    }
                }
            }
        }
    }

    Err("Aucun fichier trouvé dans le contenu Gofile".to_string())
}

/// Extrait l'identifiant depuis une URL `gofile.io/d/<id>`.
fn parse_id(uri: &str) -> Result<String, String> {
    let url = reqwest::Url::parse(uri.trim()).map_err(|_| "URL Gofile invalide".to_string())?;
    url.path_segments()
        .and_then(|mut s| s.rfind(|p| !p.is_empty()))
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Lien Gofile invalide (identifiant manquant)".to_string())
}

/// Résout un lien Gofile en `(url_directe, token_invité)`.
pub async fn resolve(client: &reqwest::Client, uri: &str) -> Result<(String, String), String> {
    let id = parse_id(uri)?;
    let token = authorize(client).await?;
    let link = find_file_link(client, &id, &token).await?;
    Ok((link, token))
}