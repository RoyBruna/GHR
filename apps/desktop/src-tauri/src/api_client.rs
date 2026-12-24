use crate::config::{load_config, save_config, TerminalConfig};
use crate::keychain;
use crate::sanitizer::redact_sensitive;
use reqwest::{Client, Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri::State;
use tokio::sync::Mutex;
use uuid::Uuid;

#[derive(Debug, Serialize)]
struct IpcErrorPayload {
    code: String,
    message: String,
}

fn ipc_err(code: &str, message: impl Into<String>) -> String {
    let payload = IpcErrorPayload {
        code: code.to_string(),
        message: message.into(),
    };
    serde_json::to_string(&payload).unwrap_or_else(|_| payload.message)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSessionState {
    pub user: Value,
    pub device_name: String,
}

pub struct AppState {
    pub config_path: PathBuf,
    pub http: Client,
    pub refresh_lock: Arc<Mutex<()>>,
    pub active_email: Arc<Mutex<Option<String>>>,
}

impl AppState {
    pub fn new(config_path: PathBuf) -> Self {
        let http = Client::builder()
            .use_rustls_tls()
            .timeout(Duration::from_secs(15))
            .connect_timeout(Duration::from_secs(8))
            .https_only(!cfg!(debug_assertions))
            .build()
            .expect("Failed to initialize rustls HTTP client");

        Self {
            config_path,
            http,
            refresh_lock: Arc::new(Mutex::new(())),
            active_email: Arc::new(Mutex::new(None)),
        }
    }

    fn current_config(&self) -> TerminalConfig {
        load_config(&self.config_path)
    }

    async fn try_rotate_tokens(&self, api_base_url: &str, stale_access: &str) -> Result<String, String> {
        // Serialize refresh attempts so concurrent 401 responses never trigger false reuse detection.
        let _guard = self.refresh_lock.lock().await;
        let current = keychain::load_tokens()
            .ok_or_else(|| ipc_err("UNAUTHORIZED", "Sesión expirada. Iniciá sesión nuevamente."))?;

        if current.access_token != stale_access {
            return Ok(current.access_token.clone());
        }

        let url = format!("{api_base_url}/api/v1/auth/refresh");
        let resp = self
            .http
            .post(&url)
            .header("Accept", "application/json")
            .json(&json!({ "refreshToken": current.refresh_token }))
            .send()
            .await
            .map_err(|_| ipc_err("OFFLINE", "Sin conexión con el servidor GHR."))?;

        if !resp.status().is_success() {
            keychain::clear_tokens();
            return Err(ipc_err(
                "UNAUTHORIZED",
                "Tu sesión fue revocada o expiró. Volvé a iniciar sesión.",
            ));
        }

        let body: Value = resp
            .json()
            .await
            .map_err(|_| ipc_err("INTERNAL_ERROR", "Respuesta inválida al renovar sesión."))?;

        let next_access = body
            .get("accessToken")
            .and_then(|v| v.as_str())
            .ok_or_else(|| ipc_err("UNAUTHORIZED", "No se recibió un nuevo token de acceso."))?;
        let next_refresh = body
            .get("refreshToken")
            .and_then(|v| v.as_str())
            .ok_or_else(|| ipc_err("UNAUTHORIZED", "No se recibió un nuevo refresh token."))?;

        keychain::store_tokens(next_access, next_refresh)?;
        Ok(next_access.to_string())
    }

    async fn authed_request(
        &self,
        method: Method,
        path: &str,
        body: Option<Value>,
        idempotency_key: Option<String>,
    ) -> Result<Value, String> {
        let cfg = self.current_config();
        let tokens = keychain::load_tokens()
            .ok_or_else(|| ipc_err("UNAUTHORIZED", "No hay una sesión activa."))?;

        let mut access_token = tokens.access_token.clone();

        for attempt in 0..2 {
            let url = format!("{}{}", cfg.api_base_url, path);
            let mut req = self
                .http
                .request(method.clone(), &url)
                .header("Accept", "application/json")
                .bearer_auth(&access_token);

            if let Some(ref key) = idempotency_key {
                req = req.header("Idempotency-Key", key);
            }
            if let Some(ref json_body) = body {
                req = req.json(json_body);
            }

            let resp = req.send().await.map_err(|err| {
                log::warn!("HTTP failure on {}: {}", path, redact_sensitive(&err.to_string()));
                ipc_err(
                    "OFFLINE",
                    "Sin conexión con el servidor GHR. Reintentando automáticamente.",
                )
            })?;

            if resp.status() == StatusCode::UNAUTHORIZED && attempt == 0 {
                access_token = self.try_rotate_tokens(&cfg.api_base_url, &access_token).await?;
                continue;
            }

            let status = resp.status();
            let payload: Value = resp.json().await.unwrap_or(Value::Null);

            if !status.is_success() {
                if status == StatusCode::UNAUTHORIZED {
                    keychain::clear_tokens();
                }
                let code = payload
                    .pointer("/error/code")
                    .and_then(|v| v.as_str())
                    .unwrap_or(if status == StatusCode::FORBIDDEN {
                        "FORBIDDEN"
                    } else if status == StatusCode::UNAUTHORIZED {
                        "UNAUTHORIZED"
                    } else {
                        "INTERNAL_ERROR"
                    });
                let message = payload
                    .pointer("/error/message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Error al comunicarse con la API.");
                return Err(ipc_err(code, message));
            }

            return Ok(payload);
        }

        Err(ipc_err("UNAUTHORIZED", "Sesión expirada."))
    }
}

#[tauri::command]
pub fn get_terminal_config(state: State<'_, AppState>) -> TerminalConfig {
    state.current_config()
}

#[tauri::command]
pub fn save_terminal_config(
    state: State<'_, AppState>,
    config: TerminalConfig,
) -> Result<TerminalConfig, String> {
    save_config(&state.config_path, &config)
        .map_err(|msg| ipc_err("VALIDATION_ERROR", msg))
}

#[tauri::command]
pub async fn restore_session(state: State<'_, AppState>) -> Result<Option<DesktopSessionState>, String> {
    if keychain::load_tokens().is_none() {
        return Ok(None);
    }

    match state.authed_request(Method::GET, "/api/v1/auth/me", None, None).await {
        Ok(payload) => {
            let user = payload.get("user").cloned().unwrap_or(Value::Null);
            if let Some(email) = user.get("email").and_then(|v| v.as_str()) {
                *state.active_email.lock().await = Some(email.to_string());
            }
            Ok(Some(DesktopSessionState {
                user,
                device_name: state.current_config().device_name,
            }))
        }
        Err(err) => {
            if err.contains("\"UNAUTHORIZED\"") {
                keychain::clear_tokens();
                Ok(None)
            } else {
                Err(err)
            }
        }
    }
}

#[tauri::command]
pub async fn login(
    state: State<'_, AppState>,
    email: String,
    password: String,
) -> Result<DesktopSessionState, String> {
    let cfg = state.current_config();
    let url = format!("{}/api/v1/auth/login", cfg.api_base_url);

    let resp = state
        .http
        .post(&url)
        .header("Accept", "application/json")
        .json(&json!({
            "email": email,
            "password": password,
            "clientType": "DESKTOP",
            "deviceName": cfg.device_name,
        }))
        .send()
        .await
        .map_err(|_| ipc_err("OFFLINE", "No se pudo conectar al servidor GHR."))?;

    let status = resp.status();
    let payload: Value = resp.json().await.unwrap_or(Value::Null);

    if !status.is_success() {
        let code = payload
            .pointer("/error/code")
            .and_then(|v| v.as_str())
            .unwrap_or("INVALID_CREDENTIALS");
        let message = payload
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .unwrap_or("Credenciales inválidas.");
        return Err(ipc_err(code, message));
    }

    let access_token = payload
        .get("accessToken")
        .and_then(|v| v.as_str())
        .ok_or_else(|| ipc_err("INTERNAL_ERROR", "Respuesta de login incompleta."))?;
    let refresh_token = payload
        .get("refreshToken")
        .and_then(|v| v.as_str())
        .ok_or_else(|| ipc_err("INTERNAL_ERROR", "Respuesta de login sin refresh token."))?;

    keychain::store_tokens(access_token, refresh_token)?;

    let user = payload.get("user").cloned().unwrap_or(Value::Null);
    if let Some(u_email) = user.get("email").and_then(|v| v.as_str()) {
        *state.active_email.lock().await = Some(u_email.to_string());
    }

    Ok(DesktopSessionState {
        user,
        device_name: cfg.device_name,
    })
}

#[tauri::command]
pub async fn verify_unlock_password(
    state: State<'_, AppState>,
    password: String,
) -> Result<bool, String> {
    match state
        .authed_request(
            Method::POST,
            "/api/v1/auth/elevate",
            Some(json!({ "password": password })),
            None,
        )
        .await
    {
        Ok(_) => Ok(true),
        Err(err) => {
            if err.contains("INVALID_CREDENTIALS") {
                Ok(false)
            } else {
                Err(err)
            }
        }
    }
}

#[tauri::command]
pub async fn logout(state: State<'_, AppState>) -> Result<(), String> {
    let _ = state
        .authed_request(Method::POST, "/api/v1/auth/logout", None, None)
        .await;
    keychain::clear_tokens();
    *state.active_email.lock().await = None;
    Ok(())
}

#[tauri::command]
pub async fn fetch_reception_today(state: State<'_, AppState>) -> Result<Value, String> {
    let payload = state
        .authed_request(Method::GET, "/api/v1/desktop/today", None, None)
        .await?;
    Ok(payload.get("today").cloned().unwrap_or(Value::Null))
}

#[tauri::command]
pub async fn check_in_reservation(
    state: State<'_, AppState>,
    id: String,
    expected_version: u32,
) -> Result<(), String> {
    let path = format!("/api/v1/reservations/{id}/check-in");
    state
        .authed_request(
            Method::POST,
            &path,
            Some(json!({ "expectedVersion": expected_version })),
            Some(Uuid::new_v4().to_string()),
        )
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn check_out_reservation(
    state: State<'_, AppState>,
    id: String,
    expected_version: u32,
) -> Result<(), String> {
    let path = format!("/api/v1/reservations/{id}/check-out");
    state
        .authed_request(
            Method::POST,
            &path,
            Some(json!({ "expectedVersion": expected_version })),
            Some(Uuid::new_v4().to_string()),
        )
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn update_room_status(
    state: State<'_, AppState>,
    id: String,
    status: String,
    expected_version: u32,
) -> Result<(), String> {
    let path = format!("/api/v1/rooms/{id}/status");
    state
        .authed_request(
            Method::PATCH,
            &path,
            Some(json!({ "status": status, "expectedVersion": expected_version })),
            None,
        )
        .await?;
    Ok(())
}
