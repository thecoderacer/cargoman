import { useTabs } from "@/store/tabs";
import { useUi } from "@/store/ui";

/** Close a tab, prompting first when it has unsaved (dirty) changes. */
export function requestCloseTab(tabId: string) {
  const draft = useTabs.getState().tabs.find((t) => t.tabId === tabId);
  if (draft?.dirty) {
    useUi.getState().setConfirmCloseTabId(tabId);
  } else {
    useTabs.getState().closeTab(tabId);
  }
}
