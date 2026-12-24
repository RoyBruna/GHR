use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use url::Url;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TerminalConfig {
    pub api_base_url: String,
    pub device_name: String,
    pub auto_lock_minutes: u32,
}

impl Default for TerminalConfig {
    fn default() -> Self {
        let default_url = if cfg!(debug_assertions) {
            "http://localhost:3000"
        } else {
            "https://ghr.ejemplo.com"
        };
        Self {
            api_base_url: default_url.to_string(),
            device_name: "Recepción Principal".to_string(),
            auto_lock_minutes: 15,
        }
    }
}

pub fn validate_api_base_url(raw: &str, allow_local_http: bool) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Ingresá la URL del servidor GHR.".to_string());
    }

    let parsed = Url::parse(trimmed)
        .map_err(|_| "La URL del servidor no tiene un formato válido.".to_string())?;

    if parsed.scheme() == "postgres" || parsed.scheme() == "postgresql" {
        return Err(
            "Nunca se permite conectar el cliente de escritorio directo a PostgreSQL/Neon."
                .to_string(),
        );
    }

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("La URL no puede contener credenciales embebidas.".to_string());
    }

    let host = parsed
        .host_str()
        .ok_or_else(|| "La URL debe incluir un nombre de host válido.".to_string())?
        .to_lowercase();

    if host.ends_with(".neon.tech") || host.contains("neon.tech") {
        return Err("La terminal debe comunicarse únicamente con la API HTTPS de GHR.".to_string());
    }

    let is_local = host == "localhost" || host == "127.0.0.1" || host == "::1";
    let origin = parsed.origin().ascii_serialization();

    if parsed.scheme() == "https" {
        return Ok(origin);
    }

    if parsed.scheme() == "http" && allow_local_http && is_local {
        return Ok(origin);
    }

    Err("La conexión en producción requiere HTTPS obligatorio.".to_string())
}

pub fn validate_config(cfg: &TerminalConfig, allow_local_http: bool) -> Result<TerminalConfig, String> {
    let api_base_url = validate_api_base_url(&cfg.api_base_url, allow_local_http)?;
    let device_name = cfg.device_name.trim().to_string();
    if device_name.len() < 2 || device_name.len() > 120 {
        return Err("El nombre del puesto debe tener entre 2 y 120 caracteres.".to_string());
    }
    if !(5..=60).contains(&cfg.auto_lock_minutes) {
        return Err("El bloqueo automático debe estar entre 5 y 60 minutos.".to_string());
    }
    Ok(TerminalConfig {
        api_base_url,
        device_name,
        auto_lock_minutes: cfg.auto_lock_minutes,
    })
}

pub fn load_config(path: &PathBuf) -> TerminalConfig {
    let raw = match fs::read_to_string(path) {
        Ok(content) => content,
        Err(_) => return TerminalConfig::default(),
    };
    let parsed: TerminalConfig = match serde_json::from_str(&raw) {
        Ok(cfg) => cfg,
        Err(_) => return TerminalConfig::default(),
    };
    validate_config(&parsed, cfg!(debug_assertions)).unwrap_or_default()
}

pub fn save_config(path: &PathBuf, cfg: &TerminalConfig) -> Result<TerminalConfig, String> {
    let validated = validate_config(cfg, cfg!(debug_assertions))?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|_| "No se pudo crear el directorio de configuración.".to_string())?;
    }
    let json = serde_json::to_string_pretty(&validated)
        .map_err(|_| "No se pudo serializar la configuración.".to_string())?;
    fs::write(path, json)
        .map_err(|_| "No se pudo guardar el archivo de configuración.".to_string())?;
    Ok(validated)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_db_and_neon_urls() {
        assert!(validate_api_base_url("postgresql://u:p@ep-1.neon.tech/db", true).is_err());
        assert!(validate_api_base_url("https://ep-1.sa-east-1.aws.neon.tech", true).is_err());
        assert!(validate_api_base_url("https://user:pass@hotel.example.com", false).is_err());
        assert!(validate_api_base_url("http://hotel.example.com", false).is_err());
    }

    #[test]
    fn accepts_https_and_dev_localhost() {
        assert_eq!(
            validate_api_base_url("https://ghr.hotel.com/api/v1", false).unwrap(),
            "https://ghr.hotel.com"
        );
        assert_eq!(
            validate_api_base_url("http://localhost:3000/", true).unwrap(),
            "http://localhost:3000"
        );
        assert!(validate_api_base_url("http://localhost:3000/", false).is_err());
    }
}
