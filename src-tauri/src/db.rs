use crate::models::{Collection, Environment, Folder, HistoryEntry, RequestItem, TrashEntry};
use chrono::{Duration, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;
use uuid::Uuid;

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    auth_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    collection_id TEXT NOT NULL,
    parent_folder_id TEXT,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    auth_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS requests (
    id TEXT PRIMARY KEY,
    collection_id TEXT NOT NULL,
    folder_id TEXT,
    name TEXT NOT NULL,
    method TEXT NOT NULL,
    url TEXT NOT NULL,
    query_params_json TEXT NOT NULL DEFAULT '[]',
    headers_json TEXT NOT NULL DEFAULT '[]',
    body_type TEXT NOT NULL DEFAULT 'none',
    body_content TEXT NOT NULL DEFAULT '',
    auth_json TEXT NOT NULL DEFAULT '{}',
    sort_order INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS environments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    is_global INTEGER NOT NULL DEFAULT 0,
    variables_json TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS history (
    id TEXT PRIMARY KEY,
    method TEXT NOT NULL,
    url TEXT NOT NULL,
    status_code INTEGER,
    duration_ms INTEGER NOT NULL,
    request_snapshot_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trash (
    id TEXT PRIMARY KEY,
    item_type TEXT NOT NULL,
    name TEXT NOT NULL,
    parent_path TEXT NOT NULL DEFAULT '',
    deleted_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
);
"#;

fn now() -> String {
    Utc::now().to_rfc3339()
}

fn id() -> String {
    Uuid::new_v4().to_string()
}

pub fn open(path: &Path) -> Result<Connection, rusqlite::Error> {
    let conn = Connection::open(path)?;
    migrate(&conn)?;
    conn.execute_batch("PRAGMA foreign_keys = ON;")?;
    Ok(conn)
}

fn migrate(conn: &Connection) -> Result<(), rusqlite::Error> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version < 1 {
        conn.execute_batch(SCHEMA)?;
        conn.execute_batch("PRAGMA user_version = 3;")?;
    } else {
        if version < 2 {
            conn.execute_batch("ALTER TABLE collections ADD COLUMN auth_json TEXT NOT NULL DEFAULT '{}';")?;
            conn.execute_batch("ALTER TABLE folders ADD COLUMN auth_json TEXT NOT NULL DEFAULT '{}';")?;
        }
        if version < 3 {
            conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS trash (\
                    id TEXT PRIMARY KEY, \
                    item_type TEXT NOT NULL, \
                    name TEXT NOT NULL, \
                    parent_path TEXT NOT NULL DEFAULT '', \
                    deleted_at TEXT NOT NULL, \
                    payload_json TEXT NOT NULL \
                );",
            )?;
        }
        conn.execute_batch("PRAGMA user_version = 3;")?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

pub fn list_collections(conn: &Connection) -> Result<Vec<Collection>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, name, description, auth_json, created_at FROM collections ORDER BY created_at ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(Collection {
            id: r.get(0)?,
            name: r.get(1)?,
            description: r.get(2)?,
            auth_json: r.get(3)?,
            created_at: r.get(4)?,
        })
    })?;
    rows.collect()
}

pub fn create_collection(
    conn: &Connection,
    name: &str,
    description: &str,
) -> Result<Collection, rusqlite::Error> {
    let c = Collection {
        id: id(),
        name: name.to_string(),
        description: description.to_string(),
        auth_json: "{}".to_string(),
        created_at: now(),
    };
    conn.execute(
        "INSERT INTO collections (id, name, description, auth_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![c.id, c.name, c.description, c.auth_json, c.created_at],
    )?;
    Ok(c)
}

pub fn get_collection(
    conn: &Connection,
    id: &str,
) -> Result<Option<Collection>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, name, description, auth_json, created_at FROM collections WHERE id = ?1",
    )?;
    stmt.query_row(params![id], |r| {
        Ok(Collection {
            id: r.get(0)?,
            name: r.get(1)?,
            description: r.get(2)?,
            auth_json: r.get(3)?,
            created_at: r.get(4)?,
        })
    })
    .optional()
}

pub fn set_collection_auth(
    conn: &Connection,
    id: &str,
    auth_json: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE collections SET auth_json = ?1 WHERE id = ?2",
        params![auth_json, id],
    )?;
    Ok(())
}

