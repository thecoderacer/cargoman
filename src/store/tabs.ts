import { create } from "zustand";
import { uid } from "@/lib/format";
import {
  defaultAuth,
  type AuthConfig,
  type HttpResponse,
  type KeyValue,
  type RequestBody,
  type RequestItem,
} from "@/lib/types";

export interface RequestDraft {
  tabId: string;
  requestId: string | null;
  collectionId: string | null;
  folderId: string | null;
  name: string;
  method: string;
  url: string;
  queryParams: KeyValue[];
  headers: KeyValue[];
  body: RequestBody;
  auth: AuthConfig;
  verifySsl: boolean;
  dirty: boolean;
}

function safeParse<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

function parseBody(bodyType: string, content: string): RequestBody {
  if (bodyType === "json") return { body_type: "json", raw: content, form_fields: [] };
  if (bodyType === "form")
    return { body_type: "form", raw: "", form_fields: safeParse<KeyValue[]>(content, []) };
  return { body_type: "none", raw: "", form_fields: [] };
}

function blankDraft(): RequestDraft {
  return {
    tabId: uid(),
    requestId: null,
    collectionId: null,
    folderId: null,
    name: "Untitled Request",
    method: "GET",
    url: "",
    queryParams: [],
    headers: [],
    body: { body_type: "none", raw: "", form_fields: [] },
    auth: defaultAuth(),
    verifySsl: true,
    dirty: false,
  };
}

function draftFromRequest(r: RequestItem): RequestDraft {
  return {
    tabId: uid(),
    requestId: r.id,
    collectionId: r.collection_id,
    folderId: r.folder_id,
    name: r.name,
    method: r.method,
    url: r.url,
    queryParams: safeParse<KeyValue[]>(r.query_params_json, []),
    headers: safeParse<KeyValue[]>(r.headers_json, []),
    body: parseBody(r.body_type, r.body_content),
    auth: { ...defaultAuth(), ...safeParse<Partial<AuthConfig>>(r.auth_json, {}) },
    verifySsl: true,
    dirty: false,
  };
}

// ---------------------------------------------------------------------------
// Pane tree (VS Code-style editor groups)
// ---------------------------------------------------------------------------

export type SplitDirection = "horizontal" | "vertical";
export type SplitAction = "right" | "left" | "up" | "down";

export interface Pane {
  type: "pane";
  id: string;
  tabIds: string[];
  activeTabId: string | null;
}

export interface PaneSplit {
  type: "split";
  id: string;
  direction: SplitDirection;
  first: PaneNode;
  second: PaneNode;
  firstSize: number;
}

export type PaneNode = Pane | PaneSplit;

export function findPaneById(node: PaneNode, id: string): Pane | null {
  if (node.type === "pane") return node.id === id ? node : null;
  return findPaneById(node.first, id) ?? findPaneById(node.second, id);
}

export function countPanes(node: PaneNode): number {
  if (node.type === "pane") return 1;
  return countPanes(node.first) + countPanes(node.second);
}

function findPaneOfTab(node: PaneNode, tabId: string): Pane | null {
  if (node.type === "pane") return node.tabIds.includes(tabId) ? node : null;
  return findPaneOfTab(node.first, tabId) ?? findPaneOfTab(node.second, tabId);
}

function findFirstPane(node: PaneNode): Pane | null {
  if (node.type === "pane") return node;
  return findFirstPane(node.first) ?? findFirstPane(node.second);
}

function replacePane(node: PaneNode, paneId: string, replacement: PaneNode): PaneNode {
  if (node.type === "pane") return node.id === paneId ? replacement : node;
  return {
    ...node,
    first: replacePane(node.first, paneId, replacement),
    second: replacePane(node.second, paneId, replacement),
  };
}

function removePane(node: PaneNode, paneId: string): PaneNode | null {
  if (node.type === "pane") return node.id === paneId ? null : node;
  const first = removePane(node.first, paneId);
  const second = removePane(node.second, paneId);
  if (first === null) return second;
  if (second === null) return first;
  return { ...node, first, second };
}

function updatePane(node: PaneNode, paneId: string, updater: (p: Pane) => Pane): PaneNode {
  if (node.type === "pane") return node.id === paneId ? updater(node) : node;
  return {
    ...node,
    first: updatePane(node.first, paneId, updater),
    second: updatePane(node.second, paneId, updater),
  };
}

function makePane(): Pane {
  return { type: "pane", id: uid(), tabIds: [], activeTabId: null };
}

interface TabsState {
  tabs: RequestDraft[];
  responses: Record<string, HttpResponse | null>;
  sending: Record<string, boolean>;
  root: PaneNode;
  focusedPaneId: string | null;

