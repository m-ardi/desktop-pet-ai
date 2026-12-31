use keyring::{Entry, Error as KeyringError};
use serde::Serialize;

const KEYRING_SERVICE: &str = "com.desktoppet.ai";
const GEMINI_ACCOUNT: &str = "gemini_api_key";
const ELEVENLABS_ACCOUNT: &str = "elevenlabs_api_key";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeyStatuses {
    pub has_gemini_key: bool,
    pub has_elevenlabs_key: bool,
}

fn account_for_provider(provider: &str) -> Result<&'static str, String> {
    match provider.trim().to_ascii_lowercase().as_str() {
        "gemini" => Ok(GEMINI_ACCOUNT),
        "elevenlabs" => Ok(ELEVENLABS_ACCOUNT),
        _ => Err("Provider API key tidak dikenali.".to_string()),
    }
}

fn entry_for_provider(provider: &str) -> Result<Entry, String> {
    let account = account_for_provider(provider)?;
    Entry::new(KEYRING_SERVICE, account)
        .map_err(|e| format!("Gagal mengakses secure storage OS: {e}"))
}

pub fn get_api_key(provider: &str) -> Result<Option<String>, String> {
    let entry = entry_for_provider(provider)?;
    match entry.get_password() {
        Ok(secret) => {
            let trimmed = secret.trim().to_string();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(trimmed))
            }
        }
        Err(KeyringError::NoEntry) => Ok(None),
        Err(err) => Err(format!("Gagal membaca API key dari keychain OS: {err}")),
    }
}

pub fn set_api_key(provider: &str, value: &str) -> Result<(), String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return delete_api_key(provider);
    }
    let entry = entry_for_provider(provider)?;
    entry
        .set_password(trimmed)
        .map_err(|e| format!("Gagal menyimpan API key ke keychain OS: {e}"))
}

pub fn delete_api_key(provider: &str) -> Result<(), String> {
    let entry = entry_for_provider(provider)?;
    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(err) => Err(format!("Gagal menghapus API key dari keychain OS: {err}")),
    }
}

pub fn get_key_statuses() -> Result<ApiKeyStatuses, String> {
    let has_gemini_key = get_api_key("gemini")?.is_some();
    let has_elevenlabs_key = get_api_key("elevenlabs")?.is_some();
    Ok(ApiKeyStatuses {
        has_gemini_key,
        has_elevenlabs_key,
    })
}
