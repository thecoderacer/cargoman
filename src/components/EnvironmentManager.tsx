import { useEffect, useRef, useState } from "react";
import { Copy, Eye, EyeOff, Globe, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useData } from "@/store/data";
import { cn } from "@/lib/utils";
import { uid } from "@/lib/format";
import type { Environment, Variable } from "@/lib/types";
import { PromptDialog, ConfirmDialog } from "./PromptDialog";
import {
  InlineEditableText,
  type InlineEditableTextHandle,
} from "./InlineEditableText";

function parseVariables(json: string): Variable[] {
  try {
    return JSON.parse(json) as Variable[];
  } catch {
    return [];
  }
}

export function EnvironmentManager({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const environments = useData((s) => s.environments);
  const activeEnvironmentId = useData((s) => s.activeEnvironmentId);
  const setActiveEnvironment = useData((s) => s.setActiveEnvironment);
  const createEnvironment = useData((s) => s.createEnvironment);
  const renameEnvironment = useData((s) => s.renameEnvironment);
  const deleteEnvironment = useData((s) => s.deleteEnvironment);
  const duplicateEnvironment = useData((s) => s.duplicateEnvironment);
  const updateEnvironmentVariables = useData((s) => s.updateEnvironmentVariables);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [vars, setVars] = useState<Variable[]>([]);
  const [newEnvOpen, setNewEnvOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Environment | null>(null);

  const renameRefs = useRef(new Map<string, InlineEditableTextHandle>());
  const headerRenameRef = useRef<InlineEditableTextHandle | null>(null);

  const selected = environments.find((e) => e.id === selectedId) ?? null;
  const globals = environments.filter((e) => e.is_global);
  const customs = environments.filter((e) => !e.is_global);

  useEffect(() => {
    if (open && environments.length && !selectedId) {
      setSelectedId(environments[0].id);
    }
    if (open && selectedId && !environments.some((e) => e.id === selectedId)) {
      setSelectedId(environments[0]?.id ?? null);
    }
  }, [open, environments, selectedId]);

  useEffect(() => {
    setVars(selected ? parseVariables(selected.variables_json) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    if (!selected || !open) return;
    const t = setTimeout(() => {
      updateEnvironmentVariables(selected.id, vars);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vars]);

  const patchVar = (id: string, patch: Partial<Variable>) =>
    setVars((prev) => prev.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  const removeVar = (id: string) => setVars((prev) => prev.filter((v) => v.id !== id));
  const addVar = () =>
    setVars((prev) => [
      ...prev,
      { id: uid(), key: "", value: "", enabled: true, is_secret: false },
    ]);

  const startRename = (id: string) => renameRefs.current.get(id)?.startEdit();

  const renameRef = (id: string) => (el: InlineEditableTextHandle | null) => {
    if (el) renameRefs.current.set(id, el);
    else renameRefs.current.delete(id);
  };

  const renderItem = (e: Environment) => (
    <div
      key={e.id}
      title={e.name}
      className={cn(
        "group/env relative flex w-full max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs hover:bg-elevated",
        selectedId === e.id && "bg-elevated",
      )}
      onClick={() => setSelectedId(e.id)}
      onDoubleClick={() => !e.is_global && startRename(e.id)}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 shrink-0 rounded-full",
          activeEnvironmentId === e.id ? "bg-primary" : "bg-transparent",
        )}
      />
      {e.is_global && <Globe className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
      {e.is_global ? (
        <span className="min-w-0 flex-1 truncate text-left">{e.name}</span>
      ) : (
        <InlineEditableText
          ref={renameRef(e.id)}
          value={e.name}
          onCommit={(v) => renameEnvironment(e.id, v)}
          className="min-w-0 flex-1 truncate text-left"
        />
      )}
      {!e.is_global && (
        <>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0 opacity-0 transition-opacity group-hover/env:opacity-100 group-focus-within/env:opacity-100"
            title="Rename"
            onClick={(ev) => {
              ev.stopPropagation();
              startRename(e.id);
            }}
          >
            <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0 opacity-0 transition-opacity group-hover/env:opacity-100 group-focus-within/env:opacity-100"
            title="Duplicate"
            onClick={(ev) => {
              ev.stopPropagation();
              duplicateEnvironment(e.id);
            }}
          >
            <Copy className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0 opacity-0 transition-opacity group-hover/env:opacity-100 group-focus-within/env:opacity-100"
            title="Delete"
            onClick={(ev) => {
              ev.stopPropagation();
              setDeleteTarget(e);
            }}
          >
            <Trash2 className="h-3.5 w-3.5 text-destructive" />
          </Button>
        </>
      )}
    </div>
  );

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-3xl overflow-hidden p-0" showCloseButton={false}>
          <div className="flex h-[480px] w-full overflow-hidden">
            <div className="flex w-60 shrink-0 flex-col border-r bg-muted/30">
              <div className="flex h-12 shrink-0 items-center border-b px-4 text-sm font-semibold">
                Manage Environments
              </div>
              <ScrollArea className="flex-1">
                <div className="flex flex-col gap-0.5 p-2">
                  {globals.map(renderItem)}
                  {customs.length > 0 && (
                    <>
                      <div className="px-2 pb-1 pt-3 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        Environments
                      </div>
                      {customs.map(renderItem)}
                    </>
                  )}
                </div>
              </ScrollArea>
              <div className="border-t border-border p-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => setNewEnvOpen(true)}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> New Environment
                </Button>
              </div>
            </div>

            <div className="flex min-w-0 flex-1 flex-col bg-background">
              {selected ? (
                <>
                  <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b px-5">
                    <div className="flex min-w-0 items-center gap-2">
                      {selected.is_global ? (
                        <span className="flex items-center gap-1.5 text-sm font-semibold">
                          <Globe className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          <span className="truncate">{selected.name}</span>
                        </span>
                      ) : (
                        <div
                          className="min-w-0"
                          onDoubleClick={() => headerRenameRef.current?.startEdit()}
                        >
                          <InlineEditableText
                            ref={headerRenameRef}
                            value={selected.name}
                            onCommit={(v) => renameEnvironment(selected.id, v)}
                            className="block min-w-0 truncate text-sm font-semibold"
                          />
                        </div>
                      )}
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        {vars.length} variable{vars.length === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {activeEnvironmentId === selected.id ? (
                        <span className="text-[11px] text-muted-foreground">Active</span>
                      ) : (
                        <Button
                          size="sm"
                          className="h-7"
                          onClick={() => setActiveEnvironment(selected.id)}
                        >
                          Set Active
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        title="Close"
                        onClick={() => onOpenChange(false)}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-[20px_34%_minmax(0,1fr)_28px] gap-2 px-5 py-2 text-[11px] uppercase tracking-wide text-muted-foreground">
                    <span />
                    <span>Variable</span>
                    <span>Value</span>
                    <span />
                  </div>

                  <ScrollArea className="flex-1">
                    <div className="flex flex-col gap-1 px-5 pb-2">
                      {vars.map((v) => (
                        <div
                          key={v.id}
                          className="grid grid-cols-[20px_34%_minmax(0,1fr)_28px] items-center gap-2"
                        >
                          <Checkbox
                            checked={v.enabled}
                            onCheckedChange={(c) => patchVar(v.id, { enabled: !!c })}
                            className="justify-self-center"
                          />
                          <Input
                            value={v.key}
                            onChange={(e) => patchVar(v.id, { key: e.target.value })}
                            placeholder="name"
                            className="h-8 min-w-0 bg-elevated font-mono text-xs"
                          />
                          <div className="relative min-w-0">
                            <Input
                              value={v.value}
                              type={v.is_secret ? "password" : "text"}
                              onChange={(e) => patchVar(v.id, { value: e.target.value })}
                              placeholder="value"
                              className="h-8 w-full min-w-0 bg-elevated pr-8 font-mono text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => patchVar(v.id, { is_secret: !v.is_secret })}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            >
                              {v.is_secret ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => removeVar(v.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                        </div>
                      ))}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="self-start text-xs text-muted-foreground"
                        onClick={addVar}
                      >
                        <Plus className="mr-1 h-3.5 w-3.5" /> Add Variable
                      </Button>
                    </div>
                  </ScrollArea>
                </>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  Select an environment
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <PromptDialog
        open={newEnvOpen}
        title="New Environment"
        label="Environment name"
        initialValue=""
        onOpenChange={setNewEnvOpen}
        onSubmit={(name) => createEnvironment(name)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete environment?"
        description={`"${deleteTarget?.name}" and its variables will be permanently deleted.`}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteEnvironment(deleteTarget.id);
        }}
      />
    </>
  );
}
