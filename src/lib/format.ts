export function uid(): string {
  return crypto.randomUUID();
}

export function methodColor(method: string): string {
  switch (method.toUpperCase()) {
    case "GET":
      return "text-method-get";
    case "POST":
      return "text-method-post";
    case "PUT":
    case "PATCH":
      return "text-method-put";
    case "DELETE":
      return "text-method-delete";
    default:
      return "text-method-other";
  }
}

export function statusColor(status: number | null): string {
  if (status == null) return "text-muted-foreground";
  if (status < 200) return "text-method-post";
  if (status < 300) return "text-method-get";
  if (status < 400) return "text-method-put";
  if (status < 500) return "text-method-delete";
  return "text-destructive";
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}
