//! Postman Collection v2.1/v2.0 + Environment importer, and Postman v2.1 exporter.
//!
//! Parsing is deliberately lenient: every Postman field is read through
//! `serde_json::Value` with graceful fallbacks, since real-world exports vary a
//! lot (missing fields, `null` auth, string vs. object descriptions, etc.).

use crate::db;
use crate::models::{AuthConfig, Folder, ImportSummary, KeyValue, RequestItem, Variable};
use rusqlite::Connection;
use serde_json::{Map, Value};

/// Read a JSON file from disk, detect Collection vs. Environment, and import it
/// into SQLite inside a single transaction.
pub fn import_postman_file(conn: &Connection, file_path: &str) -> Result<ImportSummary, String> {
    let content = std::fs::read_to_string(file_path).map_err(|e| format!("Failed to read file: {e}"))?;
    let value: Value = serde_json::from_str(&content).map_err(|e| format!("Invalid JSON: {e}"))?;
    let obj = value.as_object().ok_or("JSON is not an object")?;

    if obj.get("info").is_some() && obj.get("item").is_some() {
        import_collection(conn, &value)
    } else if obj.get("_postman_variable_scope").and_then(|v| v.as_str()) == Some("environment")
        || (obj.get("values").is_some() && obj.get("name").is_some())
    {
        import_environment(conn, &value)
    } else {
        Err("Unrecognized JSON: not a Postman Collection or Environment".to_string())
    }
}

/// Export a local collection as Postman Collection v2.1 JSON to `file_path`.
pub fn export_collection(conn: &Connection, collection_id: &str, file_path: &str) -> Result<(), String> {
    let coll = db::get_collection(conn, collection_id)
        .map_err(|e| e.to_string())?
        .ok_or("Collection not found")?;
    let folders = db::list_folders(conn, collection_id).map_err(|e| e.to_string())?;
    let requests = db::list_requests(conn, collection_id).map_err(|e| e.to_string())?;

    let mut info = Map::new();
    info.insert("name".into(), Value::String(coll.name.clone()));
    info.insert(
        "schema".into(),
        Value::String("https://schema.getpostman.com/json/collection/v2.1.0/collection.json".into()),
    );
    if !coll.description.is_empty() {
        info.insert("description".into(), Value::String(coll.description.clone()));
    }

    let mut root = Map::new();
    root.insert("info".into(), Value::Object(info));
    root.insert("item".into(), Value::Array(build_items(None, &folders, &requests)));

    if let Ok(a) = serde_json::from_str::<AuthConfig>(&coll.auth_json) {
        if is_concrete(&a) {
            root.insert("auth".into(), auth_to_postman(&a));
        }
    }

    let json = serde_json::to_string_pretty(&Value::Object(root)).map_err(|e| e.to_string())?;
    std::fs::write(file_path, json).map_err(|e| format!("Failed to write file: {e}"))
}

// ---------------------------------------------------------------------------
// Import: Collection
// ---------------------------------------------------------------------------