  newTab: () => string;
  openRequest: (r: RequestItem) => void;
  openDraft: (partial: Partial<RequestDraft>) => string;
  closeTab: (tabId: string) => void;
  setActive: (tabId: string) => void;
  focusPane: (paneId: string) => void;
  splitFocused: (action: SplitAction) => void;
  splitPane: (paneId: string, action: SplitAction) => void;
  closePane: (paneId: string) => void;
  updateActive: (patch: Partial<RequestDraft>) => void;
  renameTab: (tabId: string, name: string) => void;
  updateTabLocation: (tabId: string, collectionId: string | null, folderId: string | null) => void;
  markSaved: (tabId: string, request: RequestItem) => void;
  setClean: (tabId: string) => void;
  setResponse: (tabId: string, resp: HttpResponse | null) => void;
  setSending: (tabId: string, s: boolean) => void;
}

/** The active tab of the currently focused pane (used by non-pane-scoped code). */
export function selectActiveTabId(s: TabsState): string | null {
  const p = s.focusedPaneId ? findPaneById(s.root, s.focusedPaneId) : null;
  return p?.activeTabId ?? null;
}

function focusedPaneIdOf(s: TabsState): string | null {
  if (s.focusedPaneId && findPaneById(s.root, s.focusedPaneId)) return s.focusedPaneId;
  return findFirstPane(s.root)?.id ?? null;
}

const initialPane = makePane();

