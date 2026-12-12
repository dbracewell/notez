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
            commands::vault::write_note,
            commands::vault::create_note
        ])
        .run(tauri::generate_context!())
        .expect("error while running Notez");
}

#[cfg(test)]
mod tests {
    /// The `generate_handler![...]` list, as written in this file.
    fn handler_list() -> Vec<String> {
        let src = include_str!("lib.rs");
        let start = src.find("generate_handler![").expect("generate_handler! present")
            + "generate_handler![".len();
        let end = start + src[start..].find(']').expect("closing bracket");
        src[start..end]
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect()
    }

    #[test]
    fn create_note_is_registered_after_write_note() {
        let handlers = handler_list();
        let write = handlers
            .iter()
            .position(|h| h == "commands::vault::write_note")
            .expect("write_note registered");
        let create = handlers
            .iter()
            .position(|h| h == "commands::vault::create_note")
            .expect("create_note registered in generate_handler!");
        assert!(create > write, "create_note must be registered after write_note");
    }

    #[test]
    fn existing_commands_stay_registered() {
        let handlers = handler_list();
        for cmd in [
            "commands::app::get_app_info",
            "commands::vault::open_vault",
            "commands::vault::list_tree",
            "commands::vault::read_note",
            "commands::vault::write_note",
        ] {
            assert!(handlers.iter().any(|h| h == cmd), "{cmd} missing from {handlers:?}");
        }
    }
}
