import { create } from "zustand";
import { api } from "@/lib/tauri";
import { useTabs } from "./tabs";
import type {
  Collection,
  Environment,
  Folder,
  HistoryEntry,
  RequestItem,
  Variable,
} from "@/lib/types";

interface DataState {
  collections: Collection[];
  folders: Folder[];
  requests: RequestItem[];
  environments: Environment[];
  history: HistoryEntry[];
  activeEnvironmentId: string | null;
  loaded: boolean;

  refresh: () => Promise<void>;
  refreshCollections: () => Promise<void>;
  refreshEnvironments: () => Promise<void>;
  refreshHistory: () => Promise<void>;
  setActiveEnvironment: (id: string | null) => void;

  createCollection: (name: string) => Promise<Collection>;
  renameCollection: (id: string, name: string) => Promise<void>;
  deleteCollection: (id: string) => Promise<void>;
  createFolder: (collectionId: string, parentFolderId: string | null, name: string) => Promise<Folder>;
  renameFolder: (id: string, name: string) => Promise<void>;
  deleteFolder: (id: string) => Promise<void>;
  createRequest: (collectionId: string, folderId: string | null, name: string) => Promise<RequestItem>;
  renameRequest: (id: string, name: string) => Promise<void>;
  deleteRequest: (id: string) => Promise<void>;
  duplicateRequest: (id: string) => Promise<void>;
  moveRequest: (
    id: string,
    targetCollectionId: string,
    targetFolderId: string | null,
    newSortOrder: number,
  ) => Promise<void>;
  moveFolder: (
    folderId: string,
    targetCollectionId: string,
    targetParentFolderId: string | null,
    newSortOrder: number,
  ) => Promise<void>;

  createEnvironment: (name: string) => Promise<Environment>;
  renameEnvironment: (id: string, name: string) => Promise<void>;
  deleteEnvironment: (id: string) => Promise<void>;
  updateEnvironmentVariables: (id: string, variables: Variable[]) => Promise<void>;

  clearHistory: () => Promise<void>;
  deleteHistory: (id: string) => Promise<void>;
}

export const useData = create<DataState>((set, get) => ({
  collections: [],
  folders: [],
  requests: [],
  environments: [],
  history: [],
  activeEnvironmentId: null,
  loaded: false,

  refresh: async () => {
    const [collections, environments, history] = await Promise.all([
      api.listCollections(),
      api.listEnvironments(),
      api.listHistory(),
    ]);
    const folders: Folder[] = [];
    const requests: RequestItem[] = [];
    for (const c of collections) {
      folders.push(...(await api.listFolders(c.id)));
      requests.push(...(await api.listRequests(c.id)));
    }
    set({ collections, folders, requests, environments, history, loaded: true });
  },

  refreshCollections: async () => {
    const collections = await api.listCollections();
    const folders: Folder[] = [];
    const requests: RequestItem[] = [];
    for (const c of collections) {
      folders.push(...(await api.listFolders(c.id)));
      requests.push(...(await api.listRequests(c.id)));
    }
    set({ collections, folders, requests });
  },

  refreshEnvironments: async () => {
    const environments = await api.listEnvironments();
    set({ environments });
  },

  refreshHistory: async () => {
    const history = await api.listHistory();
    set({ history });
  },

  setActiveEnvironment: (id) => set({ activeEnvironmentId: id }),

  createCollection: async (name) => {
    const c = await api.createCollection(name);
    await get().refreshCollections();
    return c;
  },
  renameCollection: async (id, name) => {
    await api.renameCollection(id, name);
    await get().refreshCollections();
  },
  deleteCollection: async (id) => {
    await api.deleteCollection(id);
    await get().refreshCollections();
  },
  createFolder: async (collectionId, parentFolderId, name) => {
    const f = await api.createFolder(collectionId, parentFolderId, name);
    await get().refreshCollections();
    return f;
  },
  renameFolder: async (id, name) => {
    await api.renameFolder(id, name);
    await get().refreshCollections();
  },
  deleteFolder: async (id) => {
    await api.deleteFolder(id);
    await get().refreshCollections();
  },
  createRequest: async (collectionId, folderId, name) => {
    const r = await api.createRequest(collectionId, folderId, name, "GET", "");
    await get().refreshCollections();
    return r;
  },
  renameRequest: async (id, name) => {
    await api.renameRequest(id, name);
    await get().refreshCollections();
  },
  deleteRequest: async (id) => {
    await api.deleteRequest(id);
    await get().refreshCollections();
  },
  duplicateRequest: async (id) => {
    await api.duplicateRequest(id);
    await get().refreshCollections();
  },
  moveRequest: async (id, targetCollectionId, targetFolderId, newSortOrder) => {
    await api.moveRequest(id, targetCollectionId, targetFolderId, newSortOrder);
    await get().refreshCollections();
    const tab = useTabs.getState().tabs.find((t) => t.requestId === id);
    if (tab) {
      useTabs.getState().updateTabLocation(tab.tabId, targetCollectionId, targetFolderId);
    }
  },
  moveFolder: async (folderId, targetCollectionId, targetParentFolderId, newSortOrder) => {
    await api.moveFolder(folderId, targetCollectionId, targetParentFolderId, newSortOrder);
    await get().refreshCollections();
  },

  createEnvironment: async (name) => {
    const e = await api.createEnvironment(name);
    await get().refreshEnvironments();
    return e;
  },
  renameEnvironment: async (id, name) => {
    await api.renameEnvironment(id, name);
    await get().refreshEnvironments();
  },
  deleteEnvironment: async (id) => {
    await api.deleteEnvironment(id);
    if (get().activeEnvironmentId === id) set({ activeEnvironmentId: null });
    await get().refreshEnvironments();
  },
  updateEnvironmentVariables: async (id, variables) => {
    await api.updateEnvironmentVariables(id, JSON.stringify(variables));
    await get().refreshEnvironments();
  },

  clearHistory: async () => {
    await api.clearHistory();
    await get().refreshHistory();
  },
  deleteHistory: async (id) => {
    await api.deleteHistory(id);
    await get().refreshHistory();
  },
}));
