use crate::models::{AuthConfig, KeyValue, ParsedCurl, RequestBody};

/// Tokenize and parse a raw `curl` command (single-line or multi-line with backslash
/// continuations) into a structured request.
pub fn parse_curl(input: &str) -> ParsedCurl {
    let tokens = match shell_words::split(input) {
        Ok(t) => t,
        Err(_) => return ParsedCurl::default(),
    };

    let mut tokens = tokens.into_iter().peekable();

    // Skip a leading "curl" / "curl.exe" program token.
    if let Some(first) = tokens.peek() {
        if first == "curl" || first == "curl.exe" {
            tokens.next();
        }
    }

    let mut method: Option<String> = None;
    let mut url: Option<String> = None;
    let mut headers: Vec<KeyValue> = Vec::new();
    let mut data_parts: Vec<String> = Vec::new();
    let mut query_params: Vec<KeyValue> = Vec::new();
    let mut auth = AuthConfig {
        auth_type: "none".into(),
        ..Default::default()
    };
    let mut verify_ssl = true;
    let mut get_mode = false;
    let mut cookies: Vec<String> = Vec::new();

    while let Some(tok) = tokens.next() {
        match tok.as_str() {
            "-X" | "--request" => {
                if let Some(v) = tokens.next() {
                    method = Some(v);
                }
            }
            "-H" | "--header" => {
                if let Some(v) = tokens.next() {
                    headers.push(parse_header(&v));
                }
            }
            "-A" | "--user-agent" => {
                if let Some(v) = tokens.next() {
                    headers.push(kv("User-Agent", v));
                }
            }
            "-e" | "--referer" => {
                if let Some(v) = tokens.next() {
                    headers.push(kv("Referer", v));
                }
            }
            "-d" | "--data" | "--data-raw" | "--data-binary" | "--data-urlencode" => {
                if let Some(v) = tokens.next() {
                    data_parts.push(v);
                }
            }
            "-u" | "--user" => {
                if let Some(v) = tokens.next() {
                    apply_basic_auth(&mut auth, &v);
                }
            }
            "-b" | "--cookie" => {
                if let Some(v) = tokens.next() {
                    cookies.push(v);
                }
            }
            "--oauth2-bearer" => {
                if let Some(v) = tokens.next() {
                    auth.auth_type = "bearer".into();
                    auth.bearer_token = v;
                }
            }
            "--url" => {
                if let Some(v) = tokens.next() {
                    url = Some(v);
                }
            }
            "-G" | "--get" => get_mode = true,
            "-I" | "--head" => method = Some("HEAD".into()),
            "-k" | "--insecure" => verify_ssl = false,
            _ => {
                if tok.starts_with('-') {
                    // Unknown flag; skip it (and a following value token for value flags).
                    continue;
                }
                if url.is_none() {
                    url = Some(tok);
                }
            }
        }
    }

    // Merge cookies into a single Cookie header.
    if !cookies.is_empty() {
        headers.push(kv("Cookie", cookies.join("; ")));
    }

    // Extract `Authorization: Bearer ...` into the auth state.
    let mut remove_idx = None;
    for (i, h) in headers.iter().enumerate() {
        if h.key.eq_ignore_ascii_case("authorization") {
            let mut parts = h.value.splitn(2, ' ');
            let scheme = parts.next().unwrap_or("");
            let token = parts.next().unwrap_or("").trim();
            if scheme.eq_ignore_ascii_case("bearer") {
                auth.auth_type = "bearer".into();
                auth.bearer_token = token.to_string();
                remove_idx = Some(i);
            }
            break;
        }
    }
    if let Some(i) = remove_idx {
        headers.remove(i);
    }

    // Default method: explicit, else POST when data present, else GET.
    let method = method.unwrap_or_else(|| {
        if !data_parts.is_empty() && !get_mode {
            "POST".into()
        } else {
            "GET".into()
        }
    });

    // Build body. In get mode, `-d` data moves into the query string.
    let joined_data = data_parts.join("&");
    let body = if get_mode {
        query_params.extend(parse_qs(&joined_data));
        RequestBody {
            body_type: "none".into(),
            ..Default::default()
        }
    } else if joined_data.is_empty() {
        RequestBody {
            body_type: "none".into(),
            ..Default::default()
        }
    } else {
        classify_data(&joined_data)
    };

    // Split the URL into base + query params.
    if let Some(u) = url {
        let (base, qs) = match u.find('?') {
            Some(idx) => (u[..idx].to_string(), u[idx + 1..].to_string()),
            None => (u, String::new()),
        };
        query_params.extend(parse_qs(&qs));
        url = Some(base);
    }

    ParsedCurl {
        method,
        url: url.unwrap_or_default(),
        headers,
        query_params,
        body,
        auth,
        verify_ssl,
    }
}

