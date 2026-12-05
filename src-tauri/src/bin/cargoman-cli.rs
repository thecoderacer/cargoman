//! `cargoman-cli` — the terminal companion to Cargoman.
//!
//! Reuses the exact same HTTP engine, variable resolver, auth handler, SQLite
//! reader, and Postman parser as the GUI via `cargorust_lib`, so a request run
//! here behaves identically to one run in the app.

use cargorust_lib::db;
use cargorust_lib::http;
use cargorust_lib::models::{AuthConfig, Folder, HttpRequestInput, HttpResponse, RequestBody, Variable};
use cargorust_lib::postman_import::{parse_collection, parse_environment, ParsedCollection, ParsedRequest};
use clap::{Parser, Subcommand};
use reqwest_cookie_store::{CookieStore, CookieStoreMutex};
use rusqlite::Connection;
use std::collections::HashMap;
use std::io::IsTerminal;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

const APP_ID: &str = "com.thecoderacer.cargoman";

fn data_dir() -> PathBuf {
    if let Ok(home) = std::env::var("HOME") {
        PathBuf::from(home).join("Library/Application Support").join(APP_ID)
    } else {
        PathBuf::from(".")
    }
}

fn open_db() -> Result<Connection, String> {
    let path = data_dir().join("app.db");
    if !path.exists() {
        return Err(format!(
            "No Cargoman database found at {}. Create a collection in the app first, or pass a `.json` file path.",
            path.display()
        ));
    }
    db::open(&path).map_err(|e| format!("Failed to open database: {e}"))
}

fn is_concrete(a: &AuthConfig) -> bool {
    !matches!(a.auth_type.as_str(), "inherit" | "none" | "")
}

// --- terminal styling -------------------------------------------------------

fn paint(s: &str, code: &str, enabled: bool) -> String {
    if enabled {
        format!("\x1b[{code}m{s}\x1b[0m")
    } else {
        s.to_string()
    }
}

fn human_size(bytes: usize) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    }
}

fn method_badge(method: &str, color: bool) -> String {
    let code = match method {
        "GET" => "1;32",
        "POST" => "1;34",
        "PUT" | "PATCH" => "1;33",
        "DELETE" => "1;31",
        _ => "1;37",
    };
    paint(&format!("{method:<6}"), code, color)
}

// --- CLI definition ---------------------------------------------------------

#[derive(Parser)]
#[command(
    name = "cargoman-cli",
    // Keep the version string in sync with Cargo.toml / tauri.conf.json / package.json.
    version = "0.1.1-alpha — In Rust We Trust.",
    about = "Cargoman CLI — run and inspect API collections from the terminal",
    long_about = "Cargoman CLI — run and inspect API collections from the terminal.\n\n\
        Collections can be referenced by name or ID from Cargoman's local SQLite database,\n\
        or passed as a Postman Collection v2.1 `.json` file path. In Rust We Trust."
)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Run every request in a collection.
    Run {
        /// Collection name / ID (from the local DB), or a Postman `.json` file path.
        target: String,
        /// Environment name (from the local DB) or a Postman Environment `.json` file.
        #[arg(short, long)]
        env: Option<String>,
        /// Only run requests inside this folder.
        #[arg(long)]
        folder: Option<String>,
        /// Stop immediately on the first HTTP error (>= 400) or network failure.
        #[arg(long)]
        bail: bool,
        /// Disable SSL certificate verification.
        #[arg(short, long)]
        insecure: bool,
        /// Delay in milliseconds between requests.
        #[arg(long, default_value_t = 0)]
        delay: u64,
        /// Emit a machine-readable JSON report instead of human output.
        #[arg(long)]
        json: bool,
    },
    /// List collections and environments in the local Cargoman database.
    List,
}

// --- shared loading ---------------------------------------------------------

