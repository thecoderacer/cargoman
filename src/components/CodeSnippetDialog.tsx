import { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { buildVariableMap } from "@/lib/variables";
import { generateSnippet, SNIPPET_LANGUAGES } from "@/lib/snippets";
import type { HttpRequestInput, Variable } from "@/lib/types";
import { useData } from "@/store/data";
import { useTabs } from "@/store/tabs";
import { useUi } from "@/store/ui";
import { CodeView } from "./CodeView";

function parseVariables(json?: string): Variable[] {
  try {
    return json ? (JSON.parse(json) as Variable[]) : [];
  } catch {
    return [];
  }
}

export function CodeSnippetDialog() {
  const open = useUi((s) => s.snippetOpen);
  const setOpen = useUi((s) => s.setSnippetOpen);
  const draft = useTabs((s) => s.tabs.find((t) => t.tabId === s.activeTabId) ?? null);
  const environments = useData((s) => s.environments);
  const activeEnvironmentId = useData((s) => s.activeEnvironmentId);

  const [language, setLanguage] = useState("curl");
  const [resolve, setResolve] = useState(true);
  const [copied, setCopied] = useState(false);

  const vars = useMemo(() => {
    const global = environments.find((e) => e.is_global);
    const active = activeEnvironmentId
      ? environments.find((e) => e.id === activeEnvironmentId)
      : undefined;
    return buildVariableMap(parseVariables(global?.variables_json), parseVariables(active?.variables_json));
  }, [environments, activeEnvironmentId]);

  const snippet = useMemo(() => {
    if (!draft) return "";
    const input: HttpRequestInput = {
      method: draft.method,
      url: draft.url,
      headers: draft.headers,
      query_params: draft.queryParams,
      body: draft.body,
      auth: draft.auth,
      environment_id: activeEnvironmentId,
      timeout_ms: null,
      verify_ssl: draft.verifySsl,
    };
    return generateSnippet(language, input, vars, resolve);
  }, [draft, language, vars, resolve, activeEnvironmentId]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Generate Code Snippet</DialogTitle>
        </DialogHeader>

        <div className="flex items-center gap-2">
          <Select value={language} onValueChange={setLanguage}>
            <SelectTrigger className="h-8 w-52 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SNIPPET_LANGUAGES.map((l) => (
                <SelectItem key={l.value} value={l.value}>
                  {l.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
            Resolve {"{{vars}}"}
            <Switch checked={resolve} onCheckedChange={setResolve} />
          </label>

          <Button size="sm" variant="outline" className="h-8" onClick={copy}>
            {copied ? (
              <Check className="mr-1 h-3.5 w-3.5" />
            ) : (
              <Copy className="mr-1 h-3.5 w-3.5" />
            )}
            {copied ? "Copied!" : "Copy"}
          </Button>
        </div>

        <div className="max-h-[60vh] overflow-auto rounded-md border border-border bg-surface">
          <CodeView text={snippet || "// No request selected"} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