fn kv(key: &str, value: String) -> KeyValue {
    KeyValue {
        key: key.to_string(),
        value,
        enabled: true,
        id: String::new(),
    }
}

fn parse_header(s: &str) -> KeyValue {
    match s.find(':') {
        Some(idx) => KeyValue {
            key: s[..idx].trim().to_string(),
            value: s[idx + 1..].trim().to_string(),
            enabled: true,
            id: String::new(),
        },
        None => kv(s.trim(), String::new()),
    }
}

fn apply_basic_auth(auth: &mut AuthConfig, value: &str) {
    let (user, pass) = match value.find(':') {
        Some(idx) => (&value[..idx], &value[idx + 1..]),
        None => (value, ""),
    };
    auth.auth_type = "basic".into();
    auth.basic_username = user.to_string();
    auth.basic_password = pass.to_string();
}

fn classify_data(data: &str) -> RequestBody {
    let trimmed = data.trim_start();
    let looks_json = (trimmed.starts_with('{') || trimmed.starts_with('['))
        && serde_json::from_str::<serde_json::Value>(data).is_ok();
    if looks_json {
        RequestBody {
            body_type: "json".into(),
            raw: data.to_string(),
            ..Default::default()
        }
    } else {
        RequestBody {
            body_type: "form".into(),
            form_fields: parse_qs(data),
            ..Default::default()
        }
    }
}

pub(crate) fn parse_qs(qs: &str) -> Vec<KeyValue> {
    let mut out = Vec::new();
    if qs.is_empty() {
        return out;
    }
    for part in qs.split('&') {
        if part.is_empty() {
            continue;
        }
        let (k, v) = match part.find('=') {
            Some(idx) => (&part[..idx], &part[idx + 1..]),
            None => (part, ""),
        };
        out.push(kv(&percent_decode(k), percent_decode(v)));
    }
    out
}

pub(crate) fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            let h = hex_val(b[i + 1]);
            let l = hex_val(b[i + 2]);
            if let (Some(h), Some(l)) = (h, l) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        if b[i] == b'+' {
            out.push(b' ');
        } else {
            out.push(b[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(c: u8) -> Option<u8> {
    match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        b'A'..=b'F' => Some(c - b'A' + 10),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_simple_get() {
        let p = parse_curl("curl https://example.com/api");
        assert_eq!(p.method, "GET");
        assert_eq!(p.url, "https://example.com/api");
        assert!(p.headers.is_empty());
    }

    #[test]
    fn parses_post_json() {
        let p = parse_curl(
            "curl -X POST -H 'Content-Type: application/json' -d '{\"a\":1}' https://example.com",
        );
        assert_eq!(p.method, "POST");
        assert_eq!(p.url, "https://example.com");
        assert_eq!(p.body.body_type, "json");
        assert_eq!(p.body.raw, "{\"a\":1}");
        assert_eq!(p.headers.len(), 1);
    }

    #[test]
    fn extracts_bearer_auth() {
        let p = parse_curl("curl -H 'Authorization: Bearer tok123' https://example.com");
        assert_eq!(p.auth.auth_type, "bearer");
        assert_eq!(p.auth.bearer_token, "tok123");
        assert!(p.headers.is_empty());
    }

    #[test]
    fn extracts_basic_auth() {
        let p = parse_curl("curl -u user:pass https://example.com");
        assert_eq!(p.auth.auth_type, "basic");
        assert_eq!(p.auth.basic_username, "user");
        assert_eq!(p.auth.basic_password, "pass");
    }

    #[test]
    fn extracts_query_params() {
        let p = parse_curl("curl 'https://example.com?foo=bar&x=1'");
        assert_eq!(p.url, "https://example.com");
        assert_eq!(p.query_params.len(), 2);
        assert_eq!(p.query_params[0].key, "foo");
        assert_eq!(p.query_params[0].value, "bar");
    }

    #[test]
    fn get_mode_moves_data_to_query() {
        let p = parse_curl("curl -G -d 'a=1' -d 'b=2' https://example.com");
        assert_eq!(p.method, "GET");
        assert_eq!(p.query_params.len(), 2);
        assert_eq!(p.body.body_type, "none");
    }

    #[test]
    fn handles_multiline_backslashes() {
        let p = parse_curl(
            "curl https://example.com \\\n  -H 'Accept: application/json' \\\n  -X GET",
        );
        assert_eq!(p.method, "GET");
        assert_eq!(p.headers.len(), 1);
        assert_eq!(p.headers[0].key, "Accept");
    }
}
