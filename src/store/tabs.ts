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

interface TabsState {
  tabs: RequestDraft[];
  activeTabId: string | null;
  responses: Record<string, HttpResponse | null>;
  sending: Record<string, boolean>;

  newTab: () => string;
  openRequest: (r: RequestItem) => void;
  openDraft: (partial: Partial<RequestDraft>) => string;
  closeTab: (tabId: string) => void;
  setActive: (tabId: string) => void;
  updateActive: (patch: Partial<RequestDraft>) => void;
  renameTab: (tabId: string, name: string) => void;
  updateTabLocation: (tabId: string, collectionId: string | null, folderId: string | null) => void;
  markSaved: (tabId: string, request: RequestItem) => void;
  setClean: (tabId: string) => void;
  setResponse: (tabId: string, resp: HttpResponse | null) => void;
  setSending: (tabId: string, s: boolean) => void;
}

export const useTabs = create<TabsState>((set, get) => ({
  tabs: [],
  activeTabId: null,
  responses: {},
  sending: {},

  newTab: () => {
    const d = blankDraft();
    set((s) => ({ tabs: [...s.tabs, d], activeTabId: d.tabId }));
    return d.tabId;
  },

  openRequest: (r) => {
    const existing = get().tabs.find((t) => t.requestId === r.id);
    if (existing) {
      set({ activeTabId: existing.tabId });
      return;
    }
    const d = draftFromRequest(r);
    set((s) => ({ tabs: [...s.tabs, d], activeTabId: d.tabId }));
  },

  openDraft: (partial) => {
    const base = blankDraft();
    const d: RequestDraft = { ...base, ...partial, tabId: base.tabId };
    set((s) => ({ tabs: [...s.tabs, d], activeTabId: d.tabId }));
    return d.tabId;
  },

  closeTab: (tabId) => {
    set((s) => {
      const tabs = s.tabs.filter((t) => t.tabId !== tabId);
      const responses = { ...s.responses };
      delete responses[tabId];
      const sending = { ...s.sending };
      delete sending[tabId];
      let activeTabId = s.activeTabId;
      if (activeTabId === tabId) {
        const idx = s.tabs.findIndex((t) => t.tabId === tabId);
        const next = tabs[Math.min(idx, tabs.length - 1)];
        activeTabId = next ? next.tabId : null;
      }
      return { tabs, responses, sending, activeTabId };
    });
  },

  setActive: (tabId) => set({ activeTabId: tabId }),

  updateActive: (patch) => {
    const id = get().activeTabId;
    if (!id) return;
    set((s) => ({
      tabs: s.tabs.map((t) => (t.tabId === id ? { ...t, ...patch, dirty: true } : t)),
    }));
  },

  renameTab: (tabId, name) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.tabId === tabId ? { ...t, name, dirty: true } : t,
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
