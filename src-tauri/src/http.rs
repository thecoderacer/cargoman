use crate::auth::{self, AuthAction};
use crate::models::{AuthConfig, HttpRequestInput, HttpResponse, KeyValue, RequestBody, Variable};
use crate::variables::{build_variable_map, resolve_template};
use reqwest::header::CONTENT_TYPE;
use reqwest_cookie_store::CookieStoreMutex;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;
use url::Url;

const MAX_BODY_BYTES: usize = 8 * 1024 * 1024; // 8 MB display cap

/// Execute an HTTP request entirely in Rust (bypasses browser CORS).
pub async fn execute(
    input: HttpRequestInput,
    global_vars: Vec<Variable>,
    env_vars: Vec<Variable>,
    cookie_store: &Arc<CookieStoreMutex>,
) -> HttpResponse {
    let vars = build_variable_map(&global_vars, &env_vars);
    let mut missing: Vec<String> = Vec::new();

    let method_str = input.method.to_uppercase();
    let resolved_url = resolve(&input.url, &vars, &mut missing);
    let query_params = resolve_key_values(&input.query_params, &vars, &mut missing);
    let headers = resolve_key_values(&input.headers, &vars, &mut missing);
    let auth = resolve_auth_config(&input.auth, &vars, &mut missing);
    let body = resolve_body(&input.body, &vars, &mut missing);

    if !missing.is_empty() {
        return HttpResponse {
            error: Some(format!("Missing variable(s): {}", missing.join(", "))),
            missing_variables: missing,
            ..Default::default()
        };
    }

    let method = match reqwest::Method::from_bytes(method_str.as_bytes()) {
        Ok(m) => m,
        Err(e) => {
            return HttpResponse {
                error: Some(format!("Invalid HTTP method: {e}")),
                ..Default::default()
            }
        }
    };

    // Split base URL + existing query, merge with resolved query params.
    let (base_url, existing_query) = match split_url(&resolved_url) {
        Ok(x) => x,
        Err(e) => {
            return HttpResponse {
                error: Some(e),
                ..Default::default()
            }
        }
    };
    let mut merged_params: Vec<KeyValue> = existing_query
        .into_iter()
        .map(|(k, v)| KeyValue {
            key: k,
            value: v,
            enabled: true,
            id: String::new(),
        })
        .collect();
    for p in &query_params {
        if p.enabled && !p.key.is_empty() && !merged_params.iter().any(|m| m.key == p.key) {
            merged_params.push(p.clone());
        }
    }

    // Resolve the auth action (JWT/OAuth1 signing happens here).
    let action = match auth::resolve_auth(&auth, &method_str, &base_url, &merged_params, &body.form_fields) {
        Ok(a) => a,
        Err(e) => {
            return HttpResponse {
                error: Some(e),
                ..Default::default()
            }
        }
    };

    let extra_qs = match &action {
        AuthAction::QueryString(qs) => Some(qs.as_str()),
        _ => None,
    };
    let final_url = match build_final_url(&base_url, &merged_params, extra_qs) {
        Ok(u) => u,
        Err(e) => {
            return HttpResponse {
                error: Some(e),
                ..Default::default()
            }
        }
    };

    let timeout_ms = input.timeout_ms.unwrap_or(30_000).clamp(1, 5 * 60_000);
    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(timeout_ms))
        .danger_accept_invalid_certs(!input.verify_ssl)
        .redirect(reqwest::redirect::Policy::limited(10))
        .cookie_provider(Arc::clone(cookie_store))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return HttpResponse {
                error: Some(format!("Failed to build HTTP client: {e}")),
                ..Default::default()
            }
        }
    };

    let body_str = match body.body_type.as_str() {
        "json" => body.raw.clone(),
        "form" => encode_form(&body.form_fields),
        _ => String::new(),
    };

    match action {
        AuthAction::Header(name, value) => {
            let req = build_request(&client, &method, &final_url, &headers, Some((&name, &value)), &body);
            send_and_finalize(req, Instant::now()).await
        }
        AuthAction::QueryString(_) | AuthAction::None => {
            let req = build_request(&client, &method, &final_url, &headers, None, &body);
            send_and_finalize(req, Instant::now()).await
        }
        AuthAction::Digest => {
            let start = Instant::now();
            let first = build_request(&client, &method, &final_url, &headers, None, &body);
            let first_resp = match first.send().await {
                Ok(r) => r,
                Err(e) => {
                    return HttpResponse {
                        error: Some(e.to_string()),
                        duration_ms: start.elapsed().as_millis() as u64,
                        ..Default::default()
                    }
                }
            };
            if first_resp.status().as_u16() == 401 {
                if let Some(challenge) = first_resp
                    .headers()
                    .get("www-authenticate")
                    .and_then(|v| v.to_str().ok())
                    .filter(|v| v.starts_with("Digest "))
                {
                    let map = auth::parse_digest_challenge(challenge);
                    let uri = digest_uri(&final_url);
                    let cnonce = uuid::Uuid::new_v4().simple().to_string();
                    let nc = "00000001".to_string();
                    match auth::build_digest_header(
                        &auth, &method_str, &uri, &map, &body_str, &cnonce, &nc,
                    ) {
                        Ok(header) => {
                            let retry =
                                build_request(&client, &method, &final_url, &headers, Some(("Authorization", &header)), &body);
                            return send_and_finalize(retry, start).await;
                        }
                        Err(e) => {
                            return HttpResponse {
                                status_code: Some(401),
                                error: Some(format!("Digest auth failed: {e}")),
                                duration_ms: start.elapsed().as_millis() as u64,
                                ..Default::default()
                            }
                        }
                    }
                }
            }
            send_and_finalize_resp(first_resp, start).await
        }
    }
}

