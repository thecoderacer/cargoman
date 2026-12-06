import { create } from "zustand";
import type { RequestDraft } from "./tabs";

interface UiState {
  shortcutsOpen: boolean;
  envManagerOpen: boolean;
  snippetOpen: boolean;
  aboutOpen: boolean;
  saveOpen: boolean;
  saveDraft: RequestDraft | null;
  /** tabId awaiting "save changes?" confirmation before close. */
  confirmCloseTabId: string | null;
  /** Remaining dirty tabIds queued for confirmation after confirmCloseTabId. */
  closeQueue: string[];
  /** tabId to close automatically after the Save-As dialog finishes. */
  closeAfterSave: string | null;
  setShortcutsOpen: (open: boolean) => void;
  toggleShortcuts: () => void;
  setEnvManagerOpen: (open: boolean) => void;
  setSnippetOpen: (open: boolean) => void;
  setAboutOpen: (open: boolean) => void;
  setSaveOpen: (open: boolean) => void;
  requestSaveAs: (draft: RequestDraft) => void;
  setConfirmCloseTabId: (tabId: string | null) => void;
  setCloseQueue: (tabIds: string[]) => void;
  setCloseAfterSave: (tabId: string | null) => void;
}

export const useUi = create<UiState>((set) => ({
  shortcutsOpen: false,
  envManagerOpen: false,
  snippetOpen: false,
  aboutOpen: false,
  saveOpen: false,
  saveDraft: null,
  confirmCloseTabId: null,
  closeQueue: [],
  closeAfterSave: null,
  setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
  toggleShortcuts: () => set((s) => ({ shortcutsOpen: !s.shortcutsOpen })),
  setEnvManagerOpen: (open) => set({ envManagerOpen: open }),
  setSnippetOpen: (open) => set({ snippetOpen: open }),
  setAboutOpen: (open) => set({ aboutOpen: open }),
  setSaveOpen: (open) => set({ saveOpen: open }),
  requestSaveAs: (draft) => set({ saveDraft: draft, saveOpen: true }),
  setConfirmCloseTabId: (tabId) => set({ confirmCloseTabId: tabId }),
  setCloseQueue: (tabIds) => set({ closeQueue: tabIds }),
  setCloseAfterSave: (tabId) => set({ closeAfterSave: tabId }),
}));