pub fn rename_collection(conn: &Connection, id: &str, name: &str) -> Result<(), rusqlite::Error> {
    conn.execute("UPDATE collections SET name = ?1 WHERE id = ?2", params![name, id])?;
    Ok(())
}

pub fn delete_collection(conn: &Connection, id: &str) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM requests WHERE collection_id = ?1", params![id])?;
    conn.execute("DELETE FROM folders WHERE collection_id = ?1", params![id])?;
    conn.execute("DELETE FROM collections WHERE id = ?1", params![id])?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

pub fn list_folders(conn: &Connection, collection_id: &str) -> Result<Vec<Folder>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, collection_id, parent_folder_id, name, sort_order, auth_json FROM folders \
         WHERE collection_id = ?1 ORDER BY sort_order ASC",
    )?;
    let rows = stmt.query_map(params![collection_id], |r| {
        Ok(Folder {
            id: r.get(0)?,
            collection_id: r.get(1)?,
            parent_folder_id: r.get(2)?,
            name: r.get(3)?,
            sort_order: r.get(4)?,
            auth_json: r.get(5)?,
        })
    })?;
    rows.collect()
}

pub fn create_folder(
    conn: &Connection,
    collection_id: &str,
    parent_folder_id: Option<&str>,
    name: &str,
) -> Result<Folder, rusqlite::Error> {
    let sort: i64 = conn.query_row(
        "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM folders \
         WHERE collection_id = ?1 AND parent_folder_id IS ?2",
        params![collection_id, parent_folder_id],
        |r| r.get(0),
    )?;
    let f = Folder {
        id: id(),
        collection_id: collection_id.to_string(),
        parent_folder_id: parent_folder_id.map(|s| s.to_string()),
        name: name.to_string(),
        sort_order: sort,
        auth_json: "{}".to_string(),
    };
    conn.execute(
        "INSERT INTO folders (id, collection_id, parent_folder_id, name, sort_order, auth_json) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![f.id, f.collection_id, f.parent_folder_id, f.name, f.sort_order, f.auth_json],
    )?;
    Ok(f)
}

pub fn get_folder(conn: &Connection, id: &str) -> Result<Option<Folder>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, collection_id, parent_folder_id, name, sort_order, auth_json \
         FROM folders WHERE id = ?1",
    )?;
    stmt.query_row(params![id], |r| {
        Ok(Folder {
            id: r.get(0)?,
            collection_id: r.get(1)?,
            parent_folder_id: r.get(2)?,
            name: r.get(3)?,
            sort_order: r.get(4)?,
            auth_json: r.get(5)?,
        })
    })
    .optional()
}

pub fn set_folder_auth(
    conn: &Connection,
    id: &str,
    auth_json: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE folders SET auth_json = ?1 WHERE id = ?2",
        params![auth_json, id],
    )?;
    Ok(())
}

pub fn rename_folder(conn: &Connection, id: &str, name: &str) -> Result<(), rusqlite::Error> {
    conn.execute("UPDATE folders SET name = ?1 WHERE id = ?2", params![name, id])?;
    Ok(())
}

pub fn delete_folder(conn: &Connection, id: &str) -> Result<(), rusqlite::Error> {
    // Delete nested subfolders (recursive via iterative walk).
    delete_folder_recursive(conn, id)?;
    // Delete requests in this folder.
    conn.execute("DELETE FROM requests WHERE folder_id = ?1", params![id])?;
    Ok(())
}

