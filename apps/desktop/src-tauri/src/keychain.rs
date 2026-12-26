use keyring::Entry;
use zeroize::Zeroize;

const SERVICE_NAME: &str = "com.ghr.desktop.session";
const ACCESS_TOKEN_KEY: &str = "access_token";
const REFRESH_TOKEN_KEY: &str = "refresh_token";

#[derive(Debug, Clone)]
pub struct StoredTokens {
    pub access_token: String,
    pub refresh_token: String,
}

impl Drop for StoredTokens {
    fn drop(&mut self) {
        self.access_token.zeroize();
        self.refresh_token.zeroize();
    }
}

fn entry(key: &str) -> Result<Entry, String> {
    Entry::new(SERVICE_NAME, key)
        .map_err(|_| "No se pudo acceder al Administrador de Credenciales de Windows.".to_string())
}

pub fn store_tokens(access_token: &str, refresh_token: &str) -> Result<(), String> {
    entry(ACCESS_TOKEN_KEY)?
        .set_password(access_token)
        .map_err(|_| "No se pudo guardar el token de acceso en el Keychain.".to_string())?;
    entry(REFRESH_TOKEN_KEY)?
        .set_password(refresh_token)
        .map_err(|_| "No se pudo guardar el refresh token en el Keychain.".to_string())?;
    Ok(())
}

pub fn load_tokens() -> Option<StoredTokens> {
    let access_token = entry(ACCESS_TOKEN_KEY).ok()?.get_password().ok()?;
    let refresh_token = entry(REFRESH_TOKEN_KEY).ok()?.get_password().ok()?;
    if access_token.is_empty() || refresh_token.is_empty() {
        return None;
    }
    Some(StoredTokens {
        access_token,
        refresh_token,
    })
}

pub fn clear_tokens() {
    if let Ok(e) = entry(ACCESS_TOKEN_KEY) {
        let _ = e.delete_credential();
    }
    if let Ok(e) = entry(REFRESH_TOKEN_KEY) {
        let _ = e.delete_credential();
    }
}
