import { create } from "zustand";
import { useTabs } from "./tabs";

export type SearchPane = "request" | "response";

/**
 * Coordinates ⌘F routing: tracks which pane (request body vs response) was
 * last focused/clicked, and holds per-pane "open search" callbacks so the
 * global shortcut can open the floating search in the right CodeMirror editor
 * (including across split panes).
 */
interface SearchState {
  activePane: SearchPane | null;
  setActivePane: (pane: SearchPane | null) => void;
  requestOpeners: Record<string, () => boolean>;
  responseOpeners: Record<string, () => boolean>;
  register: (pane: SearchPane, paneId: string, opener: (() => boolean) | null) => void;
  /** Open the active pane's search; returns false if there is nothing to open. */
  openActiveSearch: () => boolean;
}

export const useSearch = create<SearchState>((set, get) => ({
  activePane: null,
  setActivePane: (pane) => set({ activePane: pane }),

  requestOpeners: {},
  responseOpeners: {},

  register: (pane, paneId, opener) =>
    set((s) => {
      const map = pane === "request" ? s.requestOpeners : s.responseOpeners;
      const next = { ...map };
      if (opener) next[paneId] = opener;
      else delete next[paneId];
      return pane === "request" ? { requestOpeners: next } : { responseOpeners: next };
    }),

  openActiveSearch: () => {
    const { activePane, requestOpeners, responseOpeners } = get();
    const paneId = useTabs.getState().focusedPaneId;
    if (!activePane || !paneId) return false;
    const opener = (activePane === "request" ? requestOpeners : responseOpeners)[paneId];
    return opener ? opener() : false;
  },
}));
