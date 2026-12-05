import { create } from "zustand";

export type PaneLayout = "top-bottom" | "left-right" | "right-left";

const STORAGE_KEY = "cargorust.paneLayout";

const ORDER: PaneLayout[] = ["top-bottom", "left-right", "right-left"];

function readStored(): PaneLayout {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "top-bottom" || v === "left-right" || v === "right-left") return v;
  } catch {
    /* ignore */
  }
  return "top-bottom";
}

interface LayoutState {
  paneLayout: PaneLayout;
  setPaneLayout: (layout: PaneLayout) => void;
  cyclePaneLayout: () => void;
}

export const useLayout = create<LayoutState>((set, get) => ({
  paneLayout: readStored(),

  setPaneLayout: (layout) => {
    try {
      localStorage.setItem(STORAGE_KEY, layout);
    } catch {
      /* ignore */
    }
    set({ paneLayout: layout });
  },

  cyclePaneLayout: () => {
    const current = get().paneLayout;
    const next = ORDER[(ORDER.indexOf(current) + 1) % ORDER.length];
    get().setPaneLayout(next);
  },
}));
