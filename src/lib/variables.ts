import type { Variable } from "./types";

/** Parse a `variables_json` string into a `Variable[]`, tolerating garbage. */
export function parseVariables(json?: string): Variable[] {
  try {
    return json ? (JSON.parse(json) as Variable[]) : [];
  } catch {
    return [];
  }
}

export interface VarSegment {
  text: string;
  kind: "plain" | "resolved" | "unresolved";
}

const VAR_TOKEN_SOURCE = "\\{\\{\\s*([\\w.-]+)\\s*\\}\\}";

/**
 * Split `input` into plain / resolved / unresolved segments, keeping the raw
 * `{{token}}` text. A token is "resolved" when its name exists in `vars`.
 */
export function segmentVariables(
  input: string,
  vars: Record<string, string>,
): VarSegment[] {
  const segments: VarSegment[] = [];
  const re = new RegExp(VAR_TOKEN_SOURCE, "g");
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input))) {
    if (m.index > last) segments.push({ text: input.slice(last, m.index), kind: "plain" });
    const name = m[1];
    segments.push({ text: m[0], kind: name in vars ? "resolved" : "unresolved" });
    last = m.index + m[0].length;
  }
  if (last < input.length) segments.push({ text: input.slice(last), kind: "plain" });
  return segments;
}

/**
 * Like {@link segmentVariables}, but resolved tokens are replaced with their
 * resolved value (recursively). Unresolved tokens are kept verbatim.
 */
export function resolveSegmented(
  input: string,
  vars: Record<string, string>,
): VarSegment[] {
  const segments: VarSegment[] = [];
  const re = new RegExp(VAR_TOKEN_SOURCE, "g");
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input))) {
    if (m.index > last) segments.push({ text: input.slice(last, m.index), kind: "plain" });
    const name = m[1];
    if (name in vars) {
      segments.push({ text: resolvePreview(vars[name], vars), kind: "resolved" });
    } else {
      segments.push({ text: m[0], kind: "unresolved" });
    }
    last = m.index + m[0].length;
  }
  if (last < input.length) segments.push({ text: input.slice(last), kind: "plain" });
  return segments;
}

/** Merge global + environment variables (environment wins). */
export function buildVariableMap(
  global: Variable[],
  env: Variable[],
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const v of [...global, ...env]) {
    if (v.enabled && v.key) map[v.key] = v.value;
  }
  return map;
}

/** Client-side preview of `{{var}}` resolution (bounded, no cycle report). */
export function resolvePreview(input: string, vars: Record<string, string>): string {
  let out = input;
  for (let i = 0; i < 30; i++) {
    let changed = false;
    out = out.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (full, name: string) => {
      if (name in vars) {
        changed = true;
        return vars[name];
      }
      return full;
    });
    if (!changed) break;
  }
  return out;
}

export function findVariables(input: string): string[] {
  const names = new Set<string>();
  const re = /\{\{\s*([\w.-]+)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input))) names.add(m[1]);
  return [...names];
}
