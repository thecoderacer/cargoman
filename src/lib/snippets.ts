import { resolvePreview } from "./variables";
import type { AuthConfig, HttpRequestInput, KeyValue, RequestBody } from "./types";

export const SNIPPET_LANGUAGES: { value: string; label: string }[] = [
  { value: "curl", label: "cURL" },
  { value: "js-fetch", label: "JavaScript — fetch" },
  { value: "node-axios", label: "Node.js — Axios" },
  { value: "php-guzzle", label: "PHP — Guzzle" },
  { value: "php-curl", label: "PHP — cURL" },
  { value: "python", label: "Python — requests" },
  { value: "go", label: "Go — net/http" },
  { value: "rust", label: "Rust — reqwest" },
];

function escSingle(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/'/g, "'\\''");
}

function escDouble(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function b64(s: string): string {
  try {
    return btoa(unescape(encodeURIComponent(s)));
  } catch {
    return btoa(s);
  }
}

interface Prepared {
  method: string;
  url: string;
  headers: KeyValue[];
  body: RequestBody;
  auth: AuthConfig;
  formString: string;
  jsonString: string;
}

function prepare(input: HttpRequestInput, vars: Record<string, string>, resolve: boolean): Prepared {
  const R = (s: string) => (resolve ? resolvePreview(s, vars) : s);

  const method = R(input.method).toUpperCase();
  const baseUrl = R(input.url);
  const params = input.query_params
    .filter((p) => p.enabled && p.key)
    .map((p) => ({ key: R(p.key), value: R(p.value) }));

  let url = baseUrl;
  if (params.length) {
    const sep = url.includes("?") ? "&" : "?";
    url +=
      sep +
      params
        .map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value)}`)
        .join("&");
  }

  const headers = input.headers
    .filter((h) => h.enabled && h.key)
    .map((h) => ({ ...h, key: R(h.key), value: R(h.value) }));

  const body: RequestBody = { ...input.body };
  if (body.body_type === "json") body.raw = R(body.raw);
  if (body.body_type === "form") {
    body.form_fields = body.form_fields
      .filter((f) => f.enabled && f.key)
      .map((f) => ({ ...f, key: R(f.key), value: R(f.value) }));
  }

  const auth: AuthConfig = { ...input.auth };
  auth.basic_username = R(auth.basic_username);
  auth.basic_password = R(auth.basic_password);
  auth.bearer_token = R(auth.bearer_token);
  auth.oauth2_access_token = R(auth.oauth2_access_token);
  auth.oauth2_header_prefix = R(auth.oauth2_header_prefix);

  const formString = body.form_fields
    .map(
      (f) =>
        `${encodeURIComponent(f.key)}=${encodeURIComponent(f.value)}`,
    )
    .join("&");

  return {
    method,
    url,
    headers,
    body,
    auth,
    formString,
    jsonString: body.raw,
  };
}

function authHeader(auth: AuthConfig): { name: string; value: string } | null {
  switch (auth.auth_type) {
    case "basic":
      return {
        name: "Authorization",
        value: `Basic ${b64(`${auth.basic_username}:${auth.basic_password}`)}`,
      };
    case "bearer":
      return { name: "Authorization", value: `Bearer ${auth.bearer_token}` };
    case "oauth2":
      if (auth.oauth2_add_to === "query") return null;
      return {
        name: "Authorization",
        value: `${auth.oauth2_header_prefix || "Bearer"} ${auth.oauth2_access_token}`,
      };
    default:
      return null;
  }
}

function effectiveHeaders(p: Prepared): KeyValue[] {
  const out: KeyValue[] = [];
  const ah = authHeader(p.auth);
  if (ah) {
    if (!out.some((h) => h.key.toLowerCase() === "authorization")) {
      out.push({ key: ah.name, value: ah.value, enabled: true, id: "" });
    }
  }
  for (const h of p.headers) {
    if (!out.some((x) => x.key.toLowerCase() === h.key.toLowerCase())) out.push(h);
  }
  return out;
}

function bodyContentType(p: Prepared): string | null {
  if (p.body.body_type === "json") return "application/json";
  if (p.body.body_type === "form") return "application/x-www-form-urlencoded";
  return null;
}

function genCurl(p: Prepared): string {
  const lines: string[] = [`curl '${escSingle(p.url)}'`];
  lines.push(`  --request ${p.method}`);
  const headers = effectiveHeaders(p);
  const ct = bodyContentType(p);
  if (ct && !headers.some((h) => h.key.toLowerCase() === "content-type")) {
    headers.push({ key: "Content-Type", value: ct, enabled: true, id: "" });
  }
  for (const h of headers) {
    lines.push(`  --header '${escSingle(`${h.key}: ${h.value}`)}'`);
  }
  if (p.body.body_type === "json") {
    lines.push(`  --data '${escSingle(p.jsonString)}'`);
  } else if (p.body.body_type === "form") {
    lines.push(`  --data '${escSingle(p.formString)}'`);
  }
  return lines.join(" \\\n");
}

function genJsFetch(p: Prepared): string {
  const headers = effectiveHeaders(p);
  const ct = bodyContentType(p);
  if (ct && !headers.some((h) => h.key.toLowerCase() === "content-type")) {
    headers.push({ key: "Content-Type", value: ct, enabled: true, id: "" });
  }
  const headerObj = headers
    .map((h) => `    "${escDouble(h.key)}": "${escDouble(h.value)}"`)
    .join(",\n");
  const bodyLine = p.body.body_type === "json"
    ? `  body: JSON.stringify(${p.jsonString.trim() || "{}"}),`
    : p.body.body_type === "form"
      ? `  body: "${escDouble(p.formString)}",`
      : "";
  return [
    `fetch("${escDouble(p.url)}", {`,
    `  method: "${p.method}",`,
    `  headers: {`,
    headerObj,
    `  },`,
    bodyLine,
    `});`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

function genAxios(p: Prepared): string {
  const headers = effectiveHeaders(p);
  const ct = bodyContentType(p);
  if (ct && !headers.some((h) => h.key.toLowerCase() === "content-type")) {
    headers.push({ key: "Content-Type", value: ct, enabled: true, id: "" });
  }
  const headerObj = headers
    .map((h) => `    "${escDouble(h.key)}": "${escDouble(h.value)}"`)
    .join(",\n");
  const dataLine = p.body.body_type === "json"
    ? `  data: ${p.jsonString.trim() || "{}"},`
    : p.body.body_type === "form"
      ? `  data: "${escDouble(p.formString)}",`
      : "";
  return [
    `import axios from "axios";`,
    ``,
    `axios.request({`,
    `  method: "${p.method.toLowerCase()}",`,
    `  url: "${escDouble(p.url)}",`,
    `  headers: {`,
    headerObj,
    `  },`,
    dataLine,
    `});`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

function genPhpGuzzle(p: Prepared): string {
  const headers = effectiveHeaders(p);
  const ct = bodyContentType(p);
  if (ct && !headers.some((h) => h.key.toLowerCase() === "content-type")) {
    headers.push({ key: "Content-Type", value: ct, enabled: true, id: "" });
  }
  const headerArr = headers
    .map((h) => `        "${escDouble(h.key)}" => "${escDouble(h.value)}"`)
    .join(",\n");
  const bodyOpt = p.body.body_type === "json"
    ? `        "json" => ${p.jsonString.trim() || "[]"}`
    : p.body.body_type === "form"
      ? `        "body" => "${escDouble(p.formString)}"`
      : "";
  return [
    `$client = new \\GuzzleHttp\\Client();`,
    ``,
    `$response = $client->request("${p.method}", "${escDouble(p.url)}", [`,
    `    "headers" => [`,
    headerArr,
    `    ],`,
    bodyOpt ? `${bodyOpt}` : ``,
    `]);`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

function genPhpCurl(p: Prepared): string {
  const headers = effectiveHeaders(p);
  const ct = bodyContentType(p);
  if (ct && !headers.some((h) => h.key.toLowerCase() === "content-type")) {
    headers.push({ key: "Content-Type", value: ct, enabled: true, id: "" });
  }
  const headerLines = headers
    .map((h) => `curl_setopt($ch, CURLOPT_HTTPHEADER, ["${escDouble(h.key)}: ${escDouble(h.value)}"]);`)
    .join("\n");
  const bodyLine = p.body.body_type === "json"
    ? `curl_setopt($ch, CURLOPT_POSTFIELDS, ${JSON.stringify(p.jsonString)});`
    : p.body.body_type === "form"
      ? `curl_setopt($ch, CURLOPT_POSTFIELDS, "${escDouble(p.formString)}");`
      : "";
  return [
    `$ch = curl_init();`,
    ``,
    `curl_setopt($ch, CURLOPT_URL, "${escDouble(p.url)}");`,
    `curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);`,
    `curl_setopt($ch, CURLOPT_CUSTOMREQUEST, "${p.method}");`,
    headerLines,
    bodyLine,
    ``,
    `$response = curl_exec($ch);`,
    `curl_close($ch);`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

function genPython(p: Prepared): string {
  const headers = effectiveHeaders(p);
  const ct = bodyContentType(p);
  if (ct && !headers.some((h) => h.key.toLowerCase() === "content-type")) {
    headers.push({ key: "Content-Type", value: ct, enabled: true, id: "" });
  }
  const headerObj = headers
    .map((h) => `    "${escDouble(h.key)}": "${escDouble(h.value)}"`)
    .join(",\n");
  const bodyKw = p.body.body_type === "json"
    ? `    json=${p.jsonString.trim() || "{}"}`
    : p.body.body_type === "form"
      ? `    data="${escDouble(p.formString)}"`
      : "";
  return [
    `import requests`,
    ``,
    `response = requests.request(`,
    `    "${p.method}",`,
    `    "${escDouble(p.url)}",`,
    `    headers={`,
    headerObj,
    `    },`,
    bodyKw ? `${bodyKw}` : ``,
    `)`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

function genGo(p: Prepared): string {
  const headers = effectiveHeaders(p);
  const ct = bodyContentType(p);
  if (ct && !headers.some((h) => h.key.toLowerCase() === "content-type")) {
    headers.push({ key: "Content-Type", value: ct, enabled: true, id: "" });
  }
  const bodyStr = p.body.body_type === "json"
    ? p.jsonString
    : p.body.body_type === "form"
      ? p.formString
      : "";
  const headerLines = headers
    .map((h) => `\treq.Header.Set("${escDouble(h.key)}", "${escDouble(h.value)}")`)
    .join("\n");
  const bodyLine = bodyStr
    ? `\tpayload := strings.NewReader(${JSON.stringify(bodyStr)})`
    : `\tvar payload io.Reader`;
  const bodyArg = bodyStr ? "payload" : "nil";
  return [
    `package main`,
    ``,
    `import (`,
    `\t"io"`,
    `\t"net/http"`,
    `\t"strings"`,
    `)`,
    ``,
    `func main() {`,
    bodyLine,
    ``,
    `\treq, _ := http.NewRequest("${p.method}", "${escDouble(p.url)}", ${bodyArg})`,
    headerLines,
    ``,
    `\tres, _ := http.DefaultClient.Do(req)`,
    `\tdefer res.Body.Close()`,
    `}`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

function genRust(p: Prepared): string {
  const headers = effectiveHeaders(p);
  const ct = bodyContentType(p);
  if (ct && !headers.some((h) => h.key.toLowerCase() === "content-type")) {
    headers.push({ key: "Content-Type", value: ct, enabled: true, id: "" });
  }
  const bodyStr = p.body.body_type === "json"
    ? p.jsonString
    : p.body.body_type === "form"
      ? p.formString
      : "";
  const headerLines = headers
    .map((h) => `    .header("${escDouble(h.key)}", "${escDouble(h.value)}")`)
    .join("\n");
  const bodyLine = p.body.body_type === "json"
    ? `    .body(${JSON.stringify(bodyStr)})`
    : bodyStr
      ? `    .body(${JSON.stringify(bodyStr)})`
      : "";
  return [
    `use reqwest::Client;`,
    ``,
    `let client = Client::new();`,
    `let res = client.request(reqwest::Method::${p.method}, "${escDouble(p.url)}")`,
    headerLines,
    bodyLine,
    `    .send().await?;`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

export function generateSnippet(
  language: string,
  input: HttpRequestInput,
  vars: Record<string, string>,
  resolve: boolean,
): string {
  const p = prepare(input, vars, resolve);
  switch (language) {
    case "curl":
      return genCurl(p);
    case "js-fetch":
      return genJsFetch(p);
    case "node-axios":
      return genAxios(p);
    case "php-guzzle":
      return genPhpGuzzle(p);
    case "php-curl":
      return genPhpCurl(p);
    case "python":
      return genPython(p);
    case "go":
      return genGo(p);
    case "rust":
      return genRust(p);
    default:
      return genCurl(p);
  }
}