fn import_collection(conn: &Connection, value: &Value) -> Result<ImportSummary, String> {
    let info = value.get("info").and_then(|v| v.as_object());
    let name = info
        .and_then(|i| i.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or("Imported Collection")
        .to_string();
    let description = info
        .and_then(|i| i.get("description"))
        .map(desc_to_string)
        .unwrap_or_default();

    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let coll = db::create_collection(&tx, &name, &description).map_err(|e| e.to_string())?;

    if let Some(auth) = value.get("auth") {
        let a = auth_from_postman(auth);
        if is_concrete(&a) {
            let json = serde_json::to_string(&a).unwrap_or_default();
            db::set_collection_auth(&tx, &coll.id, &json).map_err(|e| e.to_string())?;
        }
    }

    // Collection-level variables become a dedicated environment.
    let mut variables_count = 0usize;
    if let Some(vars) = value.get("variable").and_then(|v| v.as_array()) {
        if !vars.is_empty() {
            let env_name = format!("{name} (Vars)");
            let env = db::create_environment(&tx, &env_name).map_err(|e| e.to_string())?;
            let variables = variables_from_postman(vars);
            variables_count = variables.len();
            let json = serde_json::to_string(&variables).unwrap_or_default();
            db::update_environment_variables(&tx, &env.id, &json).map_err(|e| e.to_string())?;
        }
    }

    let mut counts = (0usize, 0usize);
    if let Some(items) = value.get("item").and_then(|v| v.as_array()) {
        import_items(&tx, items, &coll.id, None, &mut counts)?;
    }
    tx.commit().map_err(|e| e.to_string())?;

    Ok(ImportSummary {
        kind: "collection".into(),
        name,
        folders_count: counts.0,
        requests_count: counts.1,
        variables_count,
    })
}

fn import_items(
    tx: &Connection,
    items: &[Value],
    collection_id: &str,
    parent_folder_id: Option<&str>,
    counts: &mut (usize, usize),
) -> Result<(), String> {
    for item in items {
        let Some(obj) = item.as_object() else { continue };
        let name = obj.get("name").and_then(|v| v.as_str()).unwrap_or("Untitled").to_string();

        if let Some(req) = obj.get("request") {
            import_request(tx, req, &name, collection_id, parent_folder_id, counts)?;
        } else if let Some(children) = obj.get("item").and_then(|v| v.as_array()) {
            let folder = db::create_folder(tx, collection_id, parent_folder_id, &name)
                .map_err(|e| e.to_string())?;
            counts.0 += 1;
            if let Some(auth) = obj.get("auth") {
                let a = auth_from_postman(auth);
                if is_concrete(&a) {
                    let json = serde_json::to_string(&a).unwrap_or_default();
                    db::set_folder_auth(tx, &folder.id, &json).map_err(|e| e.to_string())?;
                }
            }
            import_items(tx, children, collection_id, Some(folder.id.as_str()), counts)?;
        }
        // Items with neither `request` nor `item` are skipped.
    }
    Ok(())
}

fn import_request(
    tx: &Connection,
    req: &Value,
    name: &str,
    collection_id: &str,
    folder_id: Option<&str>,
    counts: &mut (usize, usize),
) -> Result<(), String> {
    let method = req
        .get("method")
        .and_then(|v| v.as_str())
        .unwrap_or("GET")
        .to_uppercase();
    let url_value = req.get("url").cloned().unwrap_or(Value::Null);
    let (url, query) = url_to_parts(&url_value);

    let headers_json = req
        .get("header")
        .map(headers_to_json)
        .unwrap_or_else(|| "[]".to_string());
    let (body_type, body_content) = req
        .get("body")
        .map(body_to_parts)
        .unwrap_or_else(|| ("none".into(), String::new()));

    let auth = req
        .get("auth")
        .map(auth_from_postman)
        .unwrap_or_else(|| AuthConfig { auth_type: "inherit".into(), ..Default::default() });
    let auth_json = serde_json::to_string(&auth).unwrap_or_else(|_| "{}".to_string());

    let query_json = serde_json::to_string(&query).unwrap_or_else(|_| "[]".to_string());
    let r = db::create_request(tx, collection_id, folder_id, name, &method, &url)
        .map_err(|e| e.to_string())?;
    db::update_request(
        tx,
        &r.id,
        name,
        &method,
        &url,
        &query_json,
        &headers_json,
        &body_type,
        &body_content,
        &auth_json,
    )
    .map_err(|e| e.to_string())?;
    counts.1 += 1;
    Ok(())
}

fn import_environment(conn: &Connection, value: &Value) -> Result<ImportSummary, String> {
    let name = value
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("Imported Environment")
        .to_string();
    let values = value.get("values").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let variables = variables_from_postman(&values);

    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let env = db::create_environment(&tx, &name).map_err(|e| e.to_string())?;
    let json = serde_json::to_string(&variables).unwrap_or_default();
    db::update_environment_variables(&tx, &env.id, &json).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;

    Ok(ImportSummary {
        kind: "environment".into(),
        name,
        folders_count: 0,
        requests_count: 0,
        variables_count: variables.len(),
    })
}

// ---------------------------------------------------------------------------
// Import helpers (pure mappings)
// ---------------------------------------------------------------------------

/// Returns `(base_url, query_params)`. Handles both the string form and the
/// structured Postman URL object, always folding query params out of the URL so
/// they land in our `query_params_json` (matching how our cURL importer behaves).
fn url_to_parts(url: &Value) -> (String, Vec<KeyValue>) {
    match url {
        Value::String(s) => {
            let (base, qs) = match s.find('?') {
                Some(i) => (&s[..i], &s[i + 1..]),
                None => (s.as_str(), ""),
            };
            (base.to_string(), crate::curl::parse_qs(qs))
        }
        Value::Object(o) => {
            let raw = o.get("raw").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let mut query: Vec<KeyValue> = o
                .get("query")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .map(|q| KeyValue {
                            key: q.get("key").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                            value: q.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                            enabled: !q.get("disabled").and_then(|v| v.as_bool()).unwrap_or(false),
                            id: String::new(),
                        })
                        .collect()
                })
                .unwrap_or_default();

            let base = if !raw.is_empty() {
                match raw.find('?') {
                    Some(i) => raw[..i].to_string(),
                    None => raw.clone(),
                }
            } else {
                reconstruct_url(o)
            };

            // No explicit query array, but the raw URL carried a query string.
            if query.is_empty() {
                if let Some(i) = raw.find('?') {
                    query = crate::curl::parse_qs(&raw[i + 1..]);
                }
            }
            (base, query)
        }
        _ => (String::new(), Vec::new()),
    }
}

