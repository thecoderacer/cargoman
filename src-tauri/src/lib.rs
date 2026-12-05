pub mod auth;
mod commands;
pub mod curl;
pub mod db;
pub mod http;
pub mod models;
pub mod postman_import;
pub mod variables;

use reqwest_cookie_store::{CookieStore, CookieStoreMutex};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{Emitter, Manager};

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

    // --- Cargoman (App) menu ---
    let about = MenuItem::with_id(handle, "open-about", "About Cargoman", true, None::<&str>)?;
    let app_check_updates =
        MenuItem::with_id(handle, "check-updates", "Check for Updates...", true, None::<&str>)?;
    let app_install_cli = MenuItem::with_id(
        handle,
        "install-cli",
        "Install 'cargoman-cli' Command in PATH...",
        true,
        None::<&str>,
    )?;
    let app_uninstall_cli = MenuItem::with_id(
        handle,
        "uninstall-cli",
        "Uninstall 'cargoman-cli' Command from PATH...",
        true,
        None::<&str>,
    )?;
    let app_cli_submenu =
        Submenu::with_items(handle, "Cargoman CLI", true, &[&app_install_cli, &app_uninstall_cli])?;

    let app_menu = Submenu::with_items(handle, "Cargoman", true, &[
        &about,
        &PredefinedMenuItem::separator(handle)?,
        &app_check_updates,
        &app_cli_submenu,
        &PredefinedMenuItem::separator(handle)?,
        &PredefinedMenuItem::services(handle, None)?,
        &PredefinedMenuItem::separator(handle)?,
        &PredefinedMenuItem::hide(handle, None)?,
        &PredefinedMenuItem::hide_others(handle, None)?,
        &PredefinedMenuItem::show_all(handle, None)?,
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

    // --- View menu (window zoom) ---
    let zoom_in = MenuItem::with_id(handle, "zoom-in", "Zoom In", true, Some("CmdOrCtrl+Equal"))?;
    let zoom_out = MenuItem::with_id(handle, "zoom-out", "Zoom Out", true, Some("CmdOrCtrl+Minus"))?;
    let zoom_reset =
        MenuItem::with_id(handle, "zoom-reset", "Actual Size", true, Some("CmdOrCtrl+Digit0"))?;
    let view_menu = Submenu::with_items(handle, "View", true, &[
        &zoom_in,
        &zoom_out,
        &zoom_reset,
    ])?;

    let window_menu = Submenu::with_items(handle, "Window", true, &[
        &PredefinedMenuItem::minimize(handle, None)?,
        &PredefinedMenuItem::zoom(handle, None)?,
        &PredefinedMenuItem::close_window(handle, None)?,
    ])?;

    // --- Help menu ---
    let docs = MenuItem::with_id(handle, "open-docs", "Documentation", true, None::<&str>)?;
    let shortcuts =
        MenuItem::with_id(handle, "open-shortcuts", "Keyboard Shortcuts", true, Some("CmdOrCtrl+/"))?;
    let help_check_updates =
        MenuItem::with_id(handle, "check-updates", "Check for Updates...", true, None::<&str>)?;
    let help_install_cli = MenuItem::with_id(
        handle,
        "install-cli",
        "Install 'cargoman-cli' Command in PATH...",
        true,
        None::<&str>,
    )?;
    let help_uninstall_cli = MenuItem::with_id(
        handle,
        "uninstall-cli",
        "Uninstall 'cargoman-cli' Command from PATH...",
        true,
        None::<&str>,
    )?;
    let help_cli_submenu =
        Submenu::with_items(handle, "Cargoman CLI", true, &[&help_install_cli, &help_uninstall_cli])?;
    let help_about = MenuItem::with_id(handle, "open-about", "About Cargoman", true, None::<&str>)?;

    let help_menu = Submenu::with_items(handle, "Help", true, &[
        &docs,
        &shortcuts,
        &PredefinedMenuItem::separator(handle)?,
        &help_check_updates,
        &help_cli_submenu,
        &PredefinedMenuItem::separator(handle)?,
        &help_about,
    ])?;

    Menu::with_items(handle, &[&app_menu, &edit_menu, &view_menu, &window_menu, &help_menu])
}

/// Emit a frontend event, targeting the main window's webview explicitly so menu
/// actions reliably reach the React listeners (broadcast `app.emit` as fallback).
fn emit_to_main(app: &tauri::AppHandle, event: &str, payload: impl serde::Serialize + Clone) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.emit(event, payload);
    } else {
        let _ = app.emit(event, payload);
    }
}

fn emit_cli_result(app: &tauri::AppHandle, event: &str, result: Result<String, String>) {
    let payload = match result {
        Ok(path) => serde_json::json!({ "ok": true, "path": path }),
        Err(e) => serde_json::json!({ "ok": false, "error": e }),
    };
    emit_to_main(app, event, payload);
}

fn handle_menu_event(app: &tauri::AppHandle, event: tauri::menu::MenuEvent) {
    // `event.id()` is the string set in `build_menu` via `MenuItem::with_id`.
    match event.id().as_ref() {
        "open-about" => emit_to_main(app, "menu:open-about", ()),
        "open-shortcuts" => emit_to_main(app, "menu:open-shortcuts", ()),
        "check-updates" => emit_to_main(app, "menu:check-updates", ()),
        "open-docs" => {
            use tauri_plugin_opener::OpenerExt;
            let _ = app.opener().open_url("https://github.com/thecoderacer/cargoman#readme", None::<&str>);
        }
        "install-cli" => emit_cli_result(app, "menu:cli-install-result", commands::install_cli_to_path()),
        "uninstall-cli" => emit_cli_result(app, "menu:cli-uninstall-result", commands::uninstall_cli_from_path()),
        "zoom-in" => emit_to_main(app, "menu:zoom-in", ()),
        "zoom-out" => emit_to_main(app, "menu:zoom-out", ()),
        "zoom-reset" => emit_to_main(app, "menu:zoom-reset", ()),
        _ => {}
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .on_menu_event(handle_menu_event)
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
            commands::trash_collection,
            commands::trash_folder,
            commands::trash_request,
            commands::list_trash,
            commands::restore_trash_item,
            commands::delete_trash_item,
            commands::empty_trash,
            commands::get_parent_auth,
            commands::set_collection_auth,
            commands::set_folder_auth,
            commands::fetch_oauth2_token,
            commands::import_postman_json,
            commands::export_collection_postman,
            commands::install_cli_to_path,
            commands::uninstall_cli_from_path,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
