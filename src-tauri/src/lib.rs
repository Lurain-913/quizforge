use tauri::WebviewWindowBuilder;

#[cfg(target_os = "windows")]
fn is_dir_writable(dir: &std::path::Path) -> Result<(), std::io::Error> {
    std::fs::create_dir_all(dir)?;
    let probe = dir.join(".write-probe");
    std::fs::write(&probe, b"ok")?;
    let _ = std::fs::remove_file(&probe);
    Ok(())
}

#[cfg(target_os = "windows")]
fn resolve_writable_webview_dir(app: &tauri::App) -> Option<std::path::PathBuf> {
    use tauri::Manager;

    let mut candidates: Vec<std::path::PathBuf> = Vec::new();
    if let Ok(local_dir) = app.path().app_local_data_dir() {
        candidates.push(local_dir);
    }
    if let Ok(data_dir) = app.path().app_data_dir() {
        candidates.push(data_dir);
    }
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            candidates.push(exe_dir.join("quizforge-data"));
        }
    }
    candidates.push(std::env::temp_dir().join("com.quizforge.study"));

    for dir in candidates {
        match is_dir_writable(&dir) {
            Ok(()) => return Some(dir),
            Err(err) => {
                eprintln!(
                    "QuizForge: skipping WebView2 data dir {} ({})",
                    dir.display(),
                    err
                );
            }
        }
    }
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .setup(|app| {
            if let Some(window_config) = app.config().app.windows.first() {
                let builder = WebviewWindowBuilder::from_config(app.handle(), window_config)?;
                #[cfg(desktop)]
                let builder = builder.disable_drag_drop_handler();
                #[cfg(target_os = "windows")]
                let builder = if let Some(data_dir) = resolve_writable_webview_dir(app) {
                    eprintln!("QuizForge: using WebView2 data dir {}", data_dir.display());
                    builder.data_directory(data_dir)
                } else {
                    builder
                };
                builder.build()?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running QuizForge application");
}