fn load_db_collection(conn: &Connection, target: &str) -> Result<ParsedCollection, String> {
    let collections = db::list_collections(conn).map_err(|e| e.to_string())?;
    let coll = collections
        .iter()
        .find(|c| c.name == target || c.id == target)
        .ok_or_else(|| {
            format!("Collection '{target}' not found. Run `cargoman-cli list` to see available collections.")
        })?;

    let folders = db::list_folders(conn, &coll.id).map_err(|e| e.to_string())?;
    let requests = db::list_requests(conn, &coll.id).map_err(|e| e.to_string())?;
    let coll_auth: Option<AuthConfig> = serde_json::from_str(&coll.auth_json).ok();

    let folder_by_id: HashMap<&str, &Folder> = folders.iter().map(|f| (f.id.as_str(), f)).collect();

    let mut out = Vec::new();
    for r in &requests {
        // Build the folder path (root → leaf) and the nearest concrete ancestor auth.
        let mut path: Vec<String> = Vec::new();
        let mut chain: Vec<&Folder> = Vec::new();
        let mut cur: Option<&str> = r.folder_id.as_deref();
        while let Some(fid) = cur {
            if let Some(f) = folder_by_id.get(fid) {
                chain.push(*f);
                cur = f.parent_folder_id.as_deref();
            } else {
                break;
            }
        }
        for f in chain.iter().rev() {
            path.push(f.name.clone());
        }
        let mut inherited: Option<AuthConfig> = None;
        for f in &chain {
            if let Ok(a) = serde_json::from_str::<AuthConfig>(&f.auth_json) {
                if is_concrete(&a) {
                    inherited = Some(a);
                    break;
                }
            }
        }

        let req_auth: Option<AuthConfig> = serde_json::from_str(&r.auth_json).ok();
        let auth = match req_auth {
            Some(a) if is_concrete(&a) => a,
            _ => inherited
                .or_else(|| coll_auth.clone())
                .unwrap_or_else(|| AuthConfig { auth_type: "none".into(), ..Default::default() }),
        };

        out.push(ParsedRequest {
            folder_path: path,
            name: r.name.clone(),
            method: r.method.clone(),
            url: r.url.clone(),
            query: serde_json::from_str(&r.query_params_json).unwrap_or_default(),
            headers: serde_json::from_str(&r.headers_json).unwrap_or_default(),
            body_type: r.body_type.clone(),
            body_content: r.body_content.clone(),
            auth,
        });
    }

    Ok(ParsedCollection {
        name: coll.name.clone(),
        description: coll.description.clone(),
        variables: Vec::new(),
        requests: out,
    })
}

fn load_collection(target: &str) -> Result<(ParsedCollection, Option<Connection>), String> {
    let is_json = target.to_lowercase().ends_with(".json") || Path::new(target).is_file();
    if !is_json {
        let conn = open_db()?;
        let coll = load_db_collection(&conn, target)?;
        return Ok((coll, Some(conn)));
    }

    let content = std::fs::read_to_string(target).map_err(|e| format!("Failed to read '{target}': {e}"))?;
    let value: serde_json::Value =
        serde_json::from_str(&content).map_err(|e| format!("Invalid JSON in '{target}': {e}"))?;
    if value.get("info").is_some() && value.get("item").is_some() {
        Ok((parse_collection(&value), None))
    } else {
        Err(format!("'{target}' is not a Postman Collection JSON (missing `info`/`item`)."))
    }
}

fn load_environment(conn: Option<&Connection>, arg: &Option<String>) -> Result<Vec<Variable>, String> {
    let Some(arg) = arg else { return Ok(Vec::new()) };
    let is_json = arg.to_lowercase().ends_with(".json") || Path::new(arg).is_file();
    if is_json {
        let content = std::fs::read_to_string(arg).map_err(|e| format!("Failed to read '{arg}': {e}"))?;
        let value: serde_json::Value =
            serde_json::from_str(&content).map_err(|e| format!("Invalid environment JSON: {e}"))?;
        let (_, vars) = parse_environment(&value);
        return Ok(vars);
    }

    let conn = conn.ok_or("No database available to look up an environment by name")?;
    let envs = db::list_environments(conn).map_err(|e| e.to_string())?;
    let env = envs
        .iter()
        .find(|e| e.name == *arg || e.id == *arg)
        .ok_or_else(|| format!("Environment '{arg}' not found"))?;
    Ok(serde_json::from_str(&env.variables_json).unwrap_or_default())
}

