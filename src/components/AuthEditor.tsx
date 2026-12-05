import { useState } from "react";
import { ChevronDown, ChevronRight, Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/tauri";
import { useData } from "@/store/data";
import type { AuthConfig, AuthType } from "@/lib/types";

const AUTH_TYPES: { value: AuthType; label: string }[] = [
  { value: "inherit", label: "Inherit auth from parent" },
  { value: "none", label: "No Auth" },
  { value: "basic", label: "Basic Auth" },
  { value: "bearer", label: "Bearer Token" },
  { value: "jwt_bearer", label: "JWT Bearer" },
  { value: "digest", label: "Digest Auth" },
  { value: "oauth1", label: "OAuth 1.0" },
  { value: "oauth2", label: "OAuth 2.0" },
];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

function SecretField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        value={value}
        type={show ? "text" : "password"}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-8 pr-8 font-mono text-xs"
      />
      <button
        type="button"
        onClick={() => setShow(!show)}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
      >
        {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}

function Collapsible({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded border border-border">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-1 rounded px-2 py-1.5 text-xs text-muted-foreground hover:bg-elevated"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
        {title}
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t border-border p-2">{children}</div>
      )}
    </div>
  );
}

export function AuthEditor({
  auth,
  onChange,
  parentAuth,
  parentLabel,
}: {
  auth: AuthConfig;
  onChange: (a: AuthConfig) => void;
  parentAuth?: AuthConfig | null;
  parentLabel?: string;
}) {
  const up = (patch: Partial<AuthConfig>) => onChange({ ...auth, ...patch });
  const activeEnvironmentId = useData((s) => s.activeEnvironmentId);

  const [fetching, setFetching] = useState(false);
  const getToken = async () => {
    setFetching(true);
    try {
      const res = (await api.fetchOauth2Token(auth, activeEnvironmentId)) as {
        access_token?: string;
      };
      if (res.access_token) {
        up({ oauth2_access_token: res.access_token });
        toast.success("Access token fetched");
      } else {
        toast.error("No access_token in response");
      }
    } catch (e) {
      toast.error(String(e));
    } finally {
      setFetching(false);
    }
  };

  const form = () => {
    switch (auth.auth_type) {
      case "inherit":
        return (
          <div className="flex flex-col gap-2">
            {parentAuth && parentAuth.auth_type && parentAuth.auth_type !== "none" ? (
              <p className="text-xs text-foreground">
                Inheriting <span className="font-medium">{parentAuth.auth_type}</span> from{" "}
                {parentLabel ?? "parent"}.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">No parent auth configured.</p>
            )}
            <p className="text-[11px] text-muted-foreground">
              To edit the parent&apos;s auth, right-click the collection or folder and choose
              &ldquo;Edit Auth&rdquo;.
            </p>
          </div>
        );

      case "none":
        return (
          <div className="flex flex-col items-center justify-center gap-1 py-10 text-center">
            <p className="text-sm font-medium">No Auth</p>
            <p className="text-xs text-muted-foreground">
              This request does not use any authorization.
            </p>
          </div>
        );

      case "basic":
        return (
          <div className="flex flex-col gap-3">
            <Field label="Username">
              <Input
                value={auth.basic_username}
                onChange={(e) => up({ basic_username: e.target.value })}
                className="h-8 font-mono text-xs"
              />
            </Field>
            <Field label="Password">
              <SecretField
                value={auth.basic_password}
                onChange={(v) => up({ basic_password: v })}
              />
            </Field>
          </div>
        );

      case "bearer":
        return (
          <div className="flex flex-col gap-3">
            <Field label="Token">
              <SecretField
                value={auth.bearer_token}
                onChange={(v) => up({ bearer_token: v })}
              />
            </Field>
            <p className="font-mono text-[11px] text-muted-foreground">
              Header: <span className="text-syntax-key">Authorization: Bearer ••••••••</span>
            </p>
          </div>
        );

      case "jwt_bearer":
        return (
          <div className="flex flex-col gap-3">
            <Field label="Add JWT token to">
              <Select value={auth.jwt_add_to} onValueChange={(v) => up({ jwt_add_to: v })}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="header">Request Header</SelectItem>
                  <SelectItem value="query">Query Param</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Algorithm">
              <Select value={auth.jwt_algorithm} onValueChange={(v) => up({ jwt_algorithm: v })}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="HS256">HS256</SelectItem>
                  <SelectItem value="HS384">HS384</SelectItem>
                  <SelectItem value="HS512">HS512</SelectItem>
                  <SelectItem value="RS256">RS256</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Secret">
              <SecretField value={auth.jwt_secret} onChange={(v) => up({ jwt_secret: v })} />
            </Field>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={auth.jwt_secret_base64}
                onCheckedChange={(c) => up({ jwt_secret_base64: !!c })}
              />
              Secret is Base64 encoded
            </label>
            <Field label="Payload">
              <Textarea
                value={auth.jwt_payload}
                onChange={(e) => up({ jwt_payload: e.target.value })}
                className="min-h-[100px] font-mono text-xs"
                spellCheck={false}
              />
            </Field>
            <Collapsible title="Advanced Configuration">
              <Field label="Request Header Prefix">
                <Input
                  value={auth.jwt_header_prefix}
                  onChange={(e) => up({ jwt_header_prefix: e.target.value })}
                  className="h-8 font-mono text-xs"
                />
              </Field>
              <Field label="JWT Headers (JSON)">
                <Textarea
                  value={auth.jwt_headers}
                  onChange={(e) => up({ jwt_headers: e.target.value })}
                  placeholder='{"kid": "key-id"}'
                  className="min-h-[60px] font-mono text-xs"
                  spellCheck={false}
                />
              </Field>
            </Collapsible>
          </div>
        );

      case "digest":
        return (
          <div className="flex flex-col gap-3">
            <Field label="Username">
              <Input
                value={auth.digest_username}
                onChange={(e) => up({ digest_username: e.target.value })}
                className="h-8 font-mono text-xs"
              />
            </Field>
            <Field label="Password">
              <SecretField
                value={auth.digest_password}
                onChange={(v) => up({ digest_password: v })}
              />
            </Field>
            <Collapsible title="Advanced Configuration">
              <Field label="Realm">
                <Input value={auth.digest_realm} onChange={(e) => up({ digest_realm: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Nonce">
                <Input value={auth.digest_nonce} onChange={(e) => up({ digest_nonce: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Algorithm">
                <Select value={auth.digest_algorithm} onValueChange={(v) => up({ digest_algorithm: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MD5">MD5</SelectItem>
                    <SelectItem value="SHA-256">SHA-256</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="qop">
                <Input value={auth.digest_qop} onChange={(e) => up({ digest_qop: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Nonce Count">
                <Input value={auth.digest_nonce_count} onChange={(e) => up({ digest_nonce_count: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Client Nonce">
                <Input value={auth.digest_client_nonce} onChange={(e) => up({ digest_client_nonce: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Opaque">
                <Input value={auth.digest_opaque} onChange={(e) => up({ digest_opaque: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
            </Collapsible>
          </div>
        );

      case "oauth1":
        return (
          <div className="flex flex-col gap-3">
            <Field label="Add authorization data to">
              <Select value={auth.oauth1_add_to} onValueChange={(v) => up({ oauth1_add_to: v })}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="header">Request Headers</SelectItem>
                  <SelectItem value="query">Request URL</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Signature Method">
              <Select value={auth.oauth1_signature_method} onValueChange={(v) => up({ oauth1_signature_method: v })}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="HMAC-SHA256">HMAC-SHA256</SelectItem>
                  <SelectItem value="HMAC-SHA1">HMAC-SHA1</SelectItem>
                  <SelectItem value="PLAINTEXT">PLAINTEXT</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Consumer Key">
              <Input value={auth.oauth1_consumer_key} onChange={(e) => up({ oauth1_consumer_key: e.target.value })} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Consumer Secret">
              <SecretField value={auth.oauth1_consumer_secret} onChange={(v) => up({ oauth1_consumer_secret: v })} />
            </Field>
            <Field label="Access Token">
              <Input value={auth.oauth1_access_token} onChange={(e) => up({ oauth1_access_token: e.target.value })} className="h-8 font-mono text-xs" />
            </Field>
            <Field label="Token Secret">
              <SecretField value={auth.oauth1_token_secret} onChange={(v) => up({ oauth1_token_secret: v })} />
            </Field>
            <Collapsible title="Advanced">
              <Field label="Callback URL">
                <Input value={auth.oauth1_callback} onChange={(e) => up({ oauth1_callback: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Verifier">
                <Input value={auth.oauth1_verifier} onChange={(e) => up({ oauth1_verifier: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Timestamp">
                <Input value={auth.oauth1_timestamp} onChange={(e) => up({ oauth1_timestamp: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Nonce">
                <Input value={auth.oauth1_nonce} onChange={(e) => up({ oauth1_nonce: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Version">
                <Input value={auth.oauth1_version} onChange={(e) => up({ oauth1_version: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
            </Collapsible>
          </div>
        );

      case "oauth2":
        return (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Current Token
              </p>
              <Field label="Access Token">
                <SecretField value={auth.oauth2_access_token} onChange={(v) => up({ oauth2_access_token: v })} />
              </Field>
              <Field label="Header Prefix">
                <Input value={auth.oauth2_header_prefix} onChange={(e) => up({ oauth2_header_prefix: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Add authorization data to">
                <Select value={auth.oauth2_add_to} onValueChange={(v) => up({ oauth2_add_to: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="header">Request Headers</SelectItem>
                    <SelectItem value="query">Request URL</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div className="flex flex-col gap-3 border-t border-border pt-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Configure New Token
              </p>
              <Field label="Grant Type">
                <Select value={auth.oauth2_grant_type} onValueChange={(v) => up({ oauth2_grant_type: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="client_credentials">Client Credentials</SelectItem>
                    <SelectItem value="authorization_code">Authorization Code</SelectItem>
                    <SelectItem value="password_credentials">Password Credentials</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Access Token URL">
                <Input value={auth.oauth2_token_url} onChange={(e) => up({ oauth2_token_url: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Client ID">
                <Input value={auth.oauth2_client_id} onChange={(e) => up({ oauth2_client_id: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              <Field label="Client Secret">
                <SecretField value={auth.oauth2_client_secret} onChange={(v) => up({ oauth2_client_secret: v })} />
              </Field>
              <Field label="Scope">
                <Input value={auth.oauth2_scope} onChange={(e) => up({ oauth2_scope: e.target.value })} className="h-8 font-mono text-xs" />
              </Field>
              {auth.oauth2_grant_type === "password_credentials" && (
                <>
                  <Field label="Username">
                    <Input value={auth.oauth2_username} onChange={(e) => up({ oauth2_username: e.target.value })} className="h-8 font-mono text-xs" />
                  </Field>
                  <Field label="Password">
                    <SecretField value={auth.oauth2_password} onChange={(v) => up({ oauth2_password: v })} />
                  </Field>
                </>
              )}
              {auth.oauth2_grant_type === "authorization_code" && (
                <>
                  <Field label="Auth URL">
                    <Input value={auth.oauth2_auth_url} onChange={(e) => up({ oauth2_auth_url: e.target.value })} className="h-8 font-mono text-xs" />
                  </Field>
                  <Field label="Redirect URI">
                    <Input value={auth.oauth2_redirect_uri} onChange={(e) => up({ oauth2_redirect_uri: e.target.value })} className="h-8 font-mono text-xs" />
                  </Field>
                  <Field label="Code">
                    <Input value={auth.oauth2_code} onChange={(e) => up({ oauth2_code: e.target.value })} className="h-8 font-mono text-xs" />
                  </Field>
                </>
              )}
              <Button size="sm" className="self-start" onClick={getToken} disabled={fetching}>
                {fetching ? "Fetching…" : "Get New Access Token"}
              </Button>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="flex h-full overflow-hidden">
      <div className="w-64 shrink-0 flex flex-col overflow-y-auto border-r border-border p-4">
        <label className="mb-1 text-[11px] uppercase tracking-wide text-muted-foreground">
          Auth Type
        </label>
        <Select value={auth.auth_type} onValueChange={(v) => up({ auth_type: v as AuthType })}>
          <SelectTrigger className="h-8 w-full text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {AUTH_TYPES.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          The authorization header and parameters are generated automatically when the request is
          sent.
        </p>
      </div>

      <div className="flex-1 h-full overflow-y-auto p-6 pb-12">
        <div className="max-w-xl">{form()}</div>
      </div>
    </div>
  );
}