fn reconstruct_url(o: &Map<String, Value>) -> String {
    let protocol = o.get("protocol").and_then(|v| v.as_str()).unwrap_or("http");
    let host = o
        .get("host")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join("."))
        .unwrap_or_default();
    let path = o
        .get("path")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join("/"))
        .unwrap_or_default();

    let mut base = format!("{protocol}://{host}");
    if !path.is_empty() {
        base.push('/');
        base.push_str(&path);
    }
    base
}

fn headers_from_postman(header: &Value) -> Vec<KeyValue> {
    header
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .filter_map(|h| {
            let key = h.get("key").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if key.is_empty() {
                return None;
            }
            Some(KeyValue {
                key,
                value: h.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                enabled: !h.get("disabled").and_then(|v| v.as_bool()).unwrap_or(false),
                id: String::new(),
            })
        })
        .collect()
}

fn headers_to_json(header: &Value) -> String {
    serde_json::to_string(&headers_from_postman(header)).unwrap_or_else(|_| "[]".to_string())
}

/// Returns `(body_type, body_content)`. Raw bodies are stored as `json` (our
/// only raw-text container); urlencoded becomes `form` with a JSON row array.
fn body_to_parts(body: &Value) -> (String, String) {
    let Some(obj) = body.as_object() else {
        return ("none".into(), String::new());
    };
    match obj.get("mode").and_then(|v| v.as_str()).unwrap_or("none") {
        "raw" => {
            let raw = obj.get("raw").and_then(|v| v.as_str()).unwrap_or("").to_string();
            ("json".into(), raw)
        }
        "urlencoded" => {
            let kvs: Vec<KeyValue> = obj
                .get("urlencoded")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default()
                .iter()
                .filter_map(|f| {
                    let key = f.get("key").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    if key.is_empty() {
                        return None;
                    }
                    Some(KeyValue {
                        key,
                        value: f.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                        enabled: !f.get("disabled").and_then(|v| v.as_bool()).unwrap_or(false),
                        id: String::new(),
                    })
                })
                .collect();
            ("form".into(), serde_json::to_string(&kvs).unwrap_or_else(|_| "[]".to_string()))
        }
        // `formdata`, `file`, `graphql`, etc. are not representable → none.
        _ => ("none".into(), String::new()),
    }
}

