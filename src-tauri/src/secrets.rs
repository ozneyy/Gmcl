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
