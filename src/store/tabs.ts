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
  isPreview?: boolean;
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
    isPreview: false,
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
    isPreview: false,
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
  openRequest: (r: RequestItem, opts?: { preview?: boolean }) => void;
  openDraft: (partial: Partial<RequestDraft>) => string;
  pinTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  closeTabs: (tabIds: string[]) => void;
  reconcileWithRequests: (requests: RequestItem[]) => void;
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

// ---------------------------------------------------------------------------
// Workspace session persistence (tabs, split panes, active tabs, drafts)
// ---------------------------------------------------------------------------

const SESSION_STORAGE_KEY = "cargorust.workspaceSession";
const PERSIST_DEBOUNCE_MS = 300;

interface WorkspaceSessionSnapshot {
  version: 1;
  tabs: RequestDraft[];
  root: PaneNode;
  focusedPaneId: string | null;
}

function sanitizeBody(raw: unknown): RequestBody {
  if (raw && typeof raw === "object") {
    const b = raw as Record<string, unknown>;
    const bodyType =
      b.body_type === "json" || b.body_type === "form" || b.body_type === "none"
        ? b.body_type
        : "none";
    return {
      body_type: bodyType,
      raw: typeof b.raw === "string" ? b.raw : "",
      form_fields: Array.isArray(b.form_fields) ? (b.form_fields as KeyValue[]) : [],
    };
  }
  return { body_type: "none", raw: "", form_fields: [] };
}

function sanitizeDraft(raw: unknown): RequestDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.tabId !== "string" || !r.tabId) return null;
  const dirty = typeof r.dirty === "boolean" ? r.dirty : false;
  const authRaw = r.auth && typeof r.auth === "object" ? (r.auth as Partial<AuthConfig>) : {};
  return {
    tabId: r.tabId,
    requestId: typeof r.requestId === "string" ? r.requestId : null,
    collectionId: typeof r.collectionId === "string" ? r.collectionId : null,
    folderId: typeof r.folderId === "string" ? r.folderId : null,
    name: typeof r.name === "string" ? r.name : "Untitled Request",
    method: typeof r.method === "string" ? r.method : "GET",
    url: typeof r.url === "string" ? r.url : "",
    queryParams: Array.isArray(r.queryParams) ? (r.queryParams as KeyValue[]) : [],
    headers: Array.isArray(r.headers) ? (r.headers as KeyValue[]) : [],
    body: sanitizeBody(r.body),
    auth: { ...defaultAuth(), ...authRaw },
    verifySsl: typeof r.verifySsl === "boolean" ? r.verifySsl : true,
    dirty,
    isPreview: dirty ? false : Boolean(r.isPreview),
  };
}

function sanitizePaneNode(
  raw: unknown,
  validTabIds: Set<string>,
  seenTabIds: Set<string>,
): PaneNode | null {
  if (!raw || typeof raw !== "object") return null;
  const node = raw as Record<string, unknown>;
  if (node.type === "pane") {
    const id = typeof node.id === "string" && node.id ? node.id : uid();
    const rawIds = Array.isArray(node.tabIds) ? node.tabIds : [];
    const tabIds: string[] = [];
    for (const item of rawIds) {
      if (typeof item === "string" && validTabIds.has(item) && !seenTabIds.has(item)) {
        seenTabIds.add(item);
        tabIds.push(item);
      }
    }
    if (tabIds.length === 0) return null;
    const activeTabId =
      typeof node.activeTabId === "string" && tabIds.includes(node.activeTabId)
        ? node.activeTabId
        : (tabIds[0] ?? null);
    return { type: "pane", id, tabIds, activeTabId };
  }
  if (node.type === "split") {
    const id = typeof node.id === "string" && node.id ? node.id : uid();
    const direction: SplitDirection =
      node.direction === "vertical" ? "vertical" : "horizontal";
    const firstSize =
      typeof node.firstSize === "number" && node.firstSize >= 10 && node.firstSize <= 90
        ? node.firstSize
        : 50;
    const first = sanitizePaneNode(node.first, validTabIds, seenTabIds);
    const second = sanitizePaneNode(node.second, validTabIds, seenTabIds);
    if (!first) return second;
    if (!second) return first;
    return { type: "split", id, direction, first, second, firstSize };
  }
  return null;
}