fn variables_from_postman(vars: &[Value]) -> Vec<Variable> {
    vars.iter()
        .filter_map(|v| {
            let key = v.get("key").and_then(|k| k.as_str()).unwrap_or("").to_string();
            if key.is_empty() {
                return None;
            }
            Some(Variable {
                id: uuid::Uuid::new_v4().to_string(),
                key,
                value: v.get("value").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                enabled: !v.get("disabled").and_then(|d| d.as_bool()).unwrap_or(false),
                is_secret: v.get("type").and_then(|t| t.as_str()) == Some("secret"),
            })
        })
        .collect()
}

fn desc_to_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Object(o) => o.get("content").and_then(|c| c.as_str()).unwrap_or("").to_string(),
        _ => String::new(),
    }
}

// ---------------------------------------------------------------------------
// Pure parsers (shared by the GUI importer and `cargoman-cli`)
// ---------------------------------------------------------------------------

/// A single request extracted from a collection, flattened with its folder path.
#[derive(Debug, Clone, Default)]
pub struct ParsedRequest {
    pub folder_path: Vec<String>,
    pub name: String,
    pub method: String,
    pub url: String,
    pub query: Vec<KeyValue>,
    pub headers: Vec<KeyValue>,
    pub body_type: String,
    pub body_content: String,
    pub auth: AuthConfig,
}

/// A collection parsed into a flat list of requests (auth already resolved).
#[derive(Debug, Clone, Default)]
pub struct ParsedCollection {
    pub name: String,
    pub description: String,
    pub variables: Vec<Variable>,
    pub requests: Vec<ParsedRequest>,
}

/// Parse a Postman Collection v2.1/v2.0 JSON document into executable requests,
/// resolving `inherit` auth down the folder chain without touching the database.
pub fn parse_collection(value: &Value) -> ParsedCollection {
    let info = value.get("info").and_then(|v| v.as_object());
    let name = info
        .and_then(|i| i.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or("Collection")
        .to_string();
    let description = info
        .and_then(|i| i.get("description"))
        .map(desc_to_string)
        .unwrap_or_default();
    let variables = value
        .get("variable")
        .and_then(|v| v.as_array())
        .map(|a| variables_from_postman(a))
        .unwrap_or_default();

    let mut requests = Vec::new();
    if let Some(items) = value.get("item").and_then(|v| v.as_array()) {
        collect_items(items, &mut Vec::new(), None, &mut requests);
    }

    ParsedCollection { name, description, variables, requests }
}

fn collect_items(
    items: &[Value],
    path: &mut Vec<String>,
    inherited: Option<AuthConfig>,
    out: &mut Vec<ParsedRequest>,
) {
    for item in items {
        let Some(obj) = item.as_object() else { continue };
        let name = obj.get("name").and_then(|v| v.as_str()).unwrap_or("Untitled").to_string();

        if let Some(req) = obj.get("request") {
            let method = req
                .get("method")
                .and_then(|v| v.as_str())
                .unwrap_or("GET")
                .to_uppercase();
            let url_val = req.get("url").cloned().unwrap_or(Value::Null);
            let (url, query) = url_to_parts(&url_val);
            let headers = req.get("header").map(headers_from_postman).unwrap_or_default();
            let (body_type, body_content) = req
                .get("body")
                .map(body_to_parts)
                .unwrap_or_else(|| ("none".into(), String::new()));

            let own = req
                .get("auth")
                .map(auth_from_postman)
                .unwrap_or_else(|| AuthConfig { auth_type: "inherit".into(), ..Default::default() });
            let auth = if is_concrete(&own) {
                own
            } else if let Some(a) = &inherited {
                a.clone()
            } else {
                AuthConfig { auth_type: "none".into(), ..Default::default() }
            };

            out.push(ParsedRequest {
                folder_path: path.clone(),
                name,
                method,
                url,
                query,
                headers,
                body_type,
                body_content,
                auth,
            });
        } else if let Some(children) = obj.get("item").and_then(|v| v.as_array()).cloned() {
            let folder_auth = obj.get("auth").map(auth_from_postman);
            let next = match folder_auth {
                Some(fa) if is_concrete(&fa) => Some(fa),
                _ => inherited.clone(),
            };
            path.push(name);
            collect_items(&children, path, next, out);
            path.pop();
        }
    }
}

/// Parse a Postman Environment JSON document into `(name, variables)`.
pub fn parse_environment(value: &Value) -> (String, Vec<Variable>) {
    let name = value
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("Environment")
        .to_string();
    let values = value.get("values").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    (name, variables_from_postman(&values))
}

// ---------------------------------------------------------------------------
// Auth mapping (Postman <-> internal AuthConfig)
// ---------------------------------------------------------------------------

fn is_concrete(a: &AuthConfig) -> bool {
    !matches!(a.auth_type.as_str(), "inherit" | "none" | "")
}

fn pair(arr: &[Value], key: &str) -> String {
    arr.iter()
        .find(|v| v.get("key").and_then(|k| k.as_str()) == Some(key))
        .and_then(|v| v.get("value"))
        .map(value_to_string)
        .unwrap_or_default()
}

fn value_to_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.to_string(),
        _ => String::new(),
    }
}

