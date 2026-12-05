use crate::db;
use crate::http;
use crate::models::{
    AuthConfig, Collection, Environment, Folder, HistoryEntry, HttpRequestInput, HttpResponse,
    ImportSummary, ParsedCurl, RequestItem, TrashEntry, Variable,
};
use crate::variables::{build_variable_map, resolve_template};
use crate::AppState;
use rusqlite::Connection;
use std::collections::HashMap;
use std::sync::MutexGuard;
use tauri::State;

fn lock<'a>(state: &'a State<'a, AppState>) -> Result<MutexGuard<'a, Connection>, String> {
    state.db.lock().map_err(|e| e.to_string())
}

fn load_variables(json: &str) -> Vec<Variable> {
    serde_json::from_str(json).unwrap_or_default()
}

fn global_vars(conn: &Connection) -> Vec<Variable> {
    db::get_global_environment(conn)
        .ok()
        .flatten()
        .map(|e| load_variables(&e.variables_json))
        .unwrap_or_default()
}

fn env_vars(conn: &Connection, env_id: Option<&str>) -> Vec<Variable> {
    match env_id {
        Some(id) => db::get_environment(conn, id)
            .ok()
            .flatten()
            .map(|e| load_variables(&e.variables_json))
            .unwrap_or_default(),
        None => Vec::new(),
    }
}

#[tauri::command]
pub async fn execute_http_request(
    state: State<'_, AppState>,
    input: HttpRequestInput,
) -> Result<HttpResponse, String> {
    let snapshot = serde_json::to_string(&input).unwrap_or_default();
    let method = input.method.clone();
    let url = input.url.clone();
    let env_id = input.environment_id.clone();

    let (global, environment) = {
        let conn = lock(&state)?;
        (global_vars(&conn), env_vars(&conn, env_id.as_deref()))
    };

    let result = http::execute(input, global, environment, &state.cookie_store).await;

    // Persist cookies to disk.
    if let Ok(store) = state.cookie_store.lock() {
        if let Ok(mut file) = std::fs::File::create(&state.cookie_path) {
            let _ = store.save_json(&mut file);
        }
    }

    // Record history.
    {
        let conn = lock(&state)?;
        let status = result.status_code.map(|s| s as i64);
        let _ = db::add_history(
            &conn,
            &method,
            &url,
            status,
            result.duration_ms as i64,
            &snapshot,
        );
    }

    Ok(result)
}

