import type { Variable } from "./types";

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
