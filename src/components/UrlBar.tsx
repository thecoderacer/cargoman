import { Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useData } from "@/store/data";
import { useTabs } from "@/store/tabs";
import { api } from "@/lib/tauri";
import { applyCurl } from "@/lib/curl";
import { buildVariableMap, resolvePreview } from "@/lib/variables";
import type { Variable } from "@/lib/types";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

function parse(json?: string): Variable[] {
  try {
    return json ? (JSON.parse(json) as Variable[]) : [];
  } catch {
    return [];
  }
}

export function UrlBar({ onSend }: { onSend: () => void }) {
  const draft = useTabs((s) => s.tabs.find((t) => t.tabId === s.activeTabId) ?? null);
  const updateActive = useTabs((s) => s.updateActive);
  const environments = useData((s) => s.environments);
  const activeEnvironmentId = useData((s) => s.activeEnvironmentId);

  if (!draft) return null;

  const global = environments.find((e) => e.is_global);
  const active = activeEnvironmentId
    ? environments.find((e) => e.id === activeEnvironmentId)
    : undefined;
  const vars = buildVariableMap(parse(global?.variables_json), parse(active?.variables_json));
  const resolved = resolvePreview(draft.url, vars);
  const hasVars = draft.url.includes("{{");

  const handlePaste = async (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData("text");
    if (!text.trim().toLowerCase().startsWith("curl")) return;
    e.preventDefault();
    try {
      const p = await api.parseCurl(text.trim());
      applyCurl(p, false);
      toast.success("Imported from cURL");
    } catch {
      toast.error("Failed to parse cURL");
    }
  };

  return (
    <div className="shrink-0 border-b border-border px-3 py-2">
      <div className="flex items-center gap-2">
        <Select value={draft.method} onValueChange={(v) => updateActive({ method: v })}>
          <SelectTrigger className="h-8 w-28 shrink-0 font-mono text-xs font-semibold">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {METHODS.map((m) => (
              <SelectItem key={m} value={m}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <input
          value={draft.url}
          data-url-input
          onChange={(e) => updateActive({ url: e.target.value })}
          onPaste={handlePaste}
          placeholder="Enter request URL — or paste a curl command"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          className="h-8 min-w-0 flex-1 rounded-md border border-input bg-elevated px-3 font-mono text-xs text-foreground outline-none focus:border-primary"
        />
        <Button size="sm" className="h-8 gap-1.5" onClick={onSend}>
          <Send className="h-3.5 w-3.5" /> Send
        </Button>
      </div>
      {hasVars && (
        <div className="mt-1.5 truncate font-mono text-[10px] text-muted-foreground">
          → {resolved}
        </div>
      )}
    </div>
  );
}
