use crate::models::{AuthConfig, KeyValue};
use base64::Engine;
use hmac::{Hmac, Mac};
use md5::Md5;
use sha1::Sha1;
use sha2::{Digest, Sha256};
use std::collections::HashMap;

pub enum AuthAction {
    None,
    Header(String, String),
    QueryString(String),
    Digest,
}

fn b64(data: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(data)
}

fn hmac_sha1(key: &[u8], data: &[u8]) -> Vec<u8> {
    let mut mac = Hmac::<Sha1>::new_from_slice(key).expect("hmac accepts any key length");
    mac.update(data);
    mac.finalize().into_bytes().to_vec()
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Vec<u8> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("hmac accepts any key length");
    mac.update(data);
    mac.finalize().into_bytes().to_vec()
}

fn md5_hex(data: &[u8]) -> String {
    let mut h = Md5::new();
    h.update(data);
    h.finalize().iter().map(|b| format!("{:02x}", b)).collect()
}

fn sha256_hex(data: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(data);
    h.finalize().iter().map(|b| format!("{:02x}", b)).collect()
}

/// RFC 3986 percent-encoding for OAuth1 (unreserved chars left as-is).
fn oauth_percent_encode(s: &str) -> String {
    urlencoding::encode(s).into_owned()
}

/// Sign a JWT payload using the configured algorithm and secret/key.
pub fn sign_jwt(auth: &AuthConfig) -> Result<String, String> {
    let payload: serde_json::Value = serde_json::from_str(&auth.jwt_payload)
        .map_err(|e| format!("Invalid JWT payload: {e}"))?;
    if !payload.is_object() {
        return Err("JWT payload must be a JSON object".to_string());
    }

    let secret: Vec<u8> = if auth.jwt_secret_base64 {
        base64::engine::general_purpose::STANDARD
            .decode(&auth.jwt_secret)
            .map_err(|e| format!("Invalid base64 JWT secret: {e}"))?
    } else {
        auth.jwt_secret.as_bytes().to_vec()
    };

    let mut header = jsonwebtoken::Header::default();
    let key = match auth.jwt_algorithm.to_uppercase().as_str() {
        "HS256" => {
            header.alg = jsonwebtoken::Algorithm::HS256;
            jsonwebtoken::EncodingKey::from_secret(&secret)
        }
        "HS384" => {
            header.alg = jsonwebtoken::Algorithm::HS384;
            jsonwebtoken::EncodingKey::from_secret(&secret)
        }
        "HS512" => {
            header.alg = jsonwebtoken::Algorithm::HS512;
            jsonwebtoken::EncodingKey::from_secret(&secret)
        }
        "RS256" => {
            header.alg = jsonwebtoken::Algorithm::RS256;
            jsonwebtoken::EncodingKey::from_rsa_pem(&secret).map_err(|e| e.to_string())?
        }
        other => return Err(format!("Unsupported JWT algorithm: {other}")),
    };

    if !auth.jwt_headers.trim().is_empty() {
        if let Ok(h) = serde_json::from_str::<serde_json::Value>(&auth.jwt_headers) {
            if let Some(typ) = h.get("typ").and_then(|v| v.as_str()) {
                header.typ = Some(typ.to_string());
            }
            if let Some(kid) = h.get("kid").and_then(|v| v.as_str()) {
                header.kid = Some(kid.to_string());
            }
        }
    }

    jsonwebtoken::encode(&header, &payload, &key).map_err(|e| format!("JWT encoding failed: {e}"))
}