fn add_to(value: &str) -> String {
    if value == "queryParams" || value == "query" {
        "query".into()
    } else {
        "header".into()
    }
}

fn auth_from_postman(auth: &Value) -> AuthConfig {
    let mut a = AuthConfig { auth_type: "inherit".into(), ..Default::default() };
    let Some(obj) = auth.as_object() else { return a };
    let ty = obj.get("type").and_then(|v| v.as_str()).unwrap_or("");

    match ty {
        "noauth" => a.auth_type = "none".into(),
        "basic" => {
            let arr = obj.get("basic").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            a.auth_type = "basic".into();
            a.basic_username = pair(&arr, "username");
            a.basic_password = pair(&arr, "password");
        }
        "bearer" => {
            let arr = obj.get("bearer").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            a.auth_type = "bearer".into();
            a.bearer_token = pair(&arr, "token");
        }
        "jwt" => {
            let arr = obj.get("jwt").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            a.auth_type = "jwt_bearer".into();
            a.jwt_algorithm = pair(&arr, "algorithm");
            a.jwt_secret = pair(&arr, "secret");
            a.jwt_payload = pair(&arr, "payload");
            a.jwt_header_prefix = pair(&arr, "headerPrefix");
            a.jwt_add_to = add_to(&pair(&arr, "addTokenTo"));
            a.jwt_secret_base64 = pair(&arr, "isSecretBase64Encoded") == "true";
            a.jwt_headers = pair(&arr, "headerJson");
        }
        "digest" => {
            let arr = obj.get("digest").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            a.auth_type = "digest".into();
            a.digest_username = pair(&arr, "username");
            a.digest_password = pair(&arr, "password");
            a.digest_algorithm = match pair(&arr, "algorithm").as_str() {
                "SHA-256" | "SHA-256-sess" => "SHA-256".into(),
                _ => "MD5".into(),
            };
            a.digest_realm = pair(&arr, "realm");
            a.digest_nonce = pair(&arr, "nonce");
            a.digest_nonce_count = pair(&arr, "nonceCount");
            a.digest_client_nonce = pair(&arr, "clientNonce");
            a.digest_qop = pair(&arr, "qop");
            a.digest_opaque = pair(&arr, "opaque");
        }
        "oauth1" => {
            let arr = obj.get("oauth1").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            a.auth_type = "oauth1".into();
            a.oauth1_consumer_key = pair(&arr, "consumerKey");
            a.oauth1_consumer_secret = pair(&arr, "consumerSecret");
            a.oauth1_access_token = pair(&arr, "accessToken");
            a.oauth1_token_secret = pair(&arr, "tokenSecret");
            a.oauth1_signature_method = match pair(&arr, "signatureMethod").as_str() {
                "HMAC-SHA1" => "HMAC-SHA1".into(),
                "PLAINTEXT" => "PLAINTEXT".into(),
                _ => "HMAC-SHA256".into(),
            };
            a.oauth1_add_to = add_to(&pair(&arr, "addTokenTo"));
            a.oauth1_callback = pair(&arr, "callback");
            a.oauth1_version = pair(&arr, "version");
            a.oauth1_timestamp = pair(&arr, "timestamp");
            a.oauth1_nonce = pair(&arr, "nonce");
        }
        "oauth2" => {
            let arr = obj.get("oauth2").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            a.auth_type = "oauth2".into();
            a.oauth2_grant_type = match pair(&arr, "grant_type").as_str() {
                "authorization_code" => "authorization_code".into(),
                "password_credentials" => "password_credentials".into(),
                _ => "client_credentials".into(),
            };
            a.oauth2_access_token = pair(&arr, "accessToken");
            a.oauth2_header_prefix = pair(&arr, "headerPrefix");
            a.oauth2_add_to = add_to(&pair(&arr, "addTokenTo"));
            a.oauth2_token_url = pair(&arr, "tokenUrl");
            if a.oauth2_token_url.is_empty() {
                a.oauth2_token_url = pair(&arr, "accessTokenUrl");
            }
            a.oauth2_auth_url = pair(&arr, "authUrl");
            a.oauth2_client_id = pair(&arr, "clientId");
            a.oauth2_client_secret = pair(&arr, "clientSecret");
            a.oauth2_scope = pair(&arr, "scope");
            a.oauth2_redirect_uri = pair(&arr, "redirect_uri");
            a.oauth2_username = pair(&arr, "username");
            a.oauth2_password = pair(&arr, "password");
        }
        // apikey, awsv4, hawk, ntlm, edgegrid … unsupported → inherit.
        _ => {}
    }
    a
}

