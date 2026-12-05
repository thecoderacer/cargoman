use serde::{Deserialize, Serialize};

fn default_true() -> bool {
    true
}

/// A generic enabled key/value row (headers, query params, form fields).
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct KeyValue {
    #[serde(default)]
    pub id: String,
    pub key: String,
    #[serde(default)]
    pub value: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

/// A secret-capable environment variable.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Variable {
    #[serde(default)]
    pub id: String,
    pub key: String,
    #[serde(default)]
    pub value: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub is_secret: bool,
}

/// Auth state. `auth_type` is one of: inherit, none, basic, bearer,
/// jwt_bearer, digest, oauth1, oauth2.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AuthConfig {
    #[serde(default)]
    pub auth_type: String,

    // Basic Auth
    #[serde(default)]
    pub basic_username: String,
    #[serde(default)]
    pub basic_password: String,

    // Bearer Token
    #[serde(default)]
    pub bearer_token: String,

    // JWT Bearer
    #[serde(default)]
    pub jwt_add_to: String, // "header" | "query"
    #[serde(default)]
    pub jwt_algorithm: String, // HS256 | HS384 | HS512 | RS256
    #[serde(default)]
    pub jwt_secret: String,
    #[serde(default)]
    pub jwt_secret_base64: bool,
    #[serde(default)]
    pub jwt_payload: String, // JSON
    #[serde(default)]
    pub jwt_header_prefix: String, // "Bearer"
    #[serde(default)]
    pub jwt_headers: String, // JSON

    // Digest Auth
    #[serde(default)]
    pub digest_username: String,
    #[serde(default)]
    pub digest_password: String,
    #[serde(default)]
    pub digest_realm: String,
    #[serde(default)]
    pub digest_nonce: String,
    #[serde(default)]
    pub digest_algorithm: String, // MD5 | SHA-256
    #[serde(default)]
    pub digest_qop: String,
    #[serde(default)]
    pub digest_nonce_count: String,
    #[serde(default)]
    pub digest_client_nonce: String,
    #[serde(default)]
    pub digest_opaque: String,

    // OAuth 1.0
    #[serde(default)]
    pub oauth1_add_to: String, // "header" | "query"
    #[serde(default)]
    pub oauth1_signature_method: String, // HMAC-SHA256 | HMAC-SHA1 | PLAINTEXT
    #[serde(default)]
    pub oauth1_consumer_key: String,
    #[serde(default)]
    pub oauth1_consumer_secret: String,
    #[serde(default)]
    pub oauth1_access_token: String,
    #[serde(default)]
    pub oauth1_token_secret: String,
    #[serde(default)]
    pub oauth1_callback: String,
    #[serde(default)]
    pub oauth1_verifier: String,
    #[serde(default)]
    pub oauth1_timestamp: String,
    #[serde(default)]
    pub oauth1_nonce: String,
    #[serde(default)]
    pub oauth1_version: String, // "1.0"

    // OAuth 2.0
    #[serde(default)]
    pub oauth2_access_token: String,
    #[serde(default)]
    pub oauth2_header_prefix: String, // "Bearer"
    #[serde(default)]
    pub oauth2_add_to: String, // "header" | "query"
    #[serde(default)]
    pub oauth2_grant_type: String, // client_credentials | authorization_code | password_credentials
    #[serde(default)]
    pub oauth2_token_url: String,
    #[serde(default)]
    pub oauth2_client_id: String,
    #[serde(default)]
    pub oauth2_client_secret: String,
    #[serde(default)]
    pub oauth2_scope: String,
    #[serde(default)]
    pub oauth2_auth_url: String,
    #[serde(default)]
    pub oauth2_redirect_uri: String,
    #[serde(default)]
    pub oauth2_code: String,
    #[serde(default)]
    pub oauth2_username: String,
    #[serde(default)]
    pub oauth2_password: String,
}

/// Request body. `body_type` is one of: none, json, form.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RequestBody {
    #[serde(default)]
    pub body_type: String,
    #[serde(default)]
    pub raw: String,
    #[serde(default)]
    pub form_fields: Vec<KeyValue>,
}

/// Input for `execute_http_request`.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct HttpRequestInput {
    #[serde(default)]
    pub method: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub headers: Vec<KeyValue>,
    #[serde(default)]
    pub query_params: Vec<KeyValue>,
    #[serde(default)]
    pub body: RequestBody,
    #[serde(default)]
    pub auth: AuthConfig,
    #[serde(default)]
    pub environment_id: Option<String>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    #[serde(default = "default_true")]
    pub verify_ssl: bool,
}

/// Result of `execute_http_request`.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct HttpResponse {
    #[serde(default)]
    pub status_code: Option<u16>,
    #[serde(default)]
    pub status_text: String,
    #[serde(default)]
    pub headers: Vec<KeyValue>,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub pretty_body: String,
    #[serde(default)]
    pub size_bytes: usize,
    #[serde(default)]
    pub duration_ms: u64,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub missing_variables: Vec<String>,
}

/// Output of `parse_curl`.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ParsedCurl {
    #[serde(default)]
    pub method: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub headers: Vec<KeyValue>,
    #[serde(default)]
    pub query_params: Vec<KeyValue>,
    #[serde(default)]
    pub body: RequestBody,
    #[serde(default)]
    pub auth: AuthConfig,
    #[serde(default = "default_true")]
    pub verify_ssl: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Collection {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub auth_json: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Folder {
    pub id: String,
    pub collection_id: String,
    #[serde(default)]
    pub parent_folder_id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub sort_order: i64,
    #[serde(default)]
    pub auth_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RequestItem {
    pub id: String,
    pub collection_id: String,
    #[serde(default)]
    pub folder_id: Option<String>,
    pub name: String,
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub query_params_json: String,
    #[serde(default)]
    pub headers_json: String,
    #[serde(default)]
    pub body_type: String,
    #[serde(default)]
    pub body_content: String,
    #[serde(default)]
    pub auth_json: String,
    #[serde(default)]
    pub sort_order: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Environment {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub is_global: bool,
    #[serde(default)]
    pub variables_json: String,
}

/// Summary returned by `import_postman_json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportSummary {
    /// "collection" or "environment"
    pub kind: String,
    pub name: String,
    pub folders_count: usize,
    pub requests_count: usize,
    pub variables_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryEntry {
    pub id: String,
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub status_code: Option<i64>,
    #[serde(default)]
    pub duration_ms: i64,
    #[serde(default)]
    pub request_snapshot_json: String,
    pub created_at: String,
}

/// A soft-deleted item in Trash. Only metadata is surfaced to the frontend;
/// the full serialized payload lives in the `trash` table in SQLite.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrashEntry {
    pub id: String,
    /// "collection" | "folder" | "request"
    pub item_type: String,
    pub name: String,
    /// Human-readable original location, e.g. "MileApp / Tasks".
    pub parent_path: String,
    pub deleted_at: String,
}