fn oauth1_sign(
    method: &str,
    base_url: &str,
    query_params: &[KeyValue],
    form_fields: &[KeyValue],
    auth: &AuthConfig,
) -> Result<Vec<(String, String)>, String> {
    let timestamp = if auth.oauth1_timestamp.trim().is_empty() {
        chrono::Utc::now().timestamp().to_string()
    } else {
        auth.oauth1_timestamp.clone()
    };
    let nonce = if auth.oauth1_nonce.trim().is_empty() {
        uuid::Uuid::new_v4().simple().to_string()
    } else {
        auth.oauth1_nonce.clone()
    };
    let version = if auth.oauth1_version.trim().is_empty() {
        "1.0".to_string()
    } else {
        auth.oauth1_version.clone()
    };

    let mut params: Vec<(String, String)> = vec![
        ("oauth_consumer_key".into(), auth.oauth1_consumer_key.clone()),
        ("oauth_nonce".into(), nonce),
        (
            "oauth_signature_method".into(),
            auth.oauth1_signature_method.clone(),
        ),
        ("oauth_timestamp".into(), timestamp),
        ("oauth_version".into(), version),
    ];
    if !auth.oauth1_access_token.is_empty() {
        params.push(("oauth_token".into(), auth.oauth1_access_token.clone()));
    }
    if !auth.oauth1_callback.is_empty() {
        params.push(("oauth_callback".into(), auth.oauth1_callback.clone()));
    }
    if !auth.oauth1_verifier.is_empty() {
        params.push(("oauth_verifier".into(), auth.oauth1_verifier.clone()));
    }

    for p in query_params.iter().filter(|p| p.enabled && !p.key.is_empty()) {
        params.push((p.key.clone(), p.value.clone()));
    }
    for f in form_fields.iter().filter(|f| f.enabled && !f.key.is_empty()) {
        params.push((f.key.clone(), f.value.clone()));
    }

    params.sort_by(|a, b| {
        oauth_percent_encode(&a.0)
            .cmp(&oauth_percent_encode(&b.0))
            .then(oauth_percent_encode(&a.1).cmp(&oauth_percent_encode(&b.1)))
    });

    let param_string = params
        .iter()
        .map(|(k, v)| format!("{}={}", oauth_percent_encode(k), oauth_percent_encode(v)))
        .collect::<Vec<_>>()
        .join("&");

    let base = format!(
        "{}&{}&{}",
        method.to_uppercase(),
        oauth_percent_encode(base_url),
        oauth_percent_encode(&param_string)
    );

    let signing_key = format!(
        "{}&{}",
        oauth_percent_encode(&auth.oauth1_consumer_secret),
        oauth_percent_encode(&auth.oauth1_token_secret)
    );

    let signature = match auth.oauth1_signature_method.to_uppercase().as_str() {
        "HMAC-SHA1" => b64(&hmac_sha1(signing_key.as_bytes(), base.as_bytes())),
        "HMAC-SHA256" => b64(&hmac_sha256(signing_key.as_bytes(), base.as_bytes())),
        "PLAINTEXT" => signing_key.clone(),
        other => return Err(format!("Unsupported OAuth1 signature method: {other}")),
    };

    params.push(("oauth_signature".into(), signature));
    Ok(params)
}

fn build_oauth_header(params: &[(String, String)]) -> String {
    let parts: Vec<String> = params
        .iter()
        .map(|(k, v)| format!("{}=\"{}\"", oauth_percent_encode(k), oauth_percent_encode(v)))
        .collect();
    format!("OAuth {}", parts.join(", "))
}

/// Resolve the auth config into a concrete action, computed pre-flight.
pub fn resolve_auth(
    auth: &AuthConfig,
    method: &str,
    base_url: &str,
    query_params: &[KeyValue],
    form_fields: &[KeyValue],
) -> Result<AuthAction, String> {
    match auth.auth_type.as_str() {
        "none" | "" => Ok(AuthAction::None),
        "basic" => {
            let creds = format!("{}:{}", auth.basic_username, auth.basic_password);
            Ok(AuthAction::Header(
                "Authorization".into(),
                format!("Basic {}", b64(creds.as_bytes())),
            ))
        }
        "bearer" => Ok(AuthAction::Header(
            "Authorization".into(),
            format!("Bearer {}", auth.bearer_token),
        )),
        "jwt_bearer" => {
            let token = sign_jwt(auth)?;
            let prefix = if auth.jwt_header_prefix.trim().is_empty() {
                "Bearer".to_string()
            } else {
                auth.jwt_header_prefix.trim().to_string()
            };
            if auth.jwt_add_to == "query" {
                Ok(AuthAction::QueryString(format!(
                    "token={}",
                    oauth_percent_encode(&token)
                )))
            } else {
                Ok(AuthAction::Header(
                    "Authorization".into(),
                    format!("{} {}", prefix, token),
                ))
            }
        }
        "digest" => Ok(AuthAction::Digest),
        "oauth1" => {
            let params = oauth1_sign(method, base_url, query_params, form_fields, auth)?;
            if auth.oauth1_add_to == "query" {
                let qs = params
                    .iter()
                    .map(|(k, v)| format!("{}={}", oauth_percent_encode(k), oauth_percent_encode(v)))
                    .collect::<Vec<_>>()
                    .join("&");
                Ok(AuthAction::QueryString(qs))
            } else {
                Ok(AuthAction::Header(
                    "Authorization".into(),
                    build_oauth_header(&params),
                ))
            }
        }
        "oauth2" => {
            let prefix = if auth.oauth2_header_prefix.trim().is_empty() {
                "Bearer".to_string()
            } else {
                auth.oauth2_header_prefix.trim().to_string()
            };
            if auth.oauth2_add_to == "query" {
                Ok(AuthAction::QueryString(format!(
                    "access_token={}",
                    oauth_percent_encode(&auth.oauth2_access_token)
                )))
            } else {
                Ok(AuthAction::Header(
                    "Authorization".into(),
                    format!("{} {}", prefix, auth.oauth2_access_token),
                ))
            }
        }
        _ => Ok(AuthAction::None), // unknown types silently apply no auth
    }
}