fn auth_to_postman(a: &AuthConfig) -> Value {
    let pairs = |entries: &[(&str, &str)]| -> Vec<Value> {
        entries
            .iter()
            .map(|(k, v)| serde_json::json!({ "key": k, "value": v, "type": "string" }))
            .collect()
    };
    match a.auth_type.as_str() {
        "basic" => serde_json::json!({
            "type": "basic",
            "basic": pairs(&[("username", a.basic_username.as_str()), ("password", a.basic_password.as_str())]),
        }),
        "bearer" => serde_json::json!({
            "type": "bearer",
            "bearer": pairs(&[("token", a.bearer_token.as_str())]),
        }),
        "jwt_bearer" => serde_json::json!({
            "type": "jwt",
            "jwt": pairs(&[
                ("algorithm", a.jwt_algorithm.as_str()),
                ("secret", a.jwt_secret.as_str()),
                ("payload", a.jwt_payload.as_str()),
                ("headerPrefix", a.jwt_header_prefix.as_str()),
                ("addTokenTo", a.jwt_add_to.as_str()),
                ("headerJson", a.jwt_headers.as_str()),
            ]),
        }),
        "digest" => serde_json::json!({
            "type": "digest",
            "digest": pairs(&[
                ("username", a.digest_username.as_str()),
                ("password", a.digest_password.as_str()),
                ("algorithm", a.digest_algorithm.as_str()),
                ("realm", a.digest_realm.as_str()),
                ("nonce", a.digest_nonce.as_str()),
                ("nonceCount", a.digest_nonce_count.as_str()),
                ("clientNonce", a.digest_client_nonce.as_str()),
                ("qop", a.digest_qop.as_str()),
                ("opaque", a.digest_opaque.as_str()),
            ]),
        }),
        "oauth1" => serde_json::json!({
            "type": "oauth1",
            "oauth1": pairs(&[
                ("consumerKey", a.oauth1_consumer_key.as_str()),
                ("consumerSecret", a.oauth1_consumer_secret.as_str()),
                ("accessToken", a.oauth1_access_token.as_str()),
                ("tokenSecret", a.oauth1_token_secret.as_str()),
                ("signatureMethod", a.oauth1_signature_method.as_str()),
                ("addTokenTo", a.oauth1_add_to.as_str()),
                ("callback", a.oauth1_callback.as_str()),
                ("version", a.oauth1_version.as_str()),
                ("timestamp", a.oauth1_timestamp.as_str()),
                ("nonce", a.oauth1_nonce.as_str()),
            ]),
        }),
        "oauth2" => serde_json::json!({
            "type": "oauth2",
            "oauth2": pairs(&[
                ("grant_type", a.oauth2_grant_type.as_str()),
                ("accessToken", a.oauth2_access_token.as_str()),
                ("headerPrefix", a.oauth2_header_prefix.as_str()),
                ("addTokenTo", a.oauth2_add_to.as_str()),
                ("tokenUrl", a.oauth2_token_url.as_str()),
                ("authUrl", a.oauth2_auth_url.as_str()),
                ("clientId", a.oauth2_client_id.as_str()),
                ("clientSecret", a.oauth2_client_secret.as_str()),
                ("scope", a.oauth2_scope.as_str()),
                ("redirect_uri", a.oauth2_redirect_uri.as_str()),
                ("username", a.oauth2_username.as_str()),
                ("password", a.oauth2_password.as_str()),
            ]),
        }),
        _ => serde_json::json!({ "type": "noauth" }),
    }
}

