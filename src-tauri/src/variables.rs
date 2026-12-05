use crate::models::Variable;
use std::collections::HashMap;

const MAX_DEPTH: usize = 30;

// Sentinel markers for escaped literal braces (must never appear in real data).
const ESC_OPEN: &str = "\u{0}O\u{0}";
const ESC_CLOSE: &str = "\u{0}C\u{0}";

/// Merge global variables with environment variables (environment wins on key collision).
/// Only enabled variables with a non-empty key are included.
pub fn build_variable_map(global: &[Variable], environment: &[Variable]) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for v in global.iter().chain(environment.iter()) {
        if v.enabled && !v.key.is_empty() {
            map.insert(v.key.clone(), v.value.clone());
        }
    }
    map
}

/// Recursively resolve `{{name}}` placeholders in `input` using `vars`.
///
/// - Unlimited nesting is supported up to `MAX_DEPTH`.
/// - `\{{` / `\}}` escape a literal `{{` / `}}`.
/// - Missing or circular references are reported as `Err(missing)`.
pub fn resolve_template(input: &str, vars: &HashMap<String, String>) -> Result<String, Vec<String>> {
    let escaped = input.replace("\\{{", ESC_OPEN).replace("\\}}", ESC_CLOSE);
    let mut output = escaped;
    let mut missing: Vec<String> = Vec::new();

    for _ in 0..MAX_DEPTH {
        let (next, changed, miss) = substitute_once(&output, vars);
        for m in miss {
            if !missing.iter().any(|x| x == &m) {
                missing.push(m);
            }
        }
        output = next;
        if !changed {
            break;
        }
    }

    // Anything still containing a placeholder is missing or circular.
    for name in remaining_placeholders(&output) {
        if !missing.iter().any(|x| x == &name) {
            missing.push(name);
        }
    }

    let output = output.replace(ESC_OPEN, "{{").replace(ESC_CLOSE, "}}");

    if missing.is_empty() {
        Ok(output)
    } else {
        Err(missing)
    }
}

fn remaining_placeholders(input: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut i = 0;
    while i < input.len() {
        if input[i..].starts_with("{{") {
            if let Some(rel) = input[i + 2..].find("}}") {
                let name = input[i + 2..i + 2 + rel].trim().to_string();
                if !name.is_empty() {
                    names.push(name);
                }
                i += 2 + rel + 2;
            } else {
                break;
            }
        } else {
            let ch = input[i..].chars().next().unwrap();
            i += ch.len_utf8();
        }
    }
    names
}

/// A single substitution pass. Returns (new_string, changed, missing_names).
fn substitute_once(input: &str, vars: &HashMap<String, String>) -> (String, bool, Vec<String>) {
    let mut out = String::with_capacity(input.len());
    let mut changed = false;
    let mut missing: Vec<String> = Vec::new();
    let mut i = 0;

    while i < input.len() {
        if input[i..].starts_with("{{") {
            if let Some(rel) = input[i + 2..].find("}}") {
                let name = input[i + 2..i + 2 + rel].trim();
                let span = i + 2 + rel + 2;
                if name.is_empty() {
                    out.push_str("{{}}");
                    i = span;
                } else if let Some(val) = vars.get(name) {
                    out.push_str(val);
                    changed = true;
                    i = span;
                } else {
                    if !missing.iter().any(|m| m == name) {
                        missing.push(name.to_string());
                    }
                    out.push_str(&input[i..span]);
                    i = span;
                }
            } else {
                out.push_str(&input[i..]);
                break;
            }
        } else {
            let ch = input[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        }
    }

    (out, changed, missing)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn map(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    #[test]
    fn resolves_simple_placeholder() {
        let vars = map(&[("name", "world")]);
        assert_eq!(resolve_template("hello {{name}}", &vars).unwrap(), "hello world");
    }

    #[test]
    fn resolves_nested_placeholders() {
        let vars = map(&[("a", "hello {{b}}"), ("b", "world")]);
        assert_eq!(resolve_template("{{a}}!", &vars).unwrap(), "hello world!");
    }

    #[test]
    fn reports_missing_variable() {
        let vars = map(&[("a", "1")]);
        let err = resolve_template("{{a}} {{x}}", &vars).unwrap_err();
        assert_eq!(err, vec!["x".to_string()]);
    }

    #[test]
    fn detects_circular_reference() {
        let vars = map(&[("a", "{{b}}"), ("b", "{{a}}")]);
        let err = resolve_template("{{a}}", &vars).unwrap_err();
        assert!(!err.is_empty());
    }

    #[test]
    fn escapes_literal_braces() {
        let vars = map(&[("a", "1")]);
        assert_eq!(resolve_template("\\{{a}} {{a}}", &vars).unwrap(), "{{a}} 1");
    }

    #[test]
    fn leaves_plain_text_untouched() {
        let vars = map(&[]);
        assert_eq!(resolve_template("no vars here", &vars).unwrap(), "no vars here");
    }

    #[test]
    fn environment_overrides_global() {
        let global = vec![Variable {
            key: "k".into(),
            value: "g".into(),
            enabled: true,
            ..Default::default()
        }];
        let env = vec![Variable {
            key: "k".into(),
            value: "e".into(),
            enabled: true,
            ..Default::default()
        }];
        let m = build_variable_map(&global, &env);
        assert_eq!(m.get("k").unwrap(), "e");
    }

    #[test]
    fn skips_disabled_variables() {
        let global = vec![Variable {
            key: "k".into(),
            value: "v".into(),
            enabled: false,
            ..Default::default()
        }];
        let m = build_variable_map(&global, &[]);
        assert!(!m.contains_key("k"));
    }
}
