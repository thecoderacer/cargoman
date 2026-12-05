mod auth;
mod commands;
mod curl;
mod db;
mod http;
mod models;
mod postman_import;
mod variables;

use reqwest_cookie_store::{CookieStore, CookieStoreMutex};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
use tauri::Manager;

pub struct AppState {
    pub db: Mutex<rusqlite::Connection>,
    pub cookie_store: Arc<CookieStoreMutex>,
    pub cookie_path: std::path::PathBuf,
}

fn load_cookie_store(path: &Path) -> Arc<CookieStoreMutex> {
    let store = match std::fs::File::open(path) {
        Ok(file) => CookieStore::load_json(std::io::BufReader::new(file)).unwrap_or_default(),
        Err(_) => CookieStore::default(),
    };
    Arc::new(CookieStoreMutex::new(store))
}

fn build_menu(app: &tauri::App) -> tauri::Result<Menu<tauri::Wry>> {
    let handle = app.handle();

    let app_menu = Submenu::with_items(handle, "Cargoman", true, &[
        &PredefinedMenuItem::about(handle, None, None)?,
        &PredefinedMenuItem::separator(handle)?,
        &PredefinedMenuItem::quit(handle, None)?,
    ])?;

    // The Edit menu keeps native copy/paste/undo working in the webview.
    let edit_menu = Submenu::with_items(handle, "Edit", true, &[
        &PredefinedMenuItem::undo(handle, None)?,
        &PredefinedMenuItem::redo(handle, None)?,
        &PredefinedMenuItem::separator(handle)?,
        &PredefinedMenuItem::cut(handle, None)?,
        &PredefinedMenuItem::copy(handle, None)?,
        &PredefinedMenuItem::paste(handle, None)?,
        &PredefinedMenuItem::select_all(handle, None)?,
    ])?;

    // No "Close Window" (⌘W) item so ⌘W reaches the webview to close tabs.
    let window_menu = Submenu::with_items(handle, "Window", true, &[
        &PredefinedMenuItem::minimize(handle, None)?,
        &PredefinedMenuItem::maximize(handle, None)?,
    ])?;

    Menu::with_items(handle, &[&app_menu, &edit_menu, &window_menu])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            app.set_menu(build_menu(app)?)?;
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            std::fs::create_dir_all(&data_dir).ok();
            let conn = db::open(&data_dir.join("app.db")).expect("failed to open database");
            db::ensure_global_environment(&conn).ok();
            let cookie_path = data_dir.join("cookies.json");
            let cookie_store = load_cookie_store(&cookie_path);
            app.manage(AppState {
                db: Mutex::new(conn),
                cookie_store,
                cookie_path,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::execute_http_request,
            commands::parse_curl,
            commands::list_collections,
            commands::create_collection,
            commands::rename_collection,
            commands::delete_collection,
            commands::list_folders,
            commands::create_folder,
            commands::rename_folder,
            commands::delete_folder,
            commands::list_requests,
            commands::create_request,
            commands::update_request,
            commands::rename_request,
            commands::move_request,
            commands::move_folder,
            commands::duplicate_request,
            commands::delete_request,
            commands::list_environments,
            commands::create_environment,
            commands::rename_environment,
            commands::delete_environment,
            commands::update_environment_variables,
            commands::list_history,
            commands::clear_history,
            commands::delete_history,
            commands::get_parent_auth,
            commands::set_collection_auth,
            commands::set_folder_auth,
            commands::fetch_oauth2_token,
            commands::import_postman_json,
            commands::export_collection_postman,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
