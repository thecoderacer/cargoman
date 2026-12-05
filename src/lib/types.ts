// Types mirroring the Rust `models` module (serde uses snake_case field names).

export interface KeyValue {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
}

export interface Variable {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  is_secret: boolean;
}

export type AuthType =
  | "inherit"
  | "none"
  | "basic"
  | "bearer"
  | "jwt_bearer"
  | "digest"
  | "oauth1"
  | "oauth2";

export interface AuthConfig {
  auth_type: AuthType;
  // Basic
  basic_username: string;
  basic_password: string;
  // Bearer
  bearer_token: string;
  // JWT Bearer
  jwt_add_to: string;
  jwt_algorithm: string;
  jwt_secret: string;
  jwt_secret_base64: boolean;
  jwt_payload: string;
  jwt_header_prefix: string;
  jwt_headers: string;
  // Digest
  digest_username: string;
  digest_password: string;
  digest_realm: string;
  digest_nonce: string;
  digest_algorithm: string;
  digest_qop: string;
  digest_nonce_count: string;
  digest_client_nonce: string;
  digest_opaque: string;
  // OAuth 1.0
  oauth1_add_to: string;
  oauth1_signature_method: string;
  oauth1_consumer_key: string;
  oauth1_consumer_secret: string;
  oauth1_access_token: string;
  oauth1_token_secret: string;
  oauth1_callback: string;
  oauth1_verifier: string;
  oauth1_timestamp: string;
  oauth1_nonce: string;
  oauth1_version: string;
  // OAuth 2.0
  oauth2_access_token: string;
  oauth2_header_prefix: string;
  oauth2_add_to: string;
  oauth2_grant_type: string;
  oauth2_token_url: string;
  oauth2_client_id: string;
  oauth2_client_secret: string;
  oauth2_scope: string;
  oauth2_auth_url: string;
  oauth2_redirect_uri: string;
  oauth2_code: string;
  oauth2_username: string;
  oauth2_password: string;
}

export function defaultAuth(): AuthConfig {
  return {
    auth_type: "none",
    basic_username: "",
    basic_password: "",
    bearer_token: "",
    jwt_add_to: "header",
    jwt_algorithm: "HS256",
    jwt_secret: "",
    jwt_secret_base64: false,
    jwt_payload: '{"sub": "1234567890", "iat": 1516239022}',
    jwt_header_prefix: "Bearer",
    jwt_headers: "",
    digest_username: "",
    digest_password: "",
    digest_realm: "",
    digest_nonce: "",
    digest_algorithm: "MD5",
    digest_qop: "",
    digest_nonce_count: "",
    digest_client_nonce: "",
    digest_opaque: "",
    oauth1_add_to: "header",
    oauth1_signature_method: "HMAC-SHA256",
    oauth1_consumer_key: "",
    oauth1_consumer_secret: "",
    oauth1_access_token: "",
    oauth1_token_secret: "",
    oauth1_callback: "",
    oauth1_verifier: "",
    oauth1_timestamp: "",
    oauth1_nonce: "",
    oauth1_version: "1.0",
    oauth2_access_token: "",
    oauth2_header_prefix: "Bearer",
    oauth2_add_to: "header",
    oauth2_grant_type: "client_credentials",
    oauth2_token_url: "",
    oauth2_client_id: "",
    oauth2_client_secret: "",
    oauth2_scope: "",
    oauth2_auth_url: "",
    oauth2_redirect_uri: "",
    oauth2_code: "",
    oauth2_username: "",
    oauth2_password: "",
  };
}

export type BodyType = "none" | "json" | "form";

export interface RequestBody {
  body_type: BodyType;
  raw: string;
  form_fields: KeyValue[];
}

export interface HttpRequestInput {
  method: string;
  url: string;
  headers: KeyValue[];
  query_params: KeyValue[];
  body: RequestBody;
  auth: AuthConfig;
  environment_id: string | null;
  timeout_ms: number | null;
  verify_ssl: boolean;
}

export interface HttpResponse {
  status_code: number | null;
  status_text: string;
  headers: KeyValue[];
  body: string;
  pretty_body: string;
  size_bytes: number;
  duration_ms: number;
  error: string | null;
  missing_variables: string[];
}

export interface ParsedCurl {
  method: string;
  url: string;
  headers: KeyValue[];
  query_params: KeyValue[];
  body: RequestBody;
  auth: AuthConfig;
  verify_ssl: boolean;
}

export interface Collection {
  id: string;
  name: string;
  description: string;
  auth_json: string;
  created_at: string;
}

export interface Folder {
  id: string;
  collection_id: string;
  parent_folder_id: string | null;
  name: string;
  sort_order: number;
  auth_json: string;
}

export interface RequestItem {
  id: string;
  collection_id: string;
  folder_id: string | null;
  name: string;
  method: string;
  url: string;
  query_params_json: string;
  headers_json: string;
  body_type: string;
  body_content: string;
  auth_json: string;
  sort_order: number;
  updated_at: string;
}

export interface Environment {
  id: string;
  name: string;
  is_global: boolean;
  variables_json: string;
}

export interface HistoryEntry {
  id: string;
  method: string;
  url: string;
  status_code: number | null;
  duration_ms: number;
  request_snapshot_json: string;
  created_at: string;
}

export interface ImportSummary {
  kind: "collection" | "environment";
  name: string;
  folders_count: number;
  requests_count: number;
  variables_count: number;
}

export type TrashItemType = "collection" | "folder" | "request";

export interface TrashEntry {
  id: string;
  item_type: TrashItemType;
  name: string;
  parent_path: string;
  deleted_at: string;
}