// ---------------------------------------------------------------------------
// Export helpers
// ---------------------------------------------------------------------------

/// Build the recursive `item` array, preserving folder-first-then-request order
/// (the same order the sidebar tree renders).
fn build_items(parent_folder_id: Option<&str>, folders: &[Folder], requests: &[RequestItem]) -> Vec<Value> {
    let mut items = Vec::new();
    for f in folders.iter().filter(|f| f.parent_folder_id.as_deref() == parent_folder_id) {
        let mut obj = Map::new();
        obj.insert("name".into(), Value::String(f.name.clone()));
        obj.insert("item".into(), Value::Array(build_items(Some(f.id.as_str()), folders, requests)));
        if let Ok(a) = serde_json::from_str::<AuthConfig>(&f.auth_json) {
            if is_concrete(&a) {
                obj.insert("auth".into(), auth_to_postman(&a));
            }
        }
        items.push(Value::Object(obj));
    }
    for r in requests.iter().filter(|r| r.folder_id.as_deref() == parent_folder_id) {
        items.push(build_postman_request(r));
    }
    items
}

fn kv_array(kvs: &[KeyValue]) -> Vec<Value> {
    kvs.iter()
        .map(|kv| {
            let mut o = Map::new();
            o.insert("key".into(), Value::String(kv.key.clone()));
            o.insert("value".into(), Value::String(kv.value.clone()));
            if !kv.enabled {
                o.insert("disabled".into(), Value::Bool(true));
            }
            Value::Object(o)
        })
        .collect()
}

fn build_postman_request(r: &RequestItem) -> Value {
    let headers: Vec<KeyValue> = serde_json::from_str(&r.headers_json).unwrap_or_default();
    let query: Vec<KeyValue> = serde_json::from_str(&r.query_params_json).unwrap_or_default();

    let mut req = Map::new();
    req.insert("method".into(), Value::String(r.method.clone()));

    let mut url_obj = Map::new();
    url_obj.insert("raw".into(), Value::String(r.url.clone()));
    url_obj.insert("query".into(), Value::Array(kv_array(&query)));
    req.insert("url".into(), Value::Object(url_obj));

    req.insert("header".into(), Value::Array(kv_array(&headers)));

    match r.body_type.as_str() {
        "json" => {
            req.insert("body".into(), serde_json::json!({ "mode": "raw", "raw": r.body_content }));
        }
        "form" => {
            let fields: Vec<KeyValue> = serde_json::from_str(&r.body_content).unwrap_or_default();
            req.insert(
                "body".into(),
                serde_json::json!({ "mode": "urlencoded", "urlencoded": kv_array(&fields) }),
            );
        }
        _ => {}
    }

    if let Ok(a) = serde_json::from_str::<AuthConfig>(&r.auth_json) {
        if is_concrete(&a) {
            req.insert("auth".into(), auth_to_postman(&a));
        }
    }

    let mut item = Map::new();
    item.insert("name".into(), Value::String(r.name.clone()));
    item.insert("request".into(), Value::Object(req));
    Value::Object(item)
}