fn global_vars(conn: &Connection) -> Vec<Variable> {
    db::get_global_environment(conn)
        .ok()
        .flatten()
        .map(|e| serde_json::from_str::<Vec<Variable>>(&e.variables_json).unwrap_or_default())
        .unwrap_or_default()
}

fn to_input(req: &ParsedRequest, insecure: bool) -> HttpRequestInput {
    let body = match req.body_type.as_str() {
        "json" => RequestBody { body_type: "json".into(), raw: req.body_content.clone(), ..Default::default() },
        "form" => RequestBody {
            body_type: "form".into(),
            form_fields: serde_json::from_str(&req.body_content).unwrap_or_default(),
            ..Default::default()
        },
        _ => RequestBody::default(),
    };
    HttpRequestInput {
        method: req.method.clone(),
        url: req.url.clone(),
        headers: req.headers.clone(),
        query_params: req.query.clone(),
        body,
        auth: req.auth.clone(),
        environment_id: None,
        timeout_ms: None,
        verify_ssl: !insecure,
    }
}

// --- run --------------------------------------------------------------------

struct ReportEntry {
    folder: String,
    name: String,
    method: String,
    url: String,
    status: Option<i64>,
    duration_ms: u64,
    size_bytes: usize,
    ok: bool,
    error: Option<String>,
}

async fn run(opts: RunOpts) -> i32 {
    let (collection, conn) = match load_collection(&opts.target) {
        Ok(x) => x,
        Err(e) => {
            eprintln!("{}", paint(&format!("error: {e}"), "1;31", opts.color));
            return 1;
        }
    };

    let requests: Vec<&ParsedRequest> = match &opts.folder {
        Some(f) => collection
            .requests
            .iter()
            .filter(|r| r.folder_path.iter().any(|seg| seg.eq_ignore_ascii_case(f)))
            .collect(),
        None => collection.requests.iter().collect(),
    };
    if requests.is_empty() {
        eprintln!("No requests to run.");
        return 1;
    }

    let env_vars = match load_environment(conn.as_ref(), &opts.env) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("{}", paint(&format!("error: {e}"), "1;31", opts.color));
            return 1;
        }
    };
    let global = conn.as_ref().map(global_vars).unwrap_or_default();
    let cookie_store = Arc::new(CookieStoreMutex::new(CookieStore::default()));

    if !opts.json {
        println!(
            "{}",
            paint(
                &format!("Running {} request(s) in '{}'", requests.len(), collection.name),
                "2",
                opts.color
            )
        );
    }

    let started = Instant::now();
    let mut results: Vec<ReportEntry> = Vec::new();
    let mut passed = 0usize;
    let mut failed = 0usize;

    for (i, req) in requests.iter().enumerate() {
        if opts.delay > 0 && i > 0 {
            tokio::time::sleep(Duration::from_millis(opts.delay)).await;
        }

        let resp = http::execute(to_input(req, opts.insecure), global.clone(), env_vars.clone(), &cookie_store).await;
        let ok = resp.error.is_none() && resp.status_code.map(|s| s < 400).unwrap_or(false);
        if ok {
            passed += 1;
        } else {
            failed += 1;
        }

        if !opts.json {
            print_result(req, &resp, opts.color);
        }

        results.push(ReportEntry {
            folder: req.folder_path.join("/"),
            name: req.name.clone(),
            method: req.method.clone(),
            url: req.url.clone(),
            status: resp.status_code.map(|s| s as i64),
            duration_ms: resp.duration_ms,
            size_bytes: resp.size_bytes,
            ok,
            error: resp.error.clone(),
        });

        if opts.bail && !ok {
            if !opts.json {
                eprintln!("{}", paint("Bailed: a request failed.", "1;31", opts.color));
            }
            break;
        }
    }

    let duration_ms = started.elapsed().as_millis() as u64;

    if opts.json {
        let json_results: Vec<serde_json::Value> = results
            .iter()
            .map(|r| {
                serde_json::json!({
                    "folder": r.folder,
                    "name": r.name,
                    "method": r.method,
                    "url": r.url,
                    "status": r.status,
                    "duration_ms": r.duration_ms,
                    "size_bytes": r.size_bytes,
                    "ok": r.ok,
                    "error": r.error,
                })
            })
            .collect();
        let report = serde_json::json!({
            "collection": collection.name,
            "total": results.len(),
            "passed": passed,
            "failed": failed,
            "duration_ms": duration_ms,
            "results": json_results,
        });
        println!("{}", serde_json::to_string_pretty(&report).unwrap_or_default());
    } else {
        println!();
        let line = format!(
            "Total: {}   Passed: {}   Failed: {}   Duration: {}ms",
            results.len(),
            passed,
            failed,
            duration_ms
        );
        println!("{}", paint(&line, if failed > 0 { "1;31" } else { "1;32" }, opts.color));
    }

    if failed > 0 {
        1
    } else {
        0
    }
}

