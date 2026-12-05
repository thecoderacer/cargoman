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
import { useTabs } from "@/store/tabs";
import { api } from "@/lib/tauri";
import { applyCurl } from "@/lib/curl";
import { resolveSegmented, segmentVariables } from "@/lib/variables";
import { useVariables } from "@/lib/useVariables";
import { HighlightedInput } from "./HighlightedInput";
import { VariableText } from "./VariableText";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

export function UrlBar({ onSend }: { onSend: () => void }) {
  const draft = useTabs((s) => s.tabs.find((t) => t.tabId === s.activeTabId) ?? null);
  const updateActive = useTabs((s) => s.updateActive);
  const vars = useVariables();

  if (!draft) return null;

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
        <HighlightedInput
          value={draft.url}
          onChange={(url) => updateActive({ url })}
          segments={segmentVariables(draft.url, vars)}
          data-url-input
          onPaste={handlePaste}
          placeholder="Enter request URL — or paste a curl command"
          className="h-8 min-w-0 flex-1 rounded-md border border-input bg-elevated focus-within:border-primary"
          textClassName="px-3 font-mono text-xs"
        />
        <Button size="sm" className="h-8 gap-1.5" onClick={onSend}>
          <Send className="h-3.5 w-3.5" /> Send
        </Button>
      </div>
      {hasVars && (
        <div className="mt-1.5 truncate font-mono text-[10px] text-muted-foreground">
          →{" "}
          <VariableText
            segments={resolveSegmented(draft.url, vars)}
            className="whitespace-nowrap"
          />
        </div>
      )}
    </div>
  );
}
