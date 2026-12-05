import { invoke } from "@tauri-apps/api/core";
import type {
  AuthConfig,
  Collection,
  Environment,
  Folder,
  HistoryEntry,
  HttpRequestInput,
  HttpResponse,
  ImportSummary,
  ParsedCurl,
  RequestItem,
  TrashEntry,
} from "./types";

// NOTE: top-level command *arguments* use camelCase (Tauri converts snake_case
// Rust params), while nested struct *fields* use the Rust snake_case names.

export const api = {
  // HTTP
  executeHttpRequest: (input: HttpRequestInput) =>
    invoke<HttpResponse>("execute_http_request", { input }),
  parseCurl: (command: string) => invoke<ParsedCurl>("parse_curl", { command }),

  // Collections
  listCollections: () => invoke<Collection[]>("list_collections"),
  createCollection: (name: string, description?: string) =>
    invoke<Collection>("create_collection", { name, description }),
  renameCollection: (id: string, name: string) =>
    invoke<void>("rename_collection", { id, name }),
  trashCollection: (id: string) => invoke<TrashEntry>("trash_collection", { id }),

  // Folders
  listFolders: (collectionId: string) =>
    invoke<Folder[]>("list_folders", { collectionId }),
  createFolder: (collectionId: string, parentFolderId: string | null, name: string) =>
    invoke<Folder>("create_folder", { collectionId, parentFolderId, name }),
  renameFolder: (id: string, name: string) => invoke<void>("rename_folder", { id, name }),
  trashFolder: (id: string) => invoke<TrashEntry>("trash_folder", { id }),

  // Requests
  listRequests: (collectionId: string) =>
    invoke<RequestItem[]>("list_requests", { collectionId }),
  createRequest: (
    collectionId: string,
    folderId: string | null,
    name: string,
    method: string,
    url: string,
  ) => invoke<RequestItem>("create_request", { collectionId, folderId, name, method, url }),
  updateRequest: (args: {
    id: string;
    name: string;
    method: string;
    url: string;
    queryParamsJson: string;
    headersJson: string;
    bodyType: string;
    bodyContent: string;
    authJson: string;
  }) =>
    invoke<void>("update_request", {
      id: args.id,
      name: args.name,
      method: args.method,
      url: args.url,
      queryParamsJson: args.queryParamsJson,
      headersJson: args.headersJson,
      bodyType: args.bodyType,
      bodyContent: args.bodyContent,
      authJson: args.authJson,
    }),
  renameRequest: (id: string, name: string) => invoke<void>("rename_request", { id, name }),
  moveRequest: (
    requestId: string,
    targetCollectionId: string,
    targetFolderId: string | null,
    newSortOrder: number,
  ) =>
    invoke<void>("move_request", {
      requestId,
      targetCollectionId,
      targetFolderId,
      newSortOrder,
    }),
  moveFolder: (
    folderId: string,
    targetCollectionId: string,
    targetParentFolderId: string | null,
    newSortOrder: number,
  ) =>
    invoke<void>("move_folder", {
      folderId,
      targetCollectionId,
      targetParentFolderId,
      newSortOrder,
    }),
  duplicateRequest: (id: string) => invoke<RequestItem | null>("duplicate_request", { id }),
  trashRequest: (id: string) => invoke<TrashEntry>("trash_request", { id }),

  // Environments
  listEnvironments: () => invoke<Environment[]>("list_environments"),
  createEnvironment: (name: string) => invoke<Environment>("create_environment", { name }),
  renameEnvironment: (id: string, name: string) =>
    invoke<void>("rename_environment", { id, name }),
  deleteEnvironment: (id: string) => invoke<void>("delete_environment", { id }),
  updateEnvironmentVariables: (id: string, variablesJson: string) =>
    invoke<void>("update_environment_variables", { id, variablesJson }),

  // History
  listHistory: () => invoke<HistoryEntry[]>("list_history"),
  clearHistory: () => invoke<void>("clear_history"),
  deleteHistory: (id: string) => invoke<void>("delete_history", { id }),

  // Trash
  listTrash: () => invoke<TrashEntry[]>("list_trash"),
  restoreTrashItem: (id: string) => invoke<void>("restore_trash_item", { id }),
  deleteTrashItem: (id: string) => invoke<void>("delete_trash_item", { id }),
  emptyTrash: () => invoke<void>("empty_trash"),

  // Auth
  getParentAuth: (requestId: string) =>
    invoke<AuthConfig | null>("get_parent_auth", { requestId }),
  setCollectionAuth: (id: string, authJson: string) =>
    invoke<void>("set_collection_auth", { id, authJson }),
  setFolderAuth: (id: string, authJson: string) =>
    invoke<void>("set_folder_auth", { id, authJson }),
  fetchOauth2Token: (auth: AuthConfig, environmentId: string | null) =>
    invoke<Record<string, unknown>>("fetch_oauth2_token", { auth, environmentId }),

  // Postman import / export
  importPostmanJson: (filePath: string) =>
    invoke<ImportSummary>("import_postman_json", { filePath }),
  exportCollectionPostman: (collectionId: string, filePath: string) =>
    invoke<void>("export_collection_postman", { collectionId, filePath }),

  // CLI companion
  installCliToPath: () => invoke<string>("install_cli_to_path"),
};