fn send_and_finalize(
    req: reqwest::RequestBuilder,
    start: Instant,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = HttpResponse> + Send>> {
    Box::pin(async move {
        match req.send().await {
            Ok(resp) => send_and_finalize_resp(resp, start).await,
            Err(e) => HttpResponse {
                error: Some(e.to_string()),
                duration_ms: start.elapsed().as_millis() as u64,
                ..Default::default()
            },
        }
    })
}

async fn send_and_finalize_resp(resp: reqwest::Response, start: Instant) -> HttpResponse {
    let status_code = resp.status().as_u16();
    let status_text = resp.status().canonical_reason().unwrap_or("").to_string();
    let resp_headers = resp.headers().clone();
    let duration_ms = start.elapsed().as_millis() as u64;

    let full = match resp.bytes().await {
        Ok(b) => b,
        Err(e) => {
            return HttpResponse {
                status_code: Some(status_code),
                status_text,
                duration_ms,
                error: Some(format!("Failed to read response body: {e}")),
                ..Default::default()
            }
        }
    };

    let size_bytes = full.len();
    let display = if full.len() > MAX_BODY_BYTES {
        full.slice(0..MAX_BODY_BYTES)
    } else {
        full
    };
    let body = String::from_utf8_lossy(&display).into_owned();

    let is_json = resp_headers
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.to_lowercase().contains("json"))
        .unwrap_or(false);
    let pretty_body = if is_json || looks_like_json(&body) {
        prettify_json(&body)
    } else {
        body.clone()
    };

    let headers: Vec<KeyValue> = resp_headers
        .iter()
        .map(|(k, v)| KeyValue {
            key: k.as_str().to_string(),
            value: String::from_utf8_lossy(v.as_bytes()).into_owned(),
            enabled: true,
            id: String::new(),
        })
        .collect();

    HttpResponse {
        status_code: Some(status_code),
        status_text,
        headers,
        body,
        pretty_body,
        size_bytes,
        duration_ms,
        error: None,
        missing_variables: Vec::new(),
    }
}

fn build_request(
    client: &reqwest::Client,
    method: &reqwest::Method,
    url: &str,
    headers: &[KeyValue],
    auth_header: Option<(&str, &str)>,
    body: &RequestBody,
) -> reqwest::RequestBuilder {
    let mut req = client.request(method.clone(), url);
    for h in headers {
        req = req.header(h.key.as_str(), h.value.as_str());
    }
    if let Some((name, value)) = auth_header {
        req = req.header(name, value);
    }
    match body.body_type.as_str() {
        "json" => {
            let req = if has_content_type(headers) {
                req
            } else {
                req.header(CONTENT_TYPE, "application/json")
            };
            req.body(body.raw.clone())
        }
        "form" => {
            let req = if has_content_type(headers) {
                req
            } else {
                req.header(CONTENT_TYPE, "application/x-www-form-urlencoded")
            };
            req.body(encode_form(&body.form_fields))
        }
        _ => req,
    }
}

