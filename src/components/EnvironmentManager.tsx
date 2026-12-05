import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Globe, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useData } from "@/store/data";
import { cn } from "@/lib/utils";
import { uid } from "@/lib/format";
import type { Variable } from "@/lib/types";
import { PromptDialog } from "./PromptDialog";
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
  const createEnvironment = useData((s) => s.createEnvironment);
  const renameEnvironment = useData((s) => s.renameEnvironment);
  const deleteEnvironment = useData((s) => s.deleteEnvironment);
  const updateEnvironmentVariables = useData((s) => s.updateEnvironmentVariables);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [vars, setVars] = useState<Variable[]>([]);
  const [newEnvOpen, setNewEnvOpen] = useState(false);

  const renameRefs = useRef(new Map<string, InlineEditableTextHandle>());
  const clickTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    };
  }, []);

  const selected = environments.find((e) => e.id === selectedId) ?? null;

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

  const scheduleClick = (action: () => void) => {
    if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(() => {
      clickTimer.current = null;
      action();
    }, 220);
  };

  const startRename = (id: string) => {
    if (clickTimer.current !== null) {
      window.clearTimeout(clickTimer.current);
      clickTimer.current = null;
    }
    renameRefs.current.get(id)?.startEdit();
  };

  const renameRef = (id: string) => (el: InlineEditableTextHandle | null) => {
    if (el) renameRefs.current.set(id, el);
    else renameRefs.current.delete(id);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Manage Environments</DialogTitle>
          </DialogHeader>
          <div className="flex h-[420px] gap-4">
            <div className="flex w-48 shrink-0 flex-col border-r border-border pr-2">
              <ScrollArea className="flex-1">
                <div className="flex flex-col gap-0.5">
                  {environments.map((e) => (
                    <div
                      key={e.id}
                      className={cn(
                        "group flex cursor-pointer items-center gap-1 rounded px-2 py-1.5 text-xs hover:bg-elevated",
                        selectedId === e.id && "bg-elevated",
                      )}
                      onClick={() => scheduleClick(() => setSelectedId(e.id))}
                      onDoubleClick={() => !e.is_global && startRename(e.id)}
                    >
                      {e.is_global && (
                        <Globe className="h-3 w-3 shrink-0 text-muted-foreground" />
                      )}
                      {e.is_global ? (
                        <span className="min-w-0 flex-1 truncate">{e.name}</span>
                      ) : (
                        <InlineEditableText
                          ref={renameRef(e.id)}
                          value={e.name}
                          onCommit={(v) => renameEnvironment(e.id, v)}
                          className="min-w-0 flex-1 truncate"
                        />
                      )}
                      {!e.is_global && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-5 w-5 opacity-0 group-hover:opacity-100"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              startRename(e.id);
                            }}
                          >
                            <Pencil className="h-3 w-3 text-muted-foreground" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-5 w-5 opacity-0 group-hover:opacity-100"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              deleteEnvironment(e.id);
                            }}
                          >
                            <Trash2 className="h-3 w-3 text-muted-foreground" />
                          </Button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </ScrollArea>
              <Button
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => setNewEnvOpen(true)}
              >
                <Plus className="mr-1 h-3.5 w-3.5" /> New Environment
              </Button>
            </div>

            <div className="flex min-w-0 flex-1 flex-col">
              {selected ? (
                <>
                  <div className="grid grid-cols-[28px_1fr_1fr_28px] gap-1 px-2 py-1 text-[11px] uppercase tracking-wide text-muted-foreground">
                    <span />
                    <span>Variable</span>
                    <span>Value</span>
                    <span />
                  </div>
                  <ScrollArea className="flex-1">
                    <div className="flex flex-col gap-1 pr-1">
                      {vars.map((v) => (
                        <div key={v.id} className="grid grid-cols-[28px_1fr_1fr_28px] items-center gap-1">
                          <Checkbox
                            checked={v.enabled}
                            onCheckedChange={(c) => patchVar(v.id, { enabled: !!c })}
                            className="justify-self-center"
                          />
                          <Input
                            value={v.key}
                            onChange={(e) => patchVar(v.id, { key: e.target.value })}
                            placeholder="name"
                            className="h-7 bg-elevated font-mono text-xs"
                          />
                          <div className="relative">
                            <Input
                              value={v.value}
                              type={v.is_secret ? "password" : "text"}
                              onChange={(e) => patchVar(v.id, { value: e.target.value })}
                              placeholder="value"
                              className="h-7 bg-elevated pr-8 font-mono text-xs"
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
                            className="h-6 w-6"
                            onClick={() => removeVar(v.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-1 self-start text-xs text-muted-foreground"
                    onClick={addVar}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" /> Add Variable
                  </Button>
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
    </>
  );
}
