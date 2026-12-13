use tauri_plugin_fs::FsExt;
use tauri_plugin_prevent_default::Flags;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_prevent_default::Builder::new()
                .with_flags(Flags::all().difference(Flags::DEV_TOOLS))
                .build(),
        )
        .plugin(tauri_plugin_window_state::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![get_cli_arg])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[tauri::command]
fn get_cli_arg(app: tauri::AppHandle) -> tauri::Result<Option<String>> {
    let file = std::env::args().nth(1);
    if let Some(ref file) = file {
        app.fs_scope().allow_file(&file)?;
    }
    Ok(file)
}