fn delete_folder_recursive(conn: &Connection, id: &str) -> Result<(), rusqlite::Error> {
    let children: Vec<String> = {
        let mut stmt = conn.prepare("SELECT id FROM folders WHERE parent_folder_id = ?1")?;
        let rows = stmt.query_map(params![id], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    for child in children {
        delete_folder_recursive(conn, &child)?;
        conn.execute("DELETE FROM requests WHERE folder_id = ?1", params![child])?;
    }
    conn.execute("DELETE FROM folders WHERE id = ?1", params![id])?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

pub fn list_requests(
    conn: &Connection,
    collection_id: &str,
) -> Result<Vec<RequestItem>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, collection_id, folder_id, name, method, url, query_params_json, \
                headers_json, body_type, body_content, auth_json, sort_order, updated_at \
         FROM requests WHERE collection_id = ?1 ORDER BY sort_order ASC",
    )?;
    let rows = stmt.query_map(params![collection_id], |r| {
        Ok(RequestItem {
            id: r.get(0)?,
            collection_id: r.get(1)?,
            folder_id: r.get(2)?,
            name: r.get(3)?,
            method: r.get(4)?,
            url: r.get(5)?,
            query_params_json: r.get(6)?,
            headers_json: r.get(7)?,
            body_type: r.get(8)?,
            body_content: r.get(9)?,
            auth_json: r.get(10)?,
            sort_order: r.get(11)?,
            updated_at: r.get(12)?,
        })
    })?;
    rows.collect()
}

pub fn get_request(conn: &Connection, id: &str) -> Result<Option<RequestItem>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, collection_id, folder_id, name, method, url, query_params_json, \
                headers_json, body_type, body_content, auth_json, sort_order, updated_at \
         FROM requests WHERE id = ?1",
    )?;
    stmt.query_row(params![id], |r| {
        Ok(RequestItem {
            id: r.get(0)?,
            collection_id: r.get(1)?,
            folder_id: r.get(2)?,
            name: r.get(3)?,
            method: r.get(4)?,
            url: r.get(5)?,
            query_params_json: r.get(6)?,
            headers_json: r.get(7)?,
            body_type: r.get(8)?,
            body_content: r.get(9)?,
            auth_json: r.get(10)?,
            sort_order: r.get(11)?,
            updated_at: r.get(12)?,
        })
    })
    .optional()
}

pub fn create_request(
    conn: &Connection,
    collection_id: &str,
    folder_id: Option<&str>,
    name: &str,
    method: &str,
    url: &str,
) -> Result<RequestItem, rusqlite::Error> {
    let sort: i64 = conn.query_row(
        "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM requests \
         WHERE collection_id = ?1 AND folder_id IS ?2",
        params![collection_id, folder_id],
        |r| r.get(0),
    )?;
    let req = RequestItem {
        id: id(),
        collection_id: collection_id.to_string(),
        folder_id: folder_id.map(|s| s.to_string()),
        name: name.to_string(),
        method: method.to_string(),
        url: url.to_string(),
        query_params_json: "[]".to_string(),
        headers_json: "[]".to_string(),
        body_type: "none".to_string(),
        body_content: String::new(),
        auth_json: "{}".to_string(),
        sort_order: sort,
        updated_at: now(),
    };
    conn.execute(
        "INSERT INTO requests (id, collection_id, folder_id, name, method, url, query_params_json, \
         headers_json, body_type, body_content, auth_json, sort_order, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            req.id,
            req.collection_id,
            req.folder_id,
            req.name,
            req.method,
            req.url,
            req.query_params_json,
            req.headers_json,
            req.body_type,
            req.body_content,
            req.auth_json,
            req.sort_order,
            req.updated_at
        ],
    )?;
    Ok(req)
}

#[allow(clippy::too_many_arguments)]
pub fn update_request(
    conn: &Connection,
    id: &str,
    name: &str,
    method: &str,
    url: &str,
    query_params_json: &str,
    headers_json: &str,
    body_type: &str,
    body_content: &str,
    auth_json: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE requests SET name = ?1, method = ?2, url = ?3, query_params_json = ?4, \
         headers_json = ?5, body_type = ?6, body_content = ?7, auth_json = ?8, updated_at = ?9 \
         WHERE id = ?10",
        params![
            name,
            method,
            url,
            query_params_json,
            headers_json,
            body_type,
            body_content,
            auth_json,
            now(),
            id
        ],
    )?;
    Ok(())
}

pub fn rename_request(conn: &Connection, id: &str, name: &str) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE requests SET name = ?1, updated_at = ?2 WHERE id = ?3",
        params![name, now(), id],
    )?;
    Ok(())
}