#[tauri::command]
pub fn parse_curl(command: String) -> ParsedCurl {
    crate::curl::parse_curl(&command)
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn list_collections(state: State<AppState>) -> Result<Vec<Collection>, String> {
    let conn = lock(&state)?;
    db::list_collections(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_collection(
    state: State<AppState>,
    name: String,
    description: Option<String>,
) -> Result<Collection, String> {
    let conn = lock(&state)?;
    db::create_collection(&conn, &name, description.as_deref().unwrap_or(""))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn rename_collection(state: State<AppState>, id: String, name: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::rename_collection(&conn, &id, &name).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_collection(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::delete_collection(&conn, &id).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn list_folders(state: State<AppState>, collection_id: String) -> Result<Vec<Folder>, String> {
    let conn = lock(&state)?;
    db::list_folders(&conn, &collection_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_folder(
    state: State<AppState>,
    collection_id: String,
    parent_folder_id: Option<String>,
    name: String,
) -> Result<Folder, String> {
    let conn = lock(&state)?;
    db::create_folder(&conn, &collection_id, parent_folder_id.as_deref(), &name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn rename_folder(state: State<AppState>, id: String, name: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::rename_folder(&conn, &id, &name).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_folder(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::delete_folder(&conn, &id).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn list_requests(state: State<AppState>, collection_id: String) -> Result<Vec<RequestItem>, String> {
    let conn = lock(&state)?;
    db::list_requests(&conn, &collection_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_request(
    state: State<AppState>,
    collection_id: String,
    folder_id: Option<String>,
    name: String,
    method: String,
    url: String,
) -> Result<RequestItem, String> {
    let conn = lock(&state)?;
    db::create_request(&conn, &collection_id, folder_id.as_deref(), &name, &method, &url)
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn update_request(
    state: State<AppState>,
    id: String,
    name: String,
    method: String,
    url: String,
    query_params_json: String,
    headers_json: String,
    body_type: String,
    body_content: String,
    auth_json: String,
) -> Result<(), String> {
    let conn = lock(&state)?;
    db::update_request(
        &conn,
        &id,
        &name,
        &method,
        &url,
        &query_params_json,
        &headers_json,
        &body_type,
        &body_content,
        &auth_json,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn rename_request(state: State<AppState>, id: String, name: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::rename_request(&conn, &id, &name).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn move_request(
    state: State<AppState>,
    request_id: String,
    target_collection_id: String,
    target_folder_id: Option<String>,
    new_sort_order: i64,
) -> Result<(), String> {
    let conn = lock(&state)?;
    db::move_request(
        &conn,
        &request_id,
        &target_collection_id,
        target_folder_id.as_deref(),
        new_sort_order,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn move_folder(
    state: State<AppState>,
    folder_id: String,
    target_collection_id: String,
    target_parent_folder_id: Option<String>,
    new_sort_order: i64,
) -> Result<(), String> {
    let conn = lock(&state)?;
    db::move_folder(
        &conn,
        &folder_id,
        &target_collection_id,
        target_parent_folder_id.as_deref(),
        new_sort_order,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn duplicate_request(state: State<AppState>, id: String) -> Result<Option<RequestItem>, String> {
    let conn = lock(&state)?;
    db::duplicate_request(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_request(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::delete_request(&conn, &id).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Environments
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn list_environments(state: State<AppState>) -> Result<Vec<Environment>, String> {
    let conn = lock(&state)?;
    db::ensure_global_environment(&conn).map_err(|e| e.to_string())?;
    db::list_environments(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_environment(state: State<AppState>, name: String) -> Result<Environment, String> {
    let conn = lock(&state)?;
    db::create_environment(&conn, &name).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn rename_environment(state: State<AppState>, id: String, name: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::rename_environment(&conn, &id, &name).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_environment(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = lock(&state)?;
    if let Some(env) = db::get_environment(&conn, &id).map_err(|e| e.to_string())? {
        if env.is_global {
            return Err("Cannot delete the global environment".to_string());
        }
    }
    db::delete_environment(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_environment_variables(
    state: State<AppState>,
    id: String,
    variables_json: String,
) -> Result<(), String> {
    let conn = lock(&state)?;
    db::update_environment_variables(&conn, &id, &variables_json).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn list_history(state: State<AppState>) -> Result<Vec<HistoryEntry>, String> {
    let conn = lock(&state)?;
    db::list_history(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_history(state: State<AppState>) -> Result<(), String> {
    let conn = lock(&state)?;
    db::clear_history(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_history(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::delete_history(&conn, &id).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Trash (soft delete)
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn trash_collection(state: State<AppState>, id: String) -> Result<TrashEntry, String> {
    let conn = lock(&state)?;
    db::move_collection_to_trash(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn trash_folder(state: State<AppState>, id: String) -> Result<TrashEntry, String> {
    let conn = lock(&state)?;
    db::move_folder_to_trash(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn trash_request(state: State<AppState>, id: String) -> Result<TrashEntry, String> {
    let conn = lock(&state)?;
    db::move_request_to_trash(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_trash(state: State<AppState>) -> Result<Vec<TrashEntry>, String> {
    let conn = lock(&state)?;
    db::list_trash(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn restore_trash_item(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::restore_trash_item(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_trash_item(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::delete_trash_item(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn empty_trash(state: State<AppState>) -> Result<(), String> {
    let conn = lock(&state)?;
    db::empty_trash(&conn).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Auth (inherit / OAuth2)
// ---------------------------------------------------------------------------

fn resolve_var(input: &str, vars: &HashMap<String, String>, missing: &mut Vec<String>) -> String {
    match resolve_template(input, vars) {
        Ok(v) => v,
        Err(m) => {
            for x in m {
                if !missing.contains(&x) {
                    missing.push(x);
                }
            }
            input.to_string()
        }
    }
}

fn is_concrete_auth(auth: &AuthConfig) -> bool {
    !matches!(auth.auth_type.as_str(), "inherit" | "none" | "")
}

fn resolve_inherited_auth(
    conn: &Connection,
    collection_id: &str,
    mut folder_id: Option<String>,
) -> Result<Option<AuthConfig>, rusqlite::Error> {
    while let Some(fid) = folder_id.as_deref() {
        if let Some(folder) = db::get_folder(conn, fid)? {
            if let Ok(auth) = serde_json::from_str::<AuthConfig>(&folder.auth_json) {
                if is_concrete_auth(&auth) {
                    return Ok(Some(auth));
                }
            }
            folder_id = folder.parent_folder_id.clone();
        } else {
            break;
        }
    }
    if let Some(coll) = db::get_collection(conn, collection_id)? {
        if let Ok(auth) = serde_json::from_str::<AuthConfig>(&coll.auth_json) {
            if is_concrete_auth(&auth) {
                return Ok(Some(auth));
            }
        }
    }
    Ok(None)
}

#[tauri::command]
pub fn get_parent_auth(state: State<AppState>, request_id: String) -> Result<Option<AuthConfig>, String> {
    let conn = lock(&state)?;
    let Some(req) = db::get_request(&conn, &request_id).map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    resolve_inherited_auth(&conn, &req.collection_id, req.folder_id.clone())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_collection_auth(state: State<AppState>, id: String, auth_json: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::set_collection_auth(&conn, &id, &auth_json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_folder_auth(state: State<AppState>, id: String, auth_json: String) -> Result<(), String> {
    let conn = lock(&state)?;
    db::set_folder_auth(&conn, &id, &auth_json).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Postman import / export
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn import_postman_json(state: State<AppState>, file_path: String) -> Result<ImportSummary, String> {
    let conn = lock(&state)?;
    crate::postman_import::import_postman_file(&conn, &file_path)
}

#[tauri::command]
pub fn export_collection_postman(
    state: State<AppState>,
    collection_id: String,
    file_path: String,
) -> Result<(), String> {
    let conn = lock(&state)?;
    crate::postman_import::export_collection(&conn, &collection_id, &file_path)
}

// ---------------------------------------------------------------------------
// CLI companion
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn install_cli_to_path() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe.parent().ok_or("Failed to locate the app bundle directory")?;

    // Look for the cargoman-cli binary: next to the main binary (dev + bundled
    // sidecar) and in the macOS bundle Resources dir.
    let mut candidates = vec![dir.join("cargoman-cli"), dir.join("binaries").join("cargoman-cli")];
    if let Some(resources) = dir.parent().map(|p| p.join("Resources")) {
        candidates.push(resources.join("cargoman-cli"));
        candidates.push(resources.join("binaries").join("cargoman-cli"));
    }

    let src = candidates.iter().find(|p| p.is_file()).ok_or_else(|| {
        "cargoman-cli binary not found. Build it with `cargo build --bin cargoman-cli` first.".to_string()
    })?;

    let dest = std::path::PathBuf::from("/usr/local/bin/cargoman-cli");
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Cannot create {}: {e}", parent.display()))?;
    }
    let _ = std::fs::remove_file(&dest);

    #[cfg(unix)]
    {
        if std::os::unix::fs::symlink(src, &dest).is_ok() {
            return Ok(dest.display().to_string());
        }
    }
    std::fs::copy(src, &dest).map_err(|e| format!("Failed to install CLI: {e}"))?;
    Ok(dest.display().to_string())
}

#[tauri::command]
pub fn uninstall_cli_from_path() -> Result<String, String> {
    let dest = std::path::PathBuf::from("/usr/local/bin/cargoman-cli");
    match std::fs::symlink_metadata(&dest) {
        Ok(_) => {
            std::fs::remove_file(&dest)
                .map_err(|e| format!("Failed to remove {}: {e}", dest.display()))?;
            Ok(format!("Removed {}", dest.display()))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            Err("cargoman-cli is not installed in /usr/local/bin".to_string())
        }
        Err(e) => Err(format!("Failed to inspect {}: {e}", dest.display())),
    }
}

#[tauri::command]
pub async fn fetch_oauth2_token(
    state: State<'_, AppState>,
    auth: AuthConfig,
    environment_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let (global, environment) = {
        let conn = lock(&state)?;
        (global_vars(&conn), env_vars(&conn, environment_id.as_deref()))
    };
    let vars = build_variable_map(&global, &environment);
    let mut missing: Vec<String> = Vec::new();

    let mut a = auth.clone();
    a.oauth2_token_url = resolve_var(&a.oauth2_token_url, &vars, &mut missing);
    a.oauth2_client_id = resolve_var(&a.oauth2_client_id, &vars, &mut missing);
    a.oauth2_client_secret = resolve_var(&a.oauth2_client_secret, &vars, &mut missing);
    a.oauth2_scope = resolve_var(&a.oauth2_scope, &vars, &mut missing);
    a.oauth2_username = resolve_var(&a.oauth2_username, &vars, &mut missing);
    a.oauth2_password = resolve_var(&a.oauth2_password, &vars, &mut missing);
    a.oauth2_code = resolve_var(&a.oauth2_code, &vars, &mut missing);
    a.oauth2_redirect_uri = resolve_var(&a.oauth2_redirect_uri, &vars, &mut missing);

    if !missing.is_empty() {
        return Err(format!("Missing variable(s): {}", missing.join(", ")));
    }
    if a.oauth2_token_url.trim().is_empty() {
        return Err("Access Token URL is required".to_string());
    }

    let mut form: Vec<(&str, &str)> = vec![("grant_type", a.oauth2_grant_type.as_str())];
    match a.oauth2_grant_type.as_str() {
        "client_credentials" => {
            form.push(("client_id", a.oauth2_client_id.as_str()));
            form.push(("client_secret", a.oauth2_client_secret.as_str()));
            if !a.oauth2_scope.is_empty() {
                form.push(("scope", a.oauth2_scope.as_str()));
            }
        }
        "password_credentials" | "password" => {
            form.push(("username", a.oauth2_username.as_str()));
            form.push(("password", a.oauth2_password.as_str()));
            form.push(("client_id", a.oauth2_client_id.as_str()));
            form.push(("client_secret", a.oauth2_client_secret.as_str()));
            if !a.oauth2_scope.is_empty() {
                form.push(("scope", a.oauth2_scope.as_str()));
            }
        }
        "authorization_code" => {
            form.push(("code", a.oauth2_code.as_str()));
            form.push(("redirect_uri", a.oauth2_redirect_uri.as_str()));
            form.push(("client_id", a.oauth2_client_id.as_str()));
            form.push(("client_secret", a.oauth2_client_secret.as_str()));
        }
        other => return Err(format!("Unsupported OAuth2 grant type: {other}")),
    }

    let client = reqwest::Client::new();
    let resp = client
        .post(&a.oauth2_token_url)
        .basic_auth(&a.oauth2_client_id, Some(&a.oauth2_client_secret))
        .form(&form)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let status = resp.status();
    let body_text = resp.text().await.map_err(|e| e.to_string())?;
    let json: serde_json::Value =
        serde_json::from_str(&body_text).map_err(|_| format!("Non-JSON token response: {body_text}"))?;
    if !status.is_success() {
        return Err(format!("Token request failed ({status}): {body_text}"));
    }
    Ok(json)
}
