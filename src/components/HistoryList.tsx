import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useData } from "@/store/data";
import { useTabs } from "@/store/tabs";
import { formatDuration, statusColor } from "@/lib/format";
import type { HistoryEntry, HttpRequestInput } from "@/lib/types";
import type { RequestDraft } from "@/store/tabs";
import { MethodBadge } from "./MethodBadge";

function draftFromSnapshot(entry: HistoryEntry): Partial<RequestDraft> {
  try {
    const snap = JSON.parse(entry.request_snapshot_json) as HttpRequestInput;
    return {
      requestId: null,
      collectionId: null,
      folderId: null,
      name: snap.url || "Request",
      method: snap.method,
      url: snap.url,
      queryParams: snap.query_params ?? [],
      headers: snap.headers ?? [],
      body: snap.body ?? { body_type: "none", raw: "", form_fields: [] },
      auth: snap.auth ?? {
        auth_type: "none",
        bearer_token: "",
        basic_username: "",
        basic_password: "",
      },
      verifySsl: snap.verify_ssl ?? true,
    };
  } catch {
    return { name: entry.url, method: entry.method, url: entry.url };
  }
}

export function HistoryList() {
  const history = useData((s) => s.history);
  const clearHistory = useData((s) => s.clearHistory);
  const deleteHistory = useData((s) => s.deleteHistory);
  const openDraft = useTabs((s) => s.openDraft);

  if (history.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-muted-foreground">
        No history yet.
      </div>
    );
  }

  return (
    <div className="flex flex-col py-1">
      <div className="flex items-center justify-between px-2 py-1">
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
          History
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 text-[11px] text-muted-foreground"
          onClick={clearHistory}
        >
          <Trash2 className="mr-1 h-3 w-3" /> Clear
        </Button>
      </div>
      {history.map((h) => (
        <div key={h.id} className="group flex items-center gap-1 rounded px-1 hover:bg-elevated">
          <button
            onClick={() => openDraft(draftFromSnapshot(h))}
            className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
          >
            <MethodBadge method={h.method} className="w-12 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-mono text-[11px] text-foreground">{h.url}</div>
              <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                <span className={statusColor(h.status_code)}>
                  {h.status_code ?? "ERR"}
                </span>
                <span>{formatDuration(h.duration_ms)}</span>
              </div>
            </div>
          </button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100"
            onClick={() => deleteHistory(h.id)}
          >
            <Trash2 className="h-3 w-3 text-muted-foreground" />
          </Button>
        </div>
      ))}
    </div>
  );
}