pub fn move_request(
    conn: &Connection,
    request_id: &str,
    target_collection_id: &str,
    target_folder_id: Option<&str>,
    new_sort_order: i64,
) -> Result<(), rusqlite::Error> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE requests SET sort_order = sort_order + 1 \
         WHERE collection_id = ?1 AND folder_id IS ?2 AND id != ?3 AND sort_order >= ?4",
        params![target_collection_id, target_folder_id, request_id, new_sort_order],
    )?;
    tx.execute(
        "UPDATE requests SET collection_id = ?1, folder_id = ?2, sort_order = ?3, updated_at = ?4 WHERE id = ?5",
        params![target_collection_id, target_folder_id, new_sort_order, now(), request_id],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn move_folder(
    conn: &Connection,
    folder_id: &str,
    target_collection_id: &str,
    target_parent_folder_id: Option<&str>,
    new_sort_order: i64,
) -> Result<(), rusqlite::Error> {
    let tx = conn.unchecked_transaction()?;
    let old_collection: String = tx.query_row(
        "SELECT collection_id FROM folders WHERE id = ?1",
        params![folder_id],
        |r| r.get(0),
    )?;
    tx.execute(
        "UPDATE folders SET sort_order = sort_order + 1 \
         WHERE collection_id = ?1 AND parent_folder_id IS ?2 AND id != ?3 AND sort_order >= ?4",
        params![target_collection_id, target_parent_folder_id, folder_id, new_sort_order],
    )?;
    tx.execute(
        "UPDATE folders SET collection_id = ?1, parent_folder_id = ?2, sort_order = ?3 WHERE id = ?4",
        params![target_collection_id, target_parent_folder_id, new_sort_order, folder_id],
    )?;
    if old_collection != target_collection_id {
        update_folder_descendants_collection(&tx, folder_id, target_collection_id)?;
    }
    tx.commit()?;
    Ok(())
}

fn update_folder_descendants_collection(
    conn: &Connection,
    folder_id: &str,
    collection_id: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE requests SET collection_id = ?1 WHERE folder_id = ?2",
        params![collection_id, folder_id],
    )?;
    let children: Vec<String> = {
        let mut stmt = conn.prepare("SELECT id FROM folders WHERE parent_folder_id = ?1")?;
        let rows = stmt.query_map(params![folder_id], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    for child in children {
        conn.execute(
            "UPDATE folders SET collection_id = ?1 WHERE id = ?2",
            params![collection_id, child],
        )?;
        update_folder_descendants_collection(conn, &child, collection_id)?;
    }
    Ok(())
}

pub fn duplicate_request(conn: &Connection, id: &str) -> Result<Option<RequestItem>, rusqlite::Error> {
    let Some(orig) = get_request(conn, id)? else {
        return Ok(None);
    };
    let name = format!("{} (copy)", orig.name);
    let req = create_request(
        conn,
        &orig.collection_id,
        orig.folder_id.as_deref(),
        &name,
        &orig.method,
        &orig.url,
    )?;
    // Copy the editable fields onto the new request.
    update_request(
        conn,
        &req.id,
        &name,
        &orig.method,
        &orig.url,
        &orig.query_params_json,
        &orig.headers_json,
        &orig.body_type,
        &orig.body_content,
        &orig.auth_json,
    )?;
    get_request(conn, &req.id)
}

pub fn delete_request(conn: &Connection, id: &str) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM requests WHERE id = ?1", params![id])?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Environments
// ---------------------------------------------------------------------------

pub fn list_environments(conn: &Connection) -> Result<Vec<Environment>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, name, is_global, variables_json FROM environments ORDER BY is_global DESC, name ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(Environment {
            id: r.get(0)?,
            name: r.get(1)?,
            is_global: r.get::<_, i64>(2)? != 0,
            variables_json: r.get(3)?,
        })
    })?;
    rows.collect()
}

pub fn get_environment(
    conn: &Connection,
    id: &str,
) -> Result<Option<Environment>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, name, is_global, variables_json FROM environments WHERE id = ?1",
    )?;
    stmt.query_row(params![id], |r| {
        Ok(Environment {
            id: r.get(0)?,
            name: r.get(1)?,
            is_global: r.get::<_, i64>(2)? != 0,
            variables_json: r.get(3)?,
        })
    })
    .optional()
}