/// Parse a `WWW-Authenticate: Digest ...` challenge header into key/value pairs.
pub fn parse_digest_challenge(header: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let rest = header.strip_prefix("Digest ").unwrap_or(header);
    let bytes = rest.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        while i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b',') {
            i += 1;
        }
        let ks = i;
        while i < bytes.len() && bytes[i] != b'=' {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let key = rest[ks..i].trim().to_string();
        i += 1; // skip '='
        let value = if i < bytes.len() && bytes[i] == b'"' {
            i += 1;
            let vs = i;
            while i < bytes.len() && bytes[i] != b'"' {
                i += 1;
            }
            let v = rest[vs..i].to_string();
            if i < bytes.len() {
                i += 1;
            }
            v
        } else {
            let vs = i;
            while i < bytes.len() && bytes[i] != b',' {
                i += 1;
            }
            rest[vs..i].trim().to_string()
        };
        if !key.is_empty() {
            map.insert(key, value);
        }
    }
    map
}

/// Build the `Authorization: Digest ...` header value from a parsed challenge.
pub fn build_digest_header(
    auth: &AuthConfig,
    method: &str,
    uri: &str,
    challenge: &HashMap<String, String>,
    body: &str,
    cnonce: &str,
    nc: &str,
) -> Result<String, String> {
    let realm = challenge
        .get("realm")
        .cloned()
        .unwrap_or_else(|| auth.digest_realm.clone());
    let nonce = challenge
        .get("nonce")
        .cloned()
        .unwrap_or_else(|| auth.digest_nonce.clone());
    let opaque = challenge
        .get("opaque")
        .cloned()
        .unwrap_or_else(|| auth.digest_opaque.clone());
    let qop = challenge
        .get("qop")
        .cloned()
        .unwrap_or_else(|| auth.digest_qop.clone());
    let algorithm = challenge.get("algorithm").cloned().unwrap_or_else(|| {
        if auth.digest_algorithm.is_empty() {
            "MD5".to_string()
        } else {
            auth.digest_algorithm.clone()
        }
    });

    let hash = |data: &str| -> String {
        match algorithm.to_uppercase().as_str() {
            "SHA-256" | "SHA256" | "SHA-256-SESS" => sha256_hex(data.as_bytes()),
            _ => md5_hex(data.as_bytes()),
        }
    };

    let username = &auth.digest_username;
    let password = &auth.digest_password;
    let ha1 = hash(&format!("{username}:{realm}:{password}"));
    let qop_val = qop.split(',').next().unwrap_or("").trim().to_string();
    let ha2 = if qop_val == "auth-int" {
        hash(&format!("{}:{}:{}", method.to_uppercase(), uri, md5_hex(body.as_bytes())))
    } else {
        hash(&format!("{}:{}", method.to_uppercase(), uri))
    };

    let response = if qop_val.is_empty() {
        hash(&format!("{ha1}:{nonce}:{ha2}"))
    } else {
        hash(&format!("{ha1}:{nonce}:{nc}:{cnonce}:{qop_val}:{ha2}"))
    };

    let mut parts = vec![
        format!("username=\"{username}\""),
        format!("realm=\"{realm}\""),
        format!("nonce=\"{nonce}\""),
        format!("uri=\"{uri}\""),
        format!("response=\"{response}\""),
    ];
    if !opaque.is_empty() {
        parts.push(format!("opaque=\"{opaque}\""));
    }
    if !qop_val.is_empty() {
        parts.push(format!("qop={qop_val}"));
        parts.push(format!("nc={nc}"));
        parts.push(format!("cnonce=\"{cnonce}\""));
    }
    if algorithm.to_uppercase() != "MD5" {
        parts.push(format!("algorithm={algorithm}"));
    }

    Ok(format!("Digest {}", parts.join(", ")))
}
