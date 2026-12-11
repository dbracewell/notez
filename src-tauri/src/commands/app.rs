use serde::Serialize;

/// Basic application metadata shown in the status bar.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
}

/// Returns the app name and the crate version.
pub fn app_info() -> AppInfo {
    AppInfo {
        name: "Notez".into(),
        version: env!("CARGO_PKG_VERSION").into(),
    }
}

#[tauri::command]
pub fn get_app_info() -> AppInfo {
    app_info()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_reports_name_and_crate_version() {
        let info = app_info();
        assert_eq!(info.name, "Notez");
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn crate_version_is_0_1_0() {
        assert_eq!(env!("CARGO_PKG_VERSION"), "0.1.0");
    }

    #[test]
    fn app_info_serializes_to_camel_case_json() {
        let value = serde_json::to_value(app_info()).expect("AppInfo serializes");
        assert_eq!(
            value,
            serde_json::json!({ "name": "Notez", "version": "0.1.0" })
        );
    }

    #[test]
    fn get_app_info_command_returns_app_info() {
        let from_command = serde_json::to_value(get_app_info()).unwrap();
        let from_fn = serde_json::to_value(app_info()).unwrap();
        assert_eq!(from_command, from_fn);
    }
}