function readStoredSession(): {
  tabs: RequestDraft[];
  root: PaneNode;
  focusedPaneId: string | null;
} {
  const emptyPane = makePane();
  const empty = { tabs: [], root: emptyPane, focusedPaneId: emptyPane.id };
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<WorkspaceSessionSnapshot> | null;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.tabs)) return empty;

    const tabs: RequestDraft[] = [];
    const validTabIds = new Set<string>();
    for (const item of parsed.tabs) {
      const d = sanitizeDraft(item);
      if (d && !validTabIds.has(d.tabId)) {
        validTabIds.add(d.tabId);
        tabs.push(d);
      }
    }
    if (tabs.length === 0) return empty;

    const seenTabIds = new Set<string>();
    let root = sanitizePaneNode(parsed.root, validTabIds, seenTabIds);
    let finalTabs = tabs;
    if (!root) {
      const tabIds = tabs.map((t) => t.tabId);
      root = { type: "pane", id: uid(), tabIds, activeTabId: tabIds[0] ?? null };
    } else {
      finalTabs = tabs.filter((t) => seenTabIds.has(t.tabId));
    }

    const focusedPaneId =
      typeof parsed.focusedPaneId === "string" && findPaneById(root, parsed.focusedPaneId)
        ? parsed.focusedPaneId
        : (findFirstPane(root)?.id ?? null);

    return { tabs: finalTabs, root, focusedPaneId };
  } catch {
    return empty;
  }
}

const initialSession = readStoredSession();

