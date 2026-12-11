mod commands;
pub mod vault;

use commands::vault::VaultState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(VaultState::default())
        .invoke_handler(tauri::generate_handler![
            commands::app::get_app_info,
            commands::vault::open_vault,
            commands::vault::list_tree,
            commands::vault::read_note,
            commands::vault::write_note
        ])
        .run(tauri::generate_context!())
        .expect("error while running Notez");
}