// ---------------------------------------------------------------------------
// Tests (pure mappings only — no DB)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_string_url_and_splits_query() {
        let (base, query) = url_to_parts(&serde_json::json!("https://api.example.com/users?page=2&limit=50"));
        assert_eq!(base, "https://api.example.com/users");
        assert_eq!(query.len(), 2);
        assert_eq!(query[0].key, "page");
        assert_eq!(query[0].value, "2");
        assert!(query[0].enabled);
    }

    #[test]
    fn maps_object_url_with_query_array() {
        let (base, query) = url_to_parts(&serde_json::json!({
            "raw": "https://api.example.com/users?active=true",
            "protocol": "https",
            "host": ["api", "example", "com"],
            "path": ["users"],
            "query": [
                { "key": "active", "value": "true" },
                { "key": "x", "value": "1", "disabled": true }
            ]
        }));
        assert_eq!(base, "https://api.example.com/users");
        assert_eq!(query.len(), 2);
        assert!(query[0].enabled);
        assert!(!query[1].enabled);
    }

    #[test]
    fn reconstructs_url_without_raw() {
        let (base, _) = url_to_parts(&serde_json::json!({
            "protocol": "https",
            "host": ["api", "example", "com"],
            "path": ["users", "{{id}}"]
        }));
        assert_eq!(base, "https://api.example.com/users/{{id}}");
    }

    #[test]
    fn maps_basic_bearer_and_jwt_auth() {
        let basic = auth_from_postman(&serde_json::json!({
            "type": "basic",
            "basic": [{"key":"username","value":"alice"},{"key":"password","value":"hunter2"}]
        }));
        assert_eq!(basic.auth_type, "basic");
        assert_eq!(basic.basic_username, "alice");
        assert_eq!(basic.basic_password, "hunter2");

        let bearer = auth_from_postman(&serde_json::json!({
            "type": "bearer",
            "bearer": [{"key":"token","value":"tok123"}]
        }));
        assert_eq!(bearer.auth_type, "bearer");
        assert_eq!(bearer.bearer_token, "tok123");

        let jwt = auth_from_postman(&serde_json::json!({
            "type": "jwt",
            "jwt": [
                {"key":"algorithm","value":"HS256"},
                {"key":"secret","value":"s3cret"},
                {"key":"addTokenTo","value":"queryParams"}
            ]
        }));
        assert_eq!(jwt.auth_type, "jwt_bearer");
        assert_eq!(jwt.jwt_algorithm, "HS256");
        assert_eq!(jwt.jwt_secret, "s3cret");
        assert_eq!(jwt.jwt_add_to, "query");
    }

    #[test]
    fn null_auth_is_inherit_and_noauth_is_none() {
        assert_eq!(auth_from_postman(&Value::Null).auth_type, "inherit");
        assert_eq!(auth_from_postman(&serde_json::json!({"type":"noauth"})).auth_type, "none");
    }

    #[test]
    fn maps_raw_and_urlencoded_bodies() {
        let (ty, content) = body_to_parts(&serde_json::json!({"mode":"raw","raw":"{\"a\":1}"}));
        assert_eq!(ty, "json");
        assert_eq!(content, "{\"a\":1}");

        let (ty, content) = body_to_parts(&serde_json::json!({
            "mode": "urlencoded",
            "urlencoded": [{"key":"a","value":"1"},{"key":"b","value":"2","disabled":true}]
        }));
        assert_eq!(ty, "form");
        let fields: Vec<KeyValue> = serde_json::from_str(&content).unwrap();
        assert_eq!(fields.len(), 2);
        assert!(!fields[1].enabled);
    }
}
