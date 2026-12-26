mod api_client;
mod config;
mod keychain;
mod sanitizer;

use api_client::AppState;
use sanitizer::redact_sensitive;
use tauri::Manager;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    std::panic::set_hook(Box::new(|info| {
        let safe_msg = redact_sensitive(&info.to_string());
        log::error!("Unhandled desktop panic: {safe_msg}");
    }));

    tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .targets([
                    Target::new(TargetKind::LogDir {
                        file_name: Some("ghr-desktop".to_string()),
                    }),
                    Target::new(TargetKind::Stdout),
                ])
                .max_file_size(2 * 1024 * 1024)
                .rotation_strategy(RotationStrategy::KeepSome(5))
                .timezone_strategy(TimezoneStrategy::UseUtc)
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let config_dir = app
                .path()
                .app_config_dir()
                .expect("Unable to resolve app config directory");
            let config_path = config_dir.join("terminal-config.json");
            app.manage(AppState::new(config_path));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            api_client::get_terminal_config,
            api_client::save_terminal_config,
            api_client::restore_session,
            api_client::login,
            api_client::verify_unlock_password,
            api_client::logout,
            api_client::fetch_reception_today,
            api_client::check_in_reservation,
            api_client::check_out_reservation,
            api_client::update_room_status,
        ])
        .run(tauri::generate_context!())
        .expect("error while running GHR Recepción desktop application");
}
