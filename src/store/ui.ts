import { create } from "zustand";

interface UiState {
  shortcutsOpen: boolean;
  envManagerOpen: boolean;
  snippetOpen: boolean;
  aboutOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  toggleShortcuts: () => void;
  setEnvManagerOpen: (open: boolean) => void;
  setSnippetOpen: (open: boolean) => void;
  setAboutOpen: (open: boolean) => void;
}

export const useUi = create<UiState>((set) => ({
  shortcutsOpen: false,
  envManagerOpen: false,
  snippetOpen: false,
  aboutOpen: false,
  setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
  toggleShortcuts: () => set((s) => ({ shortcutsOpen: !s.shortcutsOpen })),
  setEnvManagerOpen: (open) => set({ envManagerOpen: open }),
  setSnippetOpen: (open) => set({ snippetOpen: open }),
  setAboutOpen: (open) => set({ aboutOpen: open }),
}));
