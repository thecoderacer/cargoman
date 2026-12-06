import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTabs } from "@/store/tabs";
import { api } from "@/lib/tauri";
import { useVariables } from "@/lib/useVariables";
import { useActiveDraft, usePaneId } from "@/lib/pane-context";
import { formatJsonc } from "@/lib/jsonc";
import { useSearch } from "@/store/search";
import type { AuthConfig, BodyType } from "@/lib/types";
import { AuthEditor } from "./AuthEditor";
import { JsonEditor, type JsonEditorHandle } from "./JsonEditor";
import { KeyValueEditor } from "./KeyValueEditor";
import { LayoutToggle } from "./LayoutToggle";

function BodyEditor({ vars }: { vars: Record<string, string> }) {
  const draft = useActiveDraft();
  const updateActive = useTabs((s) => s.updateActive);
  const bodyEditorRef = useRef<JsonEditorHandle>(null);
  const paneId = usePaneId();

  // Register this pane's body editor as the target of the "request" search.
  useEffect(() => {
    if (!paneId) return;
    useSearch.getState().register("request", paneId, () => bodyEditorRef.current?.openSearch() ?? false);
    return () => useSearch.getState().register("request", paneId, null);
  }, [paneId]);

  if (!draft) return null;
  const body = draft.body;

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex shrink-0 items-center gap-2">
        <Select
          value={body.body_type}
          onValueChange={(v) => updateActive({ body: { ...body, body_type: v as BodyType } })}
        >
          <SelectTrigger className="h-8 w-48 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">None</SelectItem>
            <SelectItem value="json">JSON</SelectItem>
            <SelectItem value="form">Form URL-Encoded</SelectItem>
          </SelectContent>
        </Select>

        {body.body_type === "json" && (
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => {
                const pretty = formatJsonc(body.raw);
                if (pretty != null) updateActive({ body: { ...body, raw: pretty } });
              }}
            >
              Prettify
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              title="Find & Replace (⌘ F)"
              onClick={() => bodyEditorRef.current?.openSearch()}
            >
              <Search className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>

      {body.body_type === "json" && (
        <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-border">
          <JsonEditor
            ref={bodyEditorRef}
            value={body.raw}
            onChange={(v) => updateActive({ body: { ...body, raw: v } })}
            editable
            vars={vars}
          />
        </div>
      )}

      {body.body_type === "form" && (
        <KeyValueEditor
          items={body.form_fields}
          onChange={(items) => updateActive({ body: { ...body, form_fields: items } })}
          vars={vars}
          keyPlaceholder="Key"
          valuePlaceholder="Value"
          addLabel="Add field"
        />
      )}
    </div>
  );
}

function RequestAuthEditor() {
  const draft = useActiveDraft();
  const updateActive = useTabs((s) => s.updateActive);
  const [parentAuth, setParentAuth] = useState<AuthConfig | null>(null);

  useEffect(() => {
    if (!draft || draft.auth.auth_type !== "inherit" || !draft.requestId) {
      setParentAuth(null);
      return;
    }
    let cancelled = false;
    api
      .getParentAuth(draft.requestId)
      .then((pa) => {
        if (!cancelled) setParentAuth(pa);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [draft?.requestId, draft?.auth.auth_type]);

  if (!draft) return null;
  return (
    <AuthEditor
      auth={draft.auth}
      onChange={(a) => updateActive({ auth: a })}
      parentAuth={parentAuth}
      parentLabel="parent"
    />
  );
}

export function RequestConfig() {
  const draft = useActiveDraft();
  const updateActive = useTabs((s) => s.updateActive);
  const vars = useVariables();
  if (!draft) return null;

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden"
      onPointerDownCapture={() => useSearch.getState().setActivePane("request")}
      onFocusCapture={() => useSearch.getState().setActivePane("request")}
    >
      <Tabs defaultValue="params" className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2.5 pr-4">
          <TabsList className="h-8">
            <TabsTrigger value="params">Params</TabsTrigger>
            <TabsTrigger value="headers">Headers</TabsTrigger>
            <TabsTrigger value="body">Body</TabsTrigger>
            <TabsTrigger value="auth">Auth</TabsTrigger>
          </TabsList>
          <div className="flex items-center gap-3">
            <LayoutToggle />
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Verify SSL
              <Switch
                checked={draft.verifySsl}
                onCheckedChange={(c) => updateActive({ verifySsl: c })}
              />
            </label>
          </div>
        </div>

        <TabsContent
          value="params"
          className="mt-0 flex-1 min-h-0 overflow-hidden data-[state=inactive]:hidden"
        >
          <div className="h-full overflow-y-auto p-2">
            <KeyValueEditor
              items={draft.queryParams}
              onChange={(items) => updateActive({ queryParams: items })}
              vars={vars}
              keyPlaceholder="Parameter"
              valuePlaceholder="Value"
              addLabel="Add parameter"
            />
          </div>
        </TabsContent>

        <TabsContent
          value="headers"
          className="mt-0 flex-1 min-h-0 overflow-hidden data-[state=inactive]:hidden"
        >
          <div className="h-full overflow-y-auto p-2">
            <KeyValueEditor
              items={draft.headers}
              onChange={(items) => updateActive({ headers: items })}
              vars={vars}
              keyPlaceholder="Header"
              valuePlaceholder="Value"
              addLabel="Add header"
            />
          </div>
        </TabsContent>

        <TabsContent
          value="body"
          className="mt-0 flex-1 min-h-0 overflow-hidden data-[state=inactive]:hidden"
        >
          <div className="h-full overflow-y-auto p-2">
            <BodyEditor vars={vars} />
          </div>
        </TabsContent>

        <TabsContent
          value="auth"
          className="mt-0 flex-1 min-h-0 overflow-hidden data-[state=inactive]:hidden"
        >
          <RequestAuthEditor />
        </TabsContent>
      </Tabs>
    </div>
  );
}