pub fn get_global_environment(conn: &Connection) -> Result<Option<Environment>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, name, is_global, variables_json FROM environments WHERE is_global = 1 LIMIT 1",
    )?;
    stmt.query_row([], |r| {
        Ok(Environment {
            id: r.get(0)?,
            name: r.get(1)?,
            is_global: r.get::<_, i64>(2)? != 0,
            variables_json: r.get(3)?,
        })
    })
    .optional()
}

pub fn ensure_global_environment(conn: &Connection) -> Result<Environment, rusqlite::Error> {
    if let Some(env) = get_global_environment(conn)? {
        return Ok(env);
    }
    let env = Environment {
        id: id(),
        name: "Globals".to_string(),
        is_global: true,
        variables_json: "[]".to_string(),
    };
    conn.execute(
        "INSERT INTO environments (id, name, is_global, variables_json) VALUES (?1, ?2, ?3, ?4)",
        params![env.id, env.name, 1i64, env.variables_json],
    )?;
    Ok(env)
}

pub fn create_environment(conn: &Connection, name: &str) -> Result<Environment, rusqlite::Error> {
    let env = Environment {
        id: id(),
        name: name.to_string(),
        is_global: false,
        variables_json: "[]".to_string(),
    };
    conn.execute(
        "INSERT INTO environments (id, name, is_global, variables_json) VALUES (?1, ?2, ?3, ?4)",
        params![env.id, env.name, 0i64, env.variables_json],
    )?;
    Ok(env)
}

pub fn rename_environment(conn: &Connection, id: &str, name: &str) -> Result<(), rusqlite::Error> {
    conn.execute("UPDATE environments SET name = ?1 WHERE id = ?2", params![name, id])?;
    Ok(())
}

pub fn delete_environment(conn: &Connection, id: &str) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM environments WHERE id = ?1 AND is_global = 0", params![id])?;
    Ok(())
}

pub fn update_environment_variables(
    conn: &Connection,
    id: &str,
    variables_json: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE environments SET variables_json = ?1 WHERE id = ?2",
        params![variables_json, id],
    )?;
    Ok(())
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

pub fn list_history(conn: &Connection) -> Result<Vec<HistoryEntry>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, method, url, status_code, duration_ms, request_snapshot_json, created_at \
         FROM history ORDER BY created_at DESC LIMIT 500",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(HistoryEntry {
            id: r.get(0)?,
            method: r.get(1)?,
            url: r.get(2)?,
            status_code: r.get(3)?,
            duration_ms: r.get(4)?,
            request_snapshot_json: r.get(5)?,
            created_at: r.get(6)?,
        })
    })?;
    rows.collect()
}

pub fn add_history(
    conn: &Connection,
    method: &str,
    url: &str,
    status_code: Option<i64>,
    duration_ms: i64,
    request_snapshot_json: &str,
) -> Result<HistoryEntry, rusqlite::Error> {
    let h = HistoryEntry {
        id: id(),
        method: method.to_string(),
        url: url.to_string(),
        status_code,
        duration_ms,
        request_snapshot_json: request_snapshot_json.to_string(),
        created_at: now(),
    };
    conn.execute(
        "INSERT INTO history (id, method, url, status_code, duration_ms, request_snapshot_json, created_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            h.id,
            h.method,
            h.url,
            h.status_code,
            h.duration_ms,
            h.request_snapshot_json,
            h.created_at
        ],
    )?;
    Ok(h)
}

pub fn clear_history(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM history", [])?;
    Ok(())
}

pub fn delete_history(conn: &Connection, id: &str) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM history WHERE id = ?1", params![id])?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Trash (soft delete)
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize)]
struct TrashPayload {
    #[serde(default)]
    collection: Option<Collection>,
    #[serde(default)]
    folders: Vec<Folder>,
    #[serde(default)]
    requests: Vec<RequestItem>,
}

fn require<T>(opt: Option<T>) -> Result<T, rusqlite::Error> {
    opt.ok_or(rusqlite::Error::QueryReturnedNoRows)
}

fn collection_name(conn: &Connection, id: &str) -> String {
    get_collection(conn, id)
        .ok()
        .flatten()
        .map(|c| c.name)
        .unwrap_or_else(|| "Deleted collection".to_string())
}