export const useTabs = create<TabsState>((set, get) => ({
  tabs: [],
  responses: {},
  sending: {},
  root: initialPane,
  focusedPaneId: initialPane.id,

  newTab: () => {
    const d = blankDraft();
    set((s) => {
      const paneId = focusedPaneIdOf(s);
      if (!paneId) return { tabs: [...s.tabs, d] };
      return {
        tabs: [...s.tabs, d],
        root: updatePane(s.root, paneId, (p) => ({
          ...p,
          tabIds: [...p.tabIds, d.tabId],
          activeTabId: d.tabId,
        })),
      };
    });
    return d.tabId;
  },

  openRequest: (r) => {
    const existing = get().tabs.find((t) => t.requestId === r.id);
    if (existing) {
      set((s) => {
        const pane = findPaneOfTab(s.root, existing.tabId);
        if (!pane) return {};
        return {
          focusedPaneId: pane.id,
          root: updatePane(s.root, pane.id, (p) => ({ ...p, activeTabId: existing.tabId })),
        };
      });
      return;
    }
    const d = draftFromRequest(r);
    set((s) => {
      const paneId = focusedPaneIdOf(s);
      if (!paneId) return { tabs: [...s.tabs, d] };
      return {
        tabs: [...s.tabs, d],
        root: updatePane(s.root, paneId, (p) => ({
          ...p,
          tabIds: [...p.tabIds, d.tabId],
          activeTabId: d.tabId,
        })),
      };
    });
  },

  openDraft: (partial) => {
    const base = blankDraft();
    const d: RequestDraft = { ...base, ...partial, tabId: base.tabId };
    set((s) => {
      const paneId = focusedPaneIdOf(s);
      if (!paneId) return { tabs: [...s.tabs, d] };
      return {
        tabs: [...s.tabs, d],
        root: updatePane(s.root, paneId, (p) => ({
          ...p,
          tabIds: [...p.tabIds, d.tabId],
          activeTabId: d.tabId,
        })),
      };
    });
    return d.tabId;
  },

  closeTab: (tabId) => {
    set((s) => {
      const tabs = s.tabs.filter((t) => t.tabId !== tabId);
      const responses = { ...s.responses };
      delete responses[tabId];
      const sending = { ...s.sending };
      delete sending[tabId];
      let root = s.root;
      let focusedPaneId = s.focusedPaneId;
      const pane = findPaneOfTab(s.root, tabId);
      if (pane) {
        const newTabIds = pane.tabIds.filter((id) => id !== tabId);
        if (newTabIds.length === 0) {
          root = removePane(s.root, pane.id) ?? makePane();
          if (focusedPaneId === pane.id) focusedPaneId = findFirstPane(root)?.id ?? null;
        } else {
          const idx = pane.tabIds.indexOf(tabId);
          const newActive =
            pane.activeTabId === tabId
              ? (newTabIds[Math.min(idx, newTabIds.length - 1)] ?? null)
              : pane.activeTabId;
          root = updatePane(s.root, pane.id, (p) => ({
            ...p,
            tabIds: newTabIds,
            activeTabId: newActive,
          }));
        }
      }
      return { tabs, responses, sending, root, focusedPaneId };
    });
  },

  setActive: (tabId) => {
    set((s) => {
      const pane = findPaneOfTab(s.root, tabId);
      if (!pane) return {};
      return {
        focusedPaneId: pane.id,
        root: updatePane(s.root, pane.id, (p) => ({ ...p, activeTabId: tabId })),
      };
    });
  },

  focusPane: (paneId) => {
    if (get().focusedPaneId !== paneId && findPaneById(get().root, paneId)) {
      set({ focusedPaneId: paneId });
    }
  },

  splitFocused: (action) => {
    const paneId = get().focusedPaneId;
    if (paneId) get().splitPane(paneId, action);
  },

  splitPane: (paneId, action) => {
    set((s) => {
      const pane = findPaneById(s.root, paneId);
      if (!pane || !pane.activeTabId) return {};
      const activeTabId = pane.activeTabId;
      const src = s.tabs.find((t) => t.tabId === activeTabId);
      if (!src) return {};

      // The active tab moves into the new pane; if that would empty the source
      // pane, duplicate it instead so both panes keep an active request.
      let newTabId = activeTabId;
      let extraTab: RequestDraft | null = null;
      let sourceTabIds = pane.tabIds.filter((id) => id !== activeTabId);
      let sourceActive: string | null;
      if (sourceTabIds.length === 0) {
        extraTab = { ...src, tabId: uid(), requestId: null };
        newTabId = extraTab.tabId;
        sourceTabIds = pane.tabIds;
        sourceActive = pane.activeTabId;
      } else {
        sourceActive = sourceTabIds[0] ?? null;
      }

      const newPane: Pane = { type: "pane", id: uid(), tabIds: [newTabId], activeTabId: newTabId };
      const sourcePane: Pane = { ...pane, tabIds: sourceTabIds, activeTabId: sourceActive };

      let first: PaneNode;
      let second: PaneNode;
      let direction: SplitDirection;
      switch (action) {
        case "right":
          direction = "horizontal";
          first = sourcePane;
          second = newPane;
          break;
        case "left":
          direction = "horizontal";
          first = newPane;
          second = sourcePane;
          break;
        case "up":
          direction = "vertical";
          first = newPane;
          second = sourcePane;
          break;
        case "down":
          direction = "vertical";
          first = sourcePane;
          second = newPane;
          break;
      }
      const splitNode: PaneSplit = {
        type: "split",
        id: uid(),
        direction,
        first,
        second,
        firstSize: 50,
      };
      const tabs = extraTab ? [...s.tabs, extraTab] : s.tabs;
      return {
        tabs,
        root: replacePane(s.root, pane.id, splitNode),
        focusedPaneId: newPane.id,
      };
    });
  },

  closePane: (paneId) => {
    set((s) => {
      const pane = findPaneById(s.root, paneId);
      const removed = pane?.tabIds ?? [];
      const tabs = s.tabs.filter((t) => !removed.includes(t.tabId));
      const responses = { ...s.responses };
      const sending = { ...s.sending };
      for (const id of removed) {
        delete responses[id];
        delete sending[id];
      }
      const root = removePane(s.root, paneId) ?? makePane();
      const focusedPaneId =
        s.focusedPaneId === paneId ? (findFirstPane(root)?.id ?? null) : s.focusedPaneId;
      return { tabs, responses, sending, root, focusedPaneId };
    });
  },

  updateActive: (patch) => {
    const id = selectActiveTabId(get());
    if (!id) return;
    set((s) => ({
      tabs: s.tabs.map((t) => (t.tabId === id ? { ...t, ...patch, dirty: true } : t)),
    }));
  },

  renameTab: (tabId, name) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.tabId === tabId ? { ...t, name, dirty: true } : t)),
    })),

  updateTabLocation: (tabId, collectionId, folderId) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.tabId === tabId ? { ...t, collectionId, folderId } : t,
      ),
    })),

  markSaved: (tabId, request) => {
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.tabId === tabId
          ? {
              ...t,
              requestId: request.id,
              collectionId: request.collection_id,
              folderId: request.folder_id,
              dirty: false,
            }
          : t,
      ),
    }));
  },

  setClean: (tabId) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.tabId === tabId ? { ...t, dirty: false } : t)),
    })),

  setResponse: (tabId, resp) =>
    set((s) => ({ responses: { ...s.responses, [tabId]: resp } })),

  setSending: (tabId, s) =>
    set((st) => ({ sending: { ...st.sending, [tabId]: s } })),
}));
