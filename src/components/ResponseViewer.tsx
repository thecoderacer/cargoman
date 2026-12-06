import { useEffect, useRef, useState } from "react";
import { Check, ChevronsDownUp, ChevronsUpDown, Copy, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTabs } from "@/store/tabs";
import { useActiveTabId, usePaneId } from "@/lib/pane-context";
import { useSearch } from "@/store/search";
import { formatBytes, formatDuration, statusColor } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CodeView } from "./CodeView";
import { JsonEditor, type JsonEditorHandle } from "./JsonEditor";

function isJson(text: string): boolean {
  const t = text.trim();
  if (!t.startsWith("{") && !t.startsWith("[")) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export function ResponseViewer() {
  const activeTabId = useActiveTabId();
  const response = useTabs((s) => (activeTabId ? s.responses[activeTabId] : null));
  const sending = useTabs((s) => (activeTabId ? s.sending[activeTabId] : false));
  const [copied, setCopied] = useState(false);
  const prettyEditorRef = useRef<JsonEditorHandle>(null);
  const paneId = usePaneId();

  // Register this pane's response editor as the target of the "response" search.
  useEffect(() => {
    if (!paneId) return;
    useSearch.getState().register("response", paneId, () => prettyEditorRef.current?.openSearch() ?? false);
    return () => useSearch.getState().register("response", paneId, null);
  }, [paneId]);

  if (!activeTabId) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        Open a request to begin.
      </div>
    );
  }

  if (sending) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        Sending…
      </div>
    );
  }

  if (!response) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        Send a request to see the response.
      </div>
    );
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(response.body);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  if (response.error) {
    return (
      <div
        className="flex h-full flex-col"
        onPointerDownCapture={() => useSearch.getState().setActivePane("response")}
        onFocusCapture={() => useSearch.getState().setActivePane("response")}
      >
        <div className="flex items-center gap-3 border-b border-border px-3 py-1.5 text-xs">
          <span className="font-semibold text-destructive">Error</span>
          <span className="text-muted-foreground">{formatDuration(response.duration_ms)}</span>
          <div className="ml-auto">
            <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={copy}>
              {copied ? <Check className="mr-1 h-3 w-3" /> : <Copy className="mr-1 h-3 w-3" />}
              Copy
            </Button>
          </div>
        </div>
        <div className="select-text overflow-auto p-4 font-mono text-xs text-destructive">
          {response.error}
          {response.missing_variables.length > 0 && (
            <div className="mt-2 text-foreground">
              Missing variables: {response.missing_variables.join(", ")}
            </div>
          )}
        </div>
      </div>
    );
  }

  const json = isJson(response.body);

  return (
    <div
      className="flex h-full flex-col"
      onPointerDownCapture={() => useSearch.getState().setActivePane("response")}
      onFocusCapture={() => useSearch.getState().setActivePane("response")}
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-border px-3 py-1.5 text-xs">
        <span className={cn("font-mono font-semibold", statusColor(response.status_code))}>
          {response.status_code ?? ""} {response.status_text}
        </span>
        <span className="text-muted-foreground">{formatDuration(response.duration_ms)}</span>
        <span className="text-muted-foreground">{formatBytes(response.size_bytes)}</span>
        <div className="ml-auto flex items-center gap-1">
          {json && (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                title="Find (⌘ F)"
                onClick={() => prettyEditorRef.current?.openSearch()}
              >
                <Search className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                title="Fold All (⌘ ⌥ [)"
                onClick={() => prettyEditorRef.current?.foldAll()}
              >
                <ChevronsDownUp className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                title="Unfold All (⌘ ⌥ ])"
                onClick={() => prettyEditorRef.current?.unfoldAll()}
              >
                <ChevronsUpDown className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
          <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={copy}>
            {copied ? <Check className="mr-1 h-3 w-3" /> : <Copy className="mr-1 h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </div>

      <Tabs defaultValue="pretty" className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center border-b border-border px-3 py-2.5">
          <TabsList className="h-8">
            <TabsTrigger value="pretty">Pretty</TabsTrigger>
            <TabsTrigger value="raw">Raw</TabsTrigger>
            <TabsTrigger value="headers">Headers</TabsTrigger>
          </TabsList>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <TabsContent value="pretty" className="mt-0 h-full">
            {json ? (
              <JsonEditor ref={prettyEditorRef} value={response.pretty_body || response.body} />
            ) : (
              <div className="h-full overflow-y-auto">
                <CodeView text={response.pretty_body || response.body} />
              </div>
            )}
          </TabsContent>
          <TabsContent value="raw" className="mt-0 h-full">
            <div className="h-full overflow-y-auto">
              <CodeView text={response.body} />
            </div>
          </TabsContent>
          <TabsContent value="headers" className="mt-0 h-full">
            <div className="h-full overflow-y-auto p-2">
              {response.headers.map((h, i) => (
                <div
                  key={i}
                  className="grid grid-cols-[220px_1fr] gap-2 border-b border-border py-1 font-mono text-xs last:border-0"
                >
                  <span className="truncate text-syntax-key">{h.key}</span>
                  <span className="break-all text-foreground">{h.value}</span>
                </div>
              ))}
            </div>
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