fn folder_ancestor_names(conn: &Connection, start: Option<&str>) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    let mut cur = start.map(|s| s.to_string());
    let mut seen = HashSet::new();
    while let Some(fid) = cur {
        if !seen.insert(fid.clone()) {
            break;
        }
        match get_folder(conn, &fid) {
            Ok(Some(f)) => {
                names.push(f.name);
                cur = f.parent_folder_id.clone();
            }
            _ => break,
        }
    }
    names.reverse();
    names
}

fn build_parent_path(conn: &Connection, collection_id: &str, start_folder: Option<&str>) -> String {
    let mut parts = vec![collection_name(conn, collection_id)];
    parts.extend(folder_ancestor_names(conn, start_folder));
    parts
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" / ")
}

fn insert_trash(
    conn: &Connection,
    item_type: &str,
    name: &str,
    parent_path: &str,
    payload: &TrashPayload,
) -> Result<TrashEntry, rusqlite::Error> {
    let entry = TrashEntry {
        id: id(),
        item_type: item_type.to_string(),
        name: name.to_string(),
        parent_path: parent_path.to_string(),
        deleted_at: now(),
    };
    let payload_json = serde_json::to_string(payload).unwrap_or_else(|_| "{}".to_string());
    conn.execute(
        "INSERT INTO trash (id, item_type, name, parent_path, deleted_at, payload_json) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            entry.id,
            entry.item_type,
            entry.name,
            entry.parent_path,
            entry.deleted_at,
            payload_json
        ],
    )?;
    Ok(entry)
}

pub fn move_collection_to_trash(
    conn: &Connection,
    id: &str,
) -> Result<TrashEntry, rusqlite::Error> {
    let tx = conn.unchecked_transaction()?;
    let coll = require(get_collection(&tx, id)?)?;
    let folders = list_folders(&tx, id)?;
    let requests = list_requests(&tx, id)?;
    let payload = TrashPayload {
        collection: Some(coll.clone()),
        folders,
        requests,
    };
    let entry = insert_trash(&tx, "collection", &coll.name, "", &payload)?;
    delete_collection(&tx, id)?;
    tx.commit()?;
    Ok(entry)
}

fn collect_folder_subtree(
    conn: &Connection,
    root_id: &str,
) -> Result<(Vec<Folder>, Vec<RequestItem>), rusqlite::Error> {
    let root = require(get_folder(conn, root_id)?)?;
    let collection_id = root.collection_id.clone();
    let all_folders = list_folders(conn, &collection_id)?;
    let all_requests = list_requests(conn, &collection_id)?;

    let mut subtree: HashSet<String> = HashSet::new();
    subtree.insert(root_id.to_string());
    loop {
        let mut changed = false;
        for f in &all_folders {
            if !subtree.contains(&f.id) {
                if let Some(p) = &f.parent_folder_id {
                    if subtree.contains(p) {
                        subtree.insert(f.id.clone());
                        changed = true;
                    }
                }
            }
        }
        if !changed {
            break;
        }
    }

    let folders = all_folders
        .into_iter()
        .filter(|f| subtree.contains(&f.id))
        .collect();
    let requests = all_requests
        .into_iter()
        .filter(|r| r.folder_id.as_ref().map_or(false, |fid| subtree.contains(fid)))
        .collect();
    Ok((folders, requests))
}

pub fn move_folder_to_trash(
    conn: &Connection,
    id: &str,
) -> Result<TrashEntry, rusqlite::Error> {
    let tx = conn.unchecked_transaction()?;
    let folder = require(get_folder(&tx, id)?)?;
    let parent_path =
        build_parent_path(&tx, &folder.collection_id, folder.parent_folder_id.as_deref());
    let (folders, requests) = collect_folder_subtree(&tx, id)?;
    let payload = TrashPayload {
        collection: None,
        folders,
        requests,
    };
    let entry = insert_trash(&tx, "folder", &folder.name, &parent_path, &payload)?;
    delete_folder(&tx, id)?;
    tx.commit()?;
    Ok(entry)
}

pub fn move_request_to_trash(
    conn: &Connection,
    id: &str,
) -> Result<TrashEntry, rusqlite::Error> {
    let tx = conn.unchecked_transaction()?;
    let req = require(get_request(&tx, id)?)?;
    let parent_path = build_parent_path(&tx, &req.collection_id, req.folder_id.as_deref());
    let payload = TrashPayload {
        collection: None,
        folders: Vec::new(),
        requests: vec![req.clone()],
    };
    let entry = insert_trash(&tx, "request", &req.name, &parent_path, &payload)?;
    delete_request(&tx, id)?;
    tx.commit()?;
    Ok(entry)
}