fn resolve(input: &str, vars: &HashMap<String, String>, missing: &mut Vec<String>) -> String {
    match resolve_template(input, vars) {
        Ok(s) => s,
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

fn resolve_key_values(
    items: &[KeyValue],
    vars: &HashMap<String, String>,
    missing: &mut Vec<String>,
) -> Vec<KeyValue> {
    items
        .iter()
        .filter(|kv| kv.enabled && !kv.key.is_empty())
        .map(|kv| KeyValue {
            key: resolve(&kv.key, vars, missing),
            value: resolve(&kv.value, vars, missing),
            enabled: true,
            id: kv.id.clone(),
        })
        .collect()
}

fn resolve_auth_config(
    auth: &AuthConfig,
    vars: &HashMap<String, String>,
    missing: &mut Vec<String>,
) -> AuthConfig {
    let mut a = auth.clone();
    a.auth_type = resolve(&a.auth_type, vars, missing);
    a.basic_username = resolve(&a.basic_username, vars, missing);
    a.basic_password = resolve(&a.basic_password, vars, missing);
    a.bearer_token = resolve(&a.bearer_token, vars, missing);
    a.jwt_add_to = resolve(&a.jwt_add_to, vars, missing);
    a.jwt_algorithm = resolve(&a.jwt_algorithm, vars, missing);
    a.jwt_secret = resolve(&a.jwt_secret, vars, missing);
    a.jwt_payload = resolve(&a.jwt_payload, vars, missing);
    a.jwt_header_prefix = resolve(&a.jwt_header_prefix, vars, missing);
    a.jwt_headers = resolve(&a.jwt_headers, vars, missing);
    a.digest_username = resolve(&a.digest_username, vars, missing);
    a.digest_password = resolve(&a.digest_password, vars, missing);
    a.digest_realm = resolve(&a.digest_realm, vars, missing);
    a.digest_nonce = resolve(&a.digest_nonce, vars, missing);
    a.digest_algorithm = resolve(&a.digest_algorithm, vars, missing);
    a.digest_qop = resolve(&a.digest_qop, vars, missing);
    a.digest_nonce_count = resolve(&a.digest_nonce_count, vars, missing);
    a.digest_client_nonce = resolve(&a.digest_client_nonce, vars, missing);
    a.digest_opaque = resolve(&a.digest_opaque, vars, missing);
    a.oauth1_add_to = resolve(&a.oauth1_add_to, vars, missing);
    a.oauth1_signature_method = resolve(&a.oauth1_signature_method, vars, missing);
    a.oauth1_consumer_key = resolve(&a.oauth1_consumer_key, vars, missing);
    a.oauth1_consumer_secret = resolve(&a.oauth1_consumer_secret, vars, missing);
    a.oauth1_access_token = resolve(&a.oauth1_access_token, vars, missing);
    a.oauth1_token_secret = resolve(&a.oauth1_token_secret, vars, missing);
    a.oauth1_callback = resolve(&a.oauth1_callback, vars, missing);
    a.oauth1_verifier = resolve(&a.oauth1_verifier, vars, missing);
    a.oauth1_timestamp = resolve(&a.oauth1_timestamp, vars, missing);
    a.oauth1_nonce = resolve(&a.oauth1_nonce, vars, missing);
    a.oauth1_version = resolve(&a.oauth1_version, vars, missing);
    a.oauth2_access_token = resolve(&a.oauth2_access_token, vars, missing);
    a.oauth2_header_prefix = resolve(&a.oauth2_header_prefix, vars, missing);
    a.oauth2_add_to = resolve(&a.oauth2_add_to, vars, missing);
    a.oauth2_grant_type = resolve(&a.oauth2_grant_type, vars, missing);
    a.oauth2_token_url = resolve(&a.oauth2_token_url, vars, missing);
    a.oauth2_client_id = resolve(&a.oauth2_client_id, vars, missing);
    a.oauth2_client_secret = resolve(&a.oauth2_client_secret, vars, missing);
    a.oauth2_scope = resolve(&a.oauth2_scope, vars, missing);
    a.oauth2_auth_url = resolve(&a.oauth2_auth_url, vars, missing);
    a.oauth2_redirect_uri = resolve(&a.oauth2_redirect_uri, vars, missing);
    a.oauth2_code = resolve(&a.oauth2_code, vars, missing);
    a.oauth2_username = resolve(&a.oauth2_username, vars, missing);
    a.oauth2_password = resolve(&a.oauth2_password, vars, missing);
    a
}

fn resolve_body(
    body: &RequestBody,
    vars: &HashMap<String, String>,
    missing: &mut Vec<String>,
) -> RequestBody {
    match body.body_type.as_str() {
        "json" => RequestBody {
            body_type: "json".into(),
            raw: resolve(&body.raw, vars, missing),
            ..Default::default()
        },
        "form" => RequestBody {
            body_type: "form".into(),
            form_fields: body
                .form_fields
                .iter()
                .filter(|f| f.enabled && !f.key.is_empty())
                .map(|f| KeyValue {
                    key: resolve(&f.key, vars, missing),
                    value: resolve(&f.value, vars, missing),
                    enabled: true,
                    id: f.id.clone(),
                })
                .collect(),
            ..Default::default()
        },
        _ => RequestBody::default(),
    }
}

fn split_url(base: &str) -> Result<(String, Vec<(String, String)>), String> {
    let base = if base.contains("://") {
        base.to_string()
    } else {
        format!("http://{base}")
    };
    let mut url = Url::parse(&base).map_err(|e| format!("Invalid URL: {e}"))?;
    let existing: Vec<(String, String)> = url
        .query_pairs()
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    url.set_query(None);
    Ok((url.to_string(), existing))
}

fn build_final_url(
    base_url: &str,
    params: &[KeyValue],
    extra_qs: Option<&str>,
) -> Result<String, String> {
    let mut url = Url::parse(base_url).map_err(|e| format!("Invalid URL: {e}"))?;
    {
        let mut q = url.query_pairs_mut();
        for p in params.iter().filter(|p| p.enabled && !p.key.is_empty()) {
            q.append_pair(&p.key, &p.value);
        }
    }
    let mut out = url.to_string();
    if let Some(qs) = extra_qs {
        if !qs.is_empty() {
            let sep = if out.contains('?') { "&" } else { "?" };
            out.push_str(sep);
            out.push_str(qs);
        }
    }
    Ok(out)
}

fn digest_uri(full_url: &str) -> String {
    if let Ok(u) = Url::parse(full_url) {
        let path = u.path();
        if let Some(q) = u.query() {
            format!("{path}?{q}")
        } else {
            path.to_string()
        }
    } else {
        full_url.to_string()
    }
}

fn encode_form(fields: &[KeyValue]) -> String {
    fields
        .iter()
        .filter(|f| f.enabled && !f.key.is_empty())
        .map(|f| {
            format!(
                "{}={}",
                url::form_urlencoded::byte_serialize(f.key.as_bytes()).collect::<String>(),
                url::form_urlencoded::byte_serialize(f.value.as_bytes()).collect::<String>()
            )
        })
        .collect::<Vec<_>>()
        .join("&")
}

fn has_content_type(headers: &[KeyValue]) -> bool {
    headers.iter().any(|h| h.key.eq_ignore_ascii_case("content-type"))
}

fn looks_like_json(s: &str) -> bool {
    let t = s.trim_start();
    (t.starts_with('{') || t.starts_with('[')) && serde_json::from_str::<serde_json::Value>(s).is_ok()
}

fn prettify_json(s: &str) -> String {
    match serde_json::from_str::<serde_json::Value>(s) {
        Ok(v) => serde_json::to_string_pretty(&v).unwrap_or_else(|_| s.to_string()),
        Err(_) => s.to_string(),
    }
}
