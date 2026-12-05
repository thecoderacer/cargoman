import { createContext, useContext } from "react";
import {
  useTabs,
  findPaneById,
  selectActiveTabId,
  type RequestDraft,
} from "@/store/tabs";

/**
 * Scopes the request-editor components (URL bar, request config, response
 * viewer, breadcrumb) to a single pane. When null (e.g. dialogs), falls back
 * to the currently focused pane.
 */
export const PaneIdContext = createContext<string | null>(null);

export function usePaneId(): string | null {
  return useContext(PaneIdContext);
}

/** The active tab id of the pane we're rendered in (or the focused pane). */
export function useActiveTabId(): string | null {
  const paneId = useContext(PaneIdContext);
  return useTabs((s) => {
    if (paneId) return findPaneById(s.root, paneId)?.activeTabId ?? null;
    return selectActiveTabId(s);
  });
}

/** The active draft of the pane we're rendered in (or the focused pane). */
export function useActiveDraft(): RequestDraft | null {
  const paneId = useContext(PaneIdContext);
  return useTabs((s) => {
    const id = paneId
      ? (findPaneById(s.root, paneId)?.activeTabId ?? null)
      : selectActiveTabId(s);
    return id ? (s.tabs.find((t) => t.tabId === id) ?? null) : null;
  });
}