export const useTabs = create<TabsState>((set, get) => ({
  tabs: initialSession.tabs,
  responses: {},
  sending: {},
  root: initialSession.root,
  focusedPaneId: initialSession.focusedPaneId,

  newTab: () => {
    const d: RequestDraft = { ...blankDraft(), isPreview: false };
    set((s) => {
      const paneId = focusedPaneIdOf(s);
      if (!paneId) return { tabs: [...s.tabs, d] };
      const pane = findPaneById(s.root, paneId);
      const paneTabSet = pane ? new Set(pane.tabIds) : null;
      const tabs = [
        ...s.tabs.map((t) =>
          paneTabSet?.has(t.tabId) && t.isPreview ? { ...t, isPreview: false } : t,
        ),
        d,
      ];
      return {
        tabs,
        root: updatePane(s.root, paneId, (p) => ({
          ...p,
          tabIds: [...p.tabIds, d.tabId],
          activeTabId: d.tabId,
        })),
      };
    });
    return d.tabId;
  },

  openRequest: (r, opts) => {
    const preview = opts?.preview ?? true;
    const existing = get().tabs.find((t) => t.requestId === r.id);
    if (existing) {
      set((s) => {
        const pane = findPaneOfTab(s.root, existing.tabId);
        const tabs =
          !preview && existing.isPreview
            ? s.tabs.map((t) => (t.tabId === existing.tabId ? { ...t, isPreview: false } : t))
            : s.tabs;
        if (!pane) return tabs === s.tabs ? {} : { tabs };
        return {
          tabs,
          focusedPaneId: pane.id,
          root: updatePane(s.root, pane.id, (p) => ({ ...p, activeTabId: existing.tabId })),
        };
      });
      return;
    }
    const d: RequestDraft = { ...draftFromRequest(r), isPreview: preview };
    set((s) => {
      const paneId = focusedPaneIdOf(s);
      if (!paneId) return { tabs: [...s.tabs, d] };
      const pane = findPaneById(s.root, paneId);
      if (preview && pane) {
        const previewTab = pane.tabIds
          .map((id) => s.tabs.find((t) => t.tabId === id))
          .find((t): t is RequestDraft => !!t && !!t.isPreview && !t.dirty);
        if (previewTab) {
          const responses = { ...s.responses };
          delete responses[previewTab.tabId];
          const sending = { ...s.sending };
          delete sending[previewTab.tabId];
          return {
            tabs: s.tabs.map((t) => (t.tabId === previewTab.tabId ? d : t)),
            responses,
            sending,
            root: updatePane(s.root, paneId, (p) => ({
              ...p,
              tabIds: p.tabIds.map((id) => (id === previewTab.tabId ? d.tabId : id)),
              activeTabId: d.tabId,
            })),
          };
        }
      }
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
    const d: RequestDraft = {
      ...base,
      ...partial,
      tabId: base.tabId,
      isPreview: partial.isPreview ?? false,
    };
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

  pinTab: (tabId) => {
    set((s) => {
      const target = s.tabs.find((t) => t.tabId === tabId);
      if (!target?.isPreview) return {};
      return {
        tabs: s.tabs.map((t) => (t.tabId === tabId ? { ...t, isPreview: false } : t)),
      };
    });
  },

  closeTab: (tabId) => {
    get().closeTabs([tabId]);
  },

  closeTabs: (tabIds) => {
    if (tabIds.length === 0) return;
    const toRemove = new Set(tabIds);
    set((s) => {
      const tabs = s.tabs.filter((t) => !toRemove.has(t.tabId));
      const responses = { ...s.responses };
      const sending = { ...s.sending };
      for (const id of toRemove) {
        delete responses[id];
        delete sending[id];
      }

      const pruneNode = (node: PaneNode): PaneNode | null => {
        if (node.type === "pane") {
          const nextIds = node.tabIds.filter((id) => !toRemove.has(id));
          if (nextIds.length === 0) return null;
          let nextActive = node.activeTabId;
          if (!nextActive || toRemove.has(nextActive) || !nextIds.includes(nextActive)) {
            const oldIdx = node.activeTabId ? node.tabIds.indexOf(node.activeTabId) : 0;
            nextActive = nextIds[Math.min(Math.max(oldIdx, 0), nextIds.length - 1)] ?? null;
          }
          return { ...node, tabIds: nextIds, activeTabId: nextActive };
        }
        const first = pruneNode(node.first);
        const second = pruneNode(node.second);
        if (first === null) return second;
        if (second === null) return first;
        return { ...node, first, second };
      };

      const root = pruneNode(s.root) ?? makePane();
      const focusedPaneId =
        s.focusedPaneId && findPaneById(root, s.focusedPaneId)
          ? s.focusedPaneId
          : (findFirstPane(root)?.id ?? null);
      return { tabs, responses, sending, root, focusedPaneId };
    });
  },

  reconcileWithRequests: (requests) => {
    const byId = new Map(requests.map((r) => [r.id, r]));
    set((s) => {
      let changed = false;
      const tabs = s.tabs.map((t) => {
        if (!t.requestId) return t;
        const req = byId.get(t.requestId);
        if (!req) {
          // Request was deleted externally: preserve user state as an unsaved draft tab.
          changed = true;
          return {
            ...t,
            requestId: null,
            collectionId: null,
            folderId: null,
            dirty: true,
            isPreview: false,
          };
        }
        if (t.dirty) {
          if (t.collectionId !== req.collection_id || t.folderId !== req.folder_id) {
            changed = true;
            return {
              ...t,
              collectionId: req.collection_id,
              folderId: req.folder_id,
            };
          }
          return t;
        }
        const fresh = draftFromRequest(req);
        const same =
          t.collectionId === fresh.collectionId &&
          t.folderId === fresh.folderId &&
          t.name === fresh.name &&
          t.method === fresh.method &&
          t.url === fresh.url &&
          JSON.stringify(t.queryParams) === JSON.stringify(fresh.queryParams) &&
          JSON.stringify(t.headers) === JSON.stringify(fresh.headers) &&
          JSON.stringify(t.body) === JSON.stringify(fresh.body) &&
          JSON.stringify(t.auth) === JSON.stringify(fresh.auth);
        if (same) return t;
        changed = true;
        return {
          ...fresh,
          tabId: t.tabId,
          verifySsl: t.verifySsl,
          dirty: false,
          isPreview: t.isPreview,
        };
      });
      return changed ? { tabs } : {};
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
        extraTab = { ...src, tabId: uid(), requestId: null, isPreview: false };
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
      tabs: s.tabs.map((t) =>
        t.tabId === id ? { ...t, ...patch, dirty: true, isPreview: false } : t,
      ),
    }));
  },

  renameTab: (tabId, name) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.tabId === tabId ? { ...t, name, dirty: true, isPreview: false } : t,
      ),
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
              isPreview: false,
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

let persistTimer: number | null = null;

function writeSessionSnapshot() {
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    const { tabs, root, focusedPaneId } = useTabs.getState();
    const snapshot: WorkspaceSessionSnapshot = {
      version: 1,
      tabs,
      root,
      focusedPaneId,
    };
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    /* ignore storage errors */
  }
}

function scheduleSessionPersist() {
  if (persistTimer !== null) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(writeSessionSnapshot, PERSIST_DEBOUNCE_MS);
}

if (typeof window !== "undefined") {
  useTabs.subscribe((state, prevState) => {
    if (
      state.tabs !== prevState.tabs ||
      state.root !== prevState.root ||
      state.focusedPaneId !== prevState.focusedPaneId
    ) {
      scheduleSessionPersist();
    }
  });
  window.addEventListener("beforeunload", writeSessionSnapshot);
}
