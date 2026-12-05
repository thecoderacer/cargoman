import { create } from "zustand";

export type SortMode = "default" | "az" | "za";

const SORT_KEY = "cargorust.collectionSort";

function readSort(): SortMode {
  try {
    const v = localStorage.getItem(SORT_KEY);
    if (v === "default" || v === "az" || v === "za") return v;
  } catch {
    /* ignore */
  }
  return "default";
}

interface TreeState {
  /** Ids of collapsed collections/folders in the Collections sidebar tree. */
  collapsed: Set<string>;
  sortMode: SortMode;
  setCollapsed: (updater: (prev: Set<string>) => Set<string>) => void;
  setSortMode: (mode: SortMode) => void;
}

export const useTree = create<TreeState>((set) => ({
  collapsed: new Set(),
  sortMode: readSort(),
  setCollapsed: (updater) => set((s) => ({ collapsed: updater(s.collapsed) })),
  setSortMode: (mode) => {
    try {
      localStorage.setItem(SORT_KEY, mode);
    } catch {
      /* ignore */
    }
    set({ sortMode: mode });
  },
}));
