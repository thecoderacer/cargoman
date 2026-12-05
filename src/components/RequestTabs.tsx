import { useEffect, useRef } from "react";
import { Plus, X } from "lucide-react";
import { useTabs } from "@/store/tabs";
import { cn } from "@/lib/utils";
import { MethodBadge } from "./MethodBadge";
import {
  InlineEditableText,
  type InlineEditableTextHandle,
} from "./InlineEditableText";

export function RequestTabs() {
  const tabs = useTabs((s) => s.tabs);
  const activeTabId = useTabs((s) => s.activeTabId);
  const setActive = useTabs((s) => s.setActive);
  const closeTab = useTabs((s) => s.closeTab);
  const newTab = useTabs((s) => s.newTab);
  const renameTab = useTabs((s) => s.renameTab);

  const renameRefs = useRef(new Map<string, InlineEditableTextHandle>());
  const clickTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    };
  }, []);

  const scheduleClick = (action: () => void) => {
    if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(() => {
      clickTimer.current = null;
      action();
    }, 220);
  };

  const cancelClick = () => {
    if (clickTimer.current !== null) {
      window.clearTimeout(clickTimer.current);
      clickTimer.current = null;
    }
  };

  const startRename = (tabId: string) => {
    cancelClick();
    renameRefs.current.get(tabId)?.startEdit();
  };

  const renameRef = (tabId: string) => (el: InlineEditableTextHandle | null) => {
    if (el) renameRefs.current.set(tabId, el);
    else renameRefs.current.delete(tabId);
  };

  if (tabs.length === 0) {
    return (
      <div className="flex h-9 shrink-0 items-center justify-center gap-1 border-b border-border text-xs text-muted-foreground">
        No open requests — press <kbd className="rounded bg-elevated px-1 font-mono">⌘N</kbd> to start
      </div>
    );
  }

  return (
    <div className="flex h-9 shrink-0 items-end overflow-x-auto border-b border-border bg-background">
      {tabs.map((t) => {
        const active = t.tabId === activeTabId;
        return (
          <div
            key={t.tabId}
            onClick={() => scheduleClick(() => setActive(t.tabId))}
            onDoubleClick={() => startRename(t.tabId)}
            className={cn(
              "group flex h-9 shrink-0 cursor-pointer items-center gap-1.5 border-r border-border px-3 text-xs",
              active ? "border-b-2 border-b-primary bg-surface" : "hover:bg-elevated",
            )}
          >
            <MethodBadge method={t.method} className="text-[10px]" />
            <InlineEditableText
              ref={renameRef(t.tabId)}
              value={t.name}
              onCommit={(v) => renameTab(t.tabId, v)}
              className={cn("max-w-[150px] truncate", t.dirty && "italic")}
            />
            {t.dirty && <span className="text-primary">•</span>}
            <button
              onClick={(e) => {
                e.stopPropagation();
                closeTab(t.tabId);
              }}
              className="ml-1 opacity-0 group-hover:opacity-100"
            >
              <X className="h-3 w-3 text-muted-foreground" />
            </button>
          </div>
        );
      })}
      <button
        onClick={newTab}
        className="flex h-9 w-9 shrink-0 items-center justify-center text-muted-foreground hover:bg-elevated"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
