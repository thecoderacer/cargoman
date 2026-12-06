import { useEffect, useRef } from "react";
import { Columns2, Plus, X } from "lucide-react";
import { useTabs, countPanes, type Pane, type SplitAction } from "@/store/tabs";
import { cn } from "@/lib/utils";
import { requestCloseTab, requestCloseTabs } from "@/lib/close-tab";
import { MethodBadge } from "./MethodBadge";
import { KbdShortcut } from "./KbdShortcut";
import {
  InlineEditableText,
  type InlineEditableTextHandle,
} from "./InlineEditableText";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

const SPLIT_ACTIONS: { action: SplitAction; label: string; keys: string[] }[] = [
  { action: "right", label: "Split Right", keys: ["⌘", "K", "→"] },
  { action: "left", label: "Split Left", keys: ["⌘", "K", "←"] },
  { action: "up", label: "Split Up", keys: ["⌘", "K", "↑"] },
  { action: "down", label: "Split Down", keys: ["⌘", "K", "↓"] },
];

export function RequestTabs({ pane }: { pane: Pane }) {
  const tabs = useTabs((s) => s.tabs);
  const setActive = useTabs((s) => s.setActive);
  const newTab = useTabs((s) => s.newTab);
  const pinTab = useTabs((s) => s.pinTab);
  const renameTab = useTabs((s) => s.renameTab);
  const splitOpen = useTabs((s) => countPanes(s.root) > 1);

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

  const runSplit = (action: SplitAction) => useTabs.getState().splitPane(pane.id, action);

  const drafts = pane.tabIds
    .map((id) => tabs.find((t) => t.tabId === id))
    .filter((t): t is NonNullable<typeof t> => !!t);

  return (
    <div className="flex h-9 shrink-0 items-end overflow-x-auto border-b border-border bg-background">
      {drafts.map((t, idx) => {
        const active = t.tabId === pane.activeTabId;
        const canCloseOthers = drafts.length > 1;
        const canCloseRight = idx < drafts.length - 1;
        return (
          <ContextMenu key={t.tabId}>
            <ContextMenuTrigger asChild>
              <div
                onClick={() => scheduleClick(() => setActive(t.tabId))}
                onDoubleClick={() => {
                  cancelClick();
                  if (t.isPreview) {
                    setActive(t.tabId);
                    pinTab(t.tabId);
                  } else {
                    startRename(t.tabId);
                  }
                }}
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
                  className={cn("max-w-[150px] truncate", t.isPreview && "italic opacity-90")}
                />
                {t.dirty && <span className="text-primary">•</span>}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    requestCloseTab(t.tabId);
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className="ml-1 opacity-0 group-hover:opacity-100"
                >
                  <X className="h-3 w-3 text-muted-foreground" />
                </button>
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="min-w-[210px]">
              {t.isPreview && (
                <>
                  <ContextMenuItem onClick={() => pinTab(t.tabId)}>
                    Keep Open
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                </>
              )}
              <ContextMenuItem onClick={() => requestCloseTab(t.tabId)}>
                <span>Close</span>
                <KbdShortcut keys={["⌘", "W"]} className="ml-auto" />
              </ContextMenuItem>
              <ContextMenuItem
                disabled={!canCloseOthers}
                onClick={() =>
                  requestCloseTabs(
                    drafts.filter((d) => d.tabId !== t.tabId).map((d) => d.tabId),
                  )
                }
              >
                Close Others
              </ContextMenuItem>
              <ContextMenuItem
                disabled={!canCloseRight}
                onClick={() => requestCloseTabs(drafts.slice(idx + 1).map((d) => d.tabId))}
              >
                Close to the Right
              </ContextMenuItem>
              <ContextMenuItem onClick={() => requestCloseTabs(drafts.map((d) => d.tabId))}>
                Close All
              </ContextMenuItem>
              <ContextMenuSeparator />
              {SPLIT_ACTIONS.map((s) => (
                <ContextMenuItem key={s.action} onClick={() => runSplit(s.action)}>
                  <span>{s.label}</span>
                  <KbdShortcut keys={s.keys} className="ml-auto" />
                </ContextMenuItem>
              ))}
              <ContextMenuSeparator />
              <ContextMenuItem
                className="text-destructive focus:text-destructive"
                onClick={() => {
                  if (drafts.length > 0) {
                    requestCloseTabs(drafts.map((d) => d.tabId));
                  } else {
                    useTabs.getState().closePane(pane.id);
                  }
                }}
              >
                Close Pane
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        );
      })}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            title="Split Editor"
            className={cn(
              "flex h-9 w-8 shrink-0 items-center justify-center",
              splitOpen ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-elevated",
            )}
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[210px]">
          <DropdownMenuLabel className="text-[11px]">Split Editor</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {SPLIT_ACTIONS.map((s) => (
            <DropdownMenuItem key={s.action} onClick={() => runSplit(s.action)}>
              <span>{s.label}</span>
              <KbdShortcut keys={s.keys} className="ml-auto" />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        onClick={newTab}
        title="New Request (⌘ N)"
        className="flex h-9 w-9 shrink-0 items-center justify-center text-muted-foreground hover:bg-elevated"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
