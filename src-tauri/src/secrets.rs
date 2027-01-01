use keyring::Entry;

const SERVICE_NAME: &str = "gmcl.debrid";

pub fn set_debrid_api_key(provider_id: &str, api_key: &str) -> Result<(), String> {
    let entry = Entry::new(SERVICE_NAME, provider_id)
        .map_err(|e| format!("Impossible d'accéder au coffre Windows: {e}"))?;
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        let _ = entry.delete_credential();
        return Ok(());
    }
    entry
        .set_password(trimmed)
        .map_err(|e| format!("Échec sauvegarde clé API dans le coffre Windows: {e}"))
}

pub fn get_debrid_api_key(provider_id: &str) -> Option<String> {
    let entry = Entry::new(SERVICE_NAME, provider_id).ok()?;
    entry.get_password().ok().filter(|s| !s.trim().is_empty())
}

const SGDB_SERVICE_NAME: &str = "gmcl.sgdb";
const SGDB_ACCOUNT_NAME: &str = "api_key";

pub fn set_sgdb_api_key(api_key: &str) -> Result<(), String> {
    let entry = Entry::new(SGDB_SERVICE_NAME, SGDB_ACCOUNT_NAME)
        .map_err(|e| format!("Impossible d'accéder au coffre Windows: {e}"))?;
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        let _ = entry.delete_credential();
        return Ok(());
    }
    entry
        .set_password(trimmed)
        .map_err(|e| format!("Échec sauvegarde clé API SteamGridDB dans le coffre Windows: {e}"))
}

pub fn get_sgdb_api_key() -> Option<String> {
    let entry = Entry::new(SGDB_SERVICE_NAME, SGDB_ACCOUNT_NAME).ok()?;
    entry.get_password().ok().filter(|s| !s.trim().is_empty())
}
