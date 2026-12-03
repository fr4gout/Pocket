mod db;
mod keys;
mod vault;

use std::sync::Mutex;
use tauri::Manager;

pub use vault::VaultState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(mobile)]
    let builder = builder
        .plugin(tauri_plugin_biometric::init())
        .plugin(tauri_plugin_fs::init());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());

    builder
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(VaultState {
                dir,
                conn: Mutex::new(None),
                key: Mutex::new(None),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            vault::vault_status,
            vault::vault_create,
            vault::vault_unlock,
            vault::vault_unlock_biometric,
            vault::vault_lock,
            vault::vault_load,
            vault::vault_commit,
            vault::vault_save_settings,
            vault::vault_replace_all,
            vault::vault_set_pin,
            vault::vault_set_biometric,
            vault::vault_wipe,
            vault::write_file,
            vault::selftest_enabled,
            vault::selftest_log,
        ])
        .run(tauri::generate_context!())
        .expect("error while running POCKET");
}