pub fn purge_expired_trash(conn: &Connection) -> Result<(), rusqlite::Error> {
    let cutoff = (Utc::now() - Duration::days(30)).to_rfc3339();
    conn.execute("DELETE FROM trash WHERE deleted_at < ?1", params![cutoff])?;
    Ok(())
}

pub fn list_trash(conn: &Connection) -> Result<Vec<TrashEntry>, rusqlite::Error> {
    purge_expired_trash(conn)?;
    let mut stmt = conn.prepare(
        "SELECT id, item_type, name, parent_path, deleted_at FROM trash ORDER BY deleted_at DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(TrashEntry {
            id: r.get(0)?,
            item_type: r.get(1)?,
            name: r.get(2)?,
            parent_path: r.get(3)?,
            deleted_at: r.get(4)?,
        })
    })?;
    rows.collect()
}

fn get_trash_row(conn: &Connection, id: &str) -> Result<Option<(String, String)>, rusqlite::Error> {
    let mut stmt = conn.prepare("SELECT name, payload_json FROM trash WHERE id = ?1")?;
    stmt.query_row(params![id], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
}

pub fn restore_trash_item(conn: &Connection, id: &str) -> Result<(), rusqlite::Error> {
    let (name, payload_json) = match get_trash_row(conn, id)? {
        Some(row) => row,
        None => return Ok(()),
    };
    let payload: TrashPayload = serde_json::from_str(&payload_json).unwrap_or(TrashPayload {
        collection: None,
        folders: Vec::new(),
        requests: Vec::new(),
    });

    let target_collection_id = match &payload.collection {
        Some(coll) => {
            conn.execute(
                "INSERT OR IGNORE INTO collections (id, name, description, auth_json, created_at) \
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![coll.id, coll.name, coll.description, coll.auth_json, coll.created_at],
            )?;
            coll.id.clone()
        }
        None => {
            let original_cid = payload
                .folders
                .first()
                .map(|f| f.collection_id.clone())
                .or_else(|| payload.requests.first().map(|r| r.collection_id.clone()))
                .unwrap_or_default();
            if get_collection(conn, &original_cid)?.is_some() {
                original_cid
            } else {
                let fallback = if name.is_empty() {
                    "Restored".to_string()
                } else {
                    name
                };
                create_collection(conn, &fallback, "")?.id
            }
        }
    };

    let restored_folder_ids: HashSet<String> =
        payload.folders.iter().map(|f| f.id.clone()).collect();
    for folder in &payload.folders {
        let parent = match &folder.parent_folder_id {
            None => None,
            Some(p) => {
                if restored_folder_ids.contains(p) || get_folder(conn, p)?.is_some() {
                    Some(p.clone())
                } else {
                    None
                }
            }
        };
        conn.execute(
            "INSERT OR IGNORE INTO folders (id, collection_id, parent_folder_id, name, sort_order, auth_json) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                folder.id,
                target_collection_id,
                parent,
                folder.name,
                folder.sort_order,
                folder.auth_json
            ],
        )?;
    }

    for req in &payload.requests {
        let folder = match &req.folder_id {
            None => None,
            Some(f) => {
                if restored_folder_ids.contains(f) || get_folder(conn, f)?.is_some() {
                    Some(f.clone())
                } else {
                    None
                }
            }
        };
        conn.execute(
            "INSERT OR IGNORE INTO requests (id, collection_id, folder_id, name, method, url, \
             query_params_json, headers_json, body_type, body_content, auth_json, sort_order, updated_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![
                req.id,
                target_collection_id,
                folder,
                req.name,
                req.method,
                req.url,
                req.query_params_json,
                req.headers_json,
                req.body_type,
                req.body_content,
                req.auth_json,
                req.sort_order,
                req.updated_at
            ],
        )?;
    }

    conn.execute("DELETE FROM trash WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn delete_trash_item(conn: &Connection, id: &str) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM trash WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn empty_trash(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM trash", [])?;
    Ok(())
}