fn print_result(req: &ParsedRequest, resp: &HttpResponse, color: bool) {
    let path = if req.folder_path.is_empty() {
        req.name.clone()
    } else {
        format!("{} / {}", req.folder_path.join("/"), req.name)
    };

    let (status_str, status_code) = match resp.status_code {
        Some(s) => {
            let text = if resp.status_text.is_empty() { String::new() } else { format!(" {}", resp.status_text) };
            (format!("{s}{text}"), s)
        }
        None => ("ERR".to_string(), 0),
    };
    let code = if status_code == 0 || status_code >= 400 {
        "1;31"
    } else if status_code < 300 {
        "1;32"
    } else {
        "1;36"
    };

    let method = method_badge(&req.method, color);
    let status = paint(&status_str, code, color);
    println!(
        "{} {}  {}  {}  {}",
        method,
        path,
        status,
        paint(&format!("{}ms", resp.duration_ms), "2", color),
        paint(&human_size(resp.size_bytes), "2", color)
    );
    if let Some(err) = &resp.error {
        println!("       {}", paint(&format!("error: {err}"), "31", color));
    }
}

// --- list -------------------------------------------------------------------

fn list(conn: &Connection, color: bool) {
    let collections = db::list_collections(conn).unwrap_or_default();
    let environments = db::list_environments(conn).unwrap_or_default();

    println!("{}", paint("Collections", "1", color));
    if collections.is_empty() {
        println!("  (none)");
    }
    for c in &collections {
        let count = db::list_requests(conn, &c.id).map(|r| r.len()).unwrap_or(0);
        let _ = &c.id;
        println!("  • {}  ({count} request(s))", c.name);
    }

    println!();
    println!("{}", paint("Environments", "1", color));
    if environments.is_empty() {
        println!("  (none)");
    }
    for e in &environments {
        let vars: Vec<Variable> = serde_json::from_str(&e.variables_json).unwrap_or_default();
        let tag = if e.is_global { " [global]" } else { "" };
        println!("  • {}{}  ({} variable(s))", e.name, tag, vars.len());
    }
}

// --- main -------------------------------------------------------------------

struct RunOpts {
    target: String,
    env: Option<String>,
    folder: Option<String>,
    bail: bool,
    insecure: bool,
    delay: u64,
    json: bool,
    color: bool,
}

fn main() {
    let cli = Cli::parse();
    let color = std::io::stdout().is_terminal() && std::env::var_os("NO_COLOR").is_none();

    let code = match cli.command {
        Command::List => {
            match open_db() {
                Ok(conn) => {
                    list(&conn, color);
                    0
                }
                Err(e) => {
                    eprintln!("{}", paint(&format!("error: {e}"), "1;31", color));
                    1
                }
            }
        }
        Command::Run { target, env, folder, bail, insecure, delay, json } => {
            let opts = RunOpts {
                target,
                env,
                folder,
                bail,
                insecure,
                delay,
                json,
                color: color && !json,
            };
            let rt = tokio::runtime::Runtime::new().expect("failed to start async runtime");
            rt.block_on(run(opts))
        }
    };

    std::process::exit(code);
}
