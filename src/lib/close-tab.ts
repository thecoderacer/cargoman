import { useTabs } from "@/store/tabs";
import { useUi } from "@/store/ui";

/** Close a tab, prompting first when it has unsaved (dirty) changes. */
export function requestCloseTab(tabId: string) {
  requestCloseTabs([tabId]);
}

/**
 * Close a list of tabs: clean tabs close immediately, while dirty tabs are
 * prompted sequentially using the unsaved-changes dialog.
 */
export function requestCloseTabs(tabIds: string[]) {
  if (tabIds.length === 0) return;
  const tabs = useTabs.getState().tabs;
  const cleanIds: string[] = [];
  const dirtyIds: string[] = [];
  for (const id of tabIds) {
    const draft = tabs.find((t) => t.tabId === id);
    if (!draft) continue;
    if (draft.dirty) dirtyIds.push(id);
    else cleanIds.push(id);
  }
  if (cleanIds.length > 0) {
    useTabs.getState().closeTabs(cleanIds);
  }
  if (dirtyIds.length > 0) {
    const [first, ...rest] = dirtyIds;
    useUi.getState().setCloseQueue(rest);
    useUi.getState().setConfirmCloseTabId(first);
  }
}

/** Advance to the next dirty tab in the close queue, closing any clean ones along the way. */
export function advanceCloseQueue() {
  const ui = useUi.getState();
  const queue = [...ui.closeQueue];
  while (queue.length > 0) {
    const nextId = queue.shift()!;
    const draft = useTabs.getState().tabs.find((t) => t.tabId === nextId);
    if (!draft) continue;
    if (!draft.dirty) {
      useTabs.getState().closeTab(nextId);
      continue;
    }
    ui.setCloseQueue(queue);
    ui.setConfirmCloseTabId(nextId);
    return;
  }
  ui.setCloseQueue([]);
  ui.setConfirmCloseTabId(null);
}

/** Abort any remaining pending close confirmations. */
export function cancelCloseQueue() {
  const ui = useUi.getState();
  ui.setCloseQueue([]);
  ui.setConfirmCloseTabId(null);
  ui.setCloseAfterSave(null);
}
