import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Download,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  KeyRound,
  Pencil,
  Terminal,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { save } from "@tauri-apps/plugin-dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useData } from "@/store/data";
import { useTabs } from "@/store/tabs";
import { useTree, type SortMode } from "@/store/tree";
import { generateSnippet } from "@/lib/snippets";
import { api } from "@/lib/tauri";
import { defaultAuth } from "@/lib/types";
import type {
  AuthConfig,
  Collection,
  Folder as FolderItem,
  HttpRequestInput,
  RequestBody,
  RequestItem,
  TrashEntry,
} from "@/lib/types";
import { MethodBadge } from "./MethodBadge";
import { ConfirmDialog, PromptDialog } from "./PromptDialog";
import { ParentAuthDialog, type ParentAuthTarget } from "./ParentAuthDialog";
import {
  InlineEditableText,
  type InlineEditableTextHandle,
} from "./InlineEditableText";

async function trashWithUndo(entryPromise: Promise<TrashEntry>) {
  try {
    const entry = await entryPromise;
    toast("Moved to Trash", {
      description: entry.name,
      action: {
        label: "Undo",
        onClick: () => {
          useData.getState().restoreTrashItem(entry.id);
        },
      },
    });
  } catch (e) {
    toast.error(`Delete failed: ${String(e)}`);
  }
}

type Prompt =
  | { kind: "newCollection" }
  | { kind: "newFolder"; collectionId: string; parentFolderId: string | null }
  | { kind: "newRequest"; collectionId: string; folderId: string | null };

type DragCandidate = { kind: "request" | "folder"; id: string; label: string; method?: string };
type DropIndicator = { id: string; position: "inside" | "above" | "below" };
type DropTargetInfo =
  | { type: "collection"; collectionId: string }
  | { type: "folder"; id: string; collectionId: string; parentFolderId: string | null; sortOrder: number }
  | { type: "request"; id: string; collectionId: string; folderId: string | null; sortOrder: number };

function safeParse<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }}

function sortCollections(list: Collection[], mode: SortMode): Collection[] {
  if (mode === "default") return list;
  const dir = mode === "az" ? 1 : -1;
  return [...list].sort(
    (a, b) => dir * a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

function requestToInput(r: RequestItem): HttpRequestInput {
  const body: RequestBody =
    r.body_type === "json"
      ? { body_type: "json", raw: r.body_content, form_fields: [] }
      : r.body_type === "form"
        ? { body_type: "form", raw: "", form_fields: safeParse(r.body_content, []) }
        : { body_type: "none", raw: "", form_fields: [] };
  return {
    method: r.method,
    url: r.url,
    headers: safeParse(r.headers_json, []),
    query_params: safeParse(r.query_params_json, []),
    body,
    auth: { ...defaultAuth(), ...safeParse<Partial<AuthConfig>>(r.auth_json, {}) },
    environment_id: null,
    timeout_ms: null,
    verify_ssl: true,
  };
}

export function CollectionTree({ search }: { search: string }) {
  const collections = useData((s) => s.collections);
  const folders = useData((s) => s.folders);
  const requests = useData((s) => s.requests);
  const openRequest = useTabs((s) => s.openRequest);

  const collapsed = useTree((s) => s.collapsed);
  const setCollapsed = useTree((s) => s.setCollapsed);
  const sortMode = useTree((s) => s.sortMode);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; description: string; action: () => void } | null>(null);
  const [authTarget, setAuthTarget] = useState<ParentAuthTarget | null>(null);

  const [dragItem, setDragItem] = useState<DragCandidate | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);

  const renameRefs = useRef(new Map<string, InlineEditableTextHandle>());
  const expandTimer = useRef<number | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const dragCandidateRef = useRef<DragCandidate | null>(null);
  const draggingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const dropIndicatorRef = useRef<DropIndicator | null>(null);

  const setDropIndicatorBoth = (v: DropIndicator | null) => {
    dropIndicatorRef.current = v;
    setDropIndicator(v);
  };

  useEffect(() => {
    return () => {
      if (expandTimer.current !== null) window.clearTimeout(expandTimer.current);
    };
  }, []);

  const q = search.trim().toLowerCase();

  const sortedCollections = useMemo(
    () => sortCollections(collections, sortMode),
    [collections, sortMode],
  );

  const { childFolders, rootFolders, requestsByFolder, requestsByCollection } = useMemo(() => {
    const childFolders = new Map<string, FolderItem[]>();
    const rootFolders = new Map<string, FolderItem[]>();
    for (const f of folders) {
      const map = f.parent_folder_id ? childFolders : rootFolders;
      const key = f.parent_folder_id ?? f.collection_id;
      const arr = map.get(key) ?? [];
      arr.push(f);
      map.set(key, arr);
    }
    const requestsByFolder = new Map<string, RequestItem[]>();
    const requestsByCollection = new Map<string, RequestItem[]>();
    for (const r of requests) {
      const map = r.folder_id ? requestsByFolder : requestsByCollection;
      const key = r.folder_id ?? r.collection_id;
      const arr = map.get(key) ?? [];
      arr.push(r);
      map.set(key, arr);
    }
    return { childFolders, rootFolders, requestsByFolder, requestsByCollection };
  }, [folders, requests]);

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const isOpen = (id: string) => (q ? true : !collapsed.has(id));

  const descendantIds = (id: string, isCollection: boolean): string[] => {
    const ids: string[] = [];
    const stack = [...(isCollection ? (rootFolders.get(id) ?? []) : (childFolders.get(id) ?? []))];
    while (stack.length) {
      const f = stack.pop()!;
      ids.push(f.id);
      stack.push(...(childFolders.get(f.id) ?? []));
    }
    return ids;
  };

  const collapseSubtree = (id: string, isCollection: boolean) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.add(id);
      for (const d of descendantIds(id, isCollection)) next.add(d);
      return next;
    });

  const expandSubtree = (id: string, isCollection: boolean) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.delete(id);
      for (const d of descendantIds(id, isCollection)) next.delete(d);
      return next;
    });

  const startRename = (id: string) => {
    renameRefs.current.get(id)?.startEdit();
  };

  const renameRef = (id: string) => (el: InlineEditableTextHandle | null) => {
    if (el) renameRefs.current.set(id, el);
    else renameRefs.current.delete(id);
  };

  const requestMatches = (r: RequestItem) =>
    !q ||
    r.name.toLowerCase().includes(q) ||
    r.url.toLowerCase().includes(q) ||
    r.method.toLowerCase().includes(q);

  const folderMatches = (f: FolderItem): boolean => {
    if (!q) return true;
    if (f.name.toLowerCase().includes(q)) return true;
    if ((childFolders.get(f.id) ?? []).some(folderMatches)) return true;
    return (requestsByFolder.get(f.id) ?? []).some(requestMatches);
  };

  const collectionMatches = (c: Collection): boolean => {
    if (!q) return true;
    if (c.name.toLowerCase().includes(q)) return true;
    if ((rootFolders.get(c.id) ?? []).some(folderMatches)) return true;
    return (requestsByCollection.get(c.id) ?? []).some(requestMatches);
  };

  const handlePromptSubmit = (value: string) => {
    if (!prompt) return;
    if (prompt.kind === "newCollection") {
      useData.getState().createCollection(value);
    } else if (prompt.kind === "newFolder") {
      useData.getState().createFolder(prompt.collectionId, prompt.parentFolderId, value);
    } else if (prompt.kind === "newRequest") {
      useData.getState().createRequest(prompt.collectionId, prompt.folderId, value).then((r) => {
        if (r) openRequest(r, { preview: false });
      });
    }
  };

  const promptMeta = () => {
    if (!prompt) return { title: "", label: "", initialValue: "" };
    switch (prompt.kind) {
      case "newCollection":
        return { title: "New Collection", label: "Collection name", initialValue: "New Collection" };
      case "newFolder":
        return { title: "New Folder", label: "Folder name", initialValue: "New Folder" };
      case "newRequest":
        return { title: "New Request", label: "Request name", initialValue: "New Request" };
    }
  };

  // --- Drag & drop (pointer-based) ---

  const countRequestsIn = (collectionId: string, folderId: string | null) =>
    useData.getState().requests.filter((r) => r.collection_id === collectionId && r.folder_id === folderId).length;

  const countFoldersIn = (collectionId: string, parentFolderId: string | null) =>
    useData.getState().folders.filter((f) => f.collection_id === collectionId && f.parent_folder_id === parentFolderId).length;

  const isDescendant = (ancestorId: string, folderId: string) => {
    const fs = useData.getState().folders;
    let cur: string | null = folderId;
    while (cur) {
      if (cur === ancestorId) return true;
      cur = fs.find((f) => f.id === cur)?.parent_folder_id ?? null;
    }
    return false;
  };

  const findTargetById = (id: string): DropTargetInfo | null => {
    const { collections, folders, requests } = useData.getState();
    if (collections.some((c) => c.id === id)) return { type: "collection", collectionId: id };
    const f = folders.find((x) => x.id === id);
    if (f) return { type: "folder", id: f.id, collectionId: f.collection_id, parentFolderId: f.parent_folder_id, sortOrder: f.sort_order };
    const r = requests.find((x) => x.id === id);
    if (r) return { type: "request", id: r.id, collectionId: r.collection_id, folderId: r.folder_id, sortOrder: r.sort_order };
    return null;
  };

  const onPointerDown = (e: ReactPointerEvent, kind: "request" | "folder", id: string, label: string, method?: string) => {
    if (e.button !== 0) return;
    if (renamingId === id) return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    dragCandidateRef.current = { kind, id, label, method };
    suppressClickRef.current = false;
  };

  const hitTest = (x: number, y: number) => {
    const candidate = dragCandidateRef.current;
    if (!candidate) return;
    const el = document.elementFromPoint(x, y);
    const targetEl = el?.closest("[data-drop-id]") as HTMLElement | null;
    if (!targetEl) {
      setDropIndicatorBoth(null);
      return;
    }
    const id = targetEl.getAttribute("data-drop-id")!;
    const type = targetEl.getAttribute("data-drop-type")!;
    let position: DropIndicator["position"];
    if (type === "collection") {
      position = "inside";
    } else if (type === "request") {
      const rect = targetEl.getBoundingClientRect();
      position = y - rect.top < rect.height / 2 ? "above" : "below";
    } else {
      if (candidate.kind === "request") {
        position = "inside";
      } else {
        const rect = targetEl.getBoundingClientRect();
        const ratio = (y - rect.top) / rect.height;
        position = ratio < 0.25 ? "above" : ratio > 0.75 ? "below" : "inside";
      }
    }
    setDropIndicatorBoth({ id, position });

    if (type === "folder" && position === "inside" && targetEl.getAttribute("data-collapsed") === "true") {
      if (expandTimer.current !== null) window.clearTimeout(expandTimer.current);
      expandTimer.current = window.setTimeout(() => {
        setCollapsed((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, 500);
    }
  };

  const commitDrop = () => {
    const candidate = dragCandidateRef.current;
    const indicator = dropIndicatorRef.current;
    if (!candidate || !indicator) return;
    const target = findTargetById(indicator.id);
    if (!target) return;
    const pos = indicator.position;

    if (candidate.kind === "request") {
      if (target.type === "collection") {
        useData.getState().moveRequest(candidate.id, target.collectionId, null, countRequestsIn(target.collectionId, null));
      } else if (target.type === "folder") {
        useData.getState().moveRequest(candidate.id, target.collectionId, target.id, countRequestsIn(target.collectionId, target.id));
      } else {
        const order = pos === "above" ? target.sortOrder : target.sortOrder + 1;
        useData.getState().moveRequest(candidate.id, target.collectionId, target.folderId, order);
      }
    } else {
      if (target.type === "collection") {
        useData.getState().moveFolder(candidate.id, target.collectionId, null, countFoldersIn(target.collectionId, null));
      } else if (target.type === "folder") {
        if (pos === "inside") {
          if (candidate.id !== target.id && !isDescendant(target.id, candidate.id)) {
            useData.getState().moveFolder(candidate.id, target.collectionId, target.id, countFoldersIn(target.collectionId, target.id));
          }
        } else {
          const order = pos === "above" ? target.sortOrder : target.sortOrder + 1;
          useData.getState().moveFolder(candidate.id, target.collectionId, target.parentFolderId, order);
        }
      }
    }
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const start = pointerStartRef.current;
      const candidate = dragCandidateRef.current;
      if (!start || !candidate) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
      if (!draggingRef.current) {
        draggingRef.current = true;
        suppressClickRef.current = true;
        setDragItem(candidate);
      }
      setDragPos({ x: e.clientX, y: e.clientY });
      hitTest(e.clientX, e.clientY);
    };
    const onUp = () => {
      if (draggingRef.current) commitDrop();
      pointerStartRef.current = null;
      dragCandidateRef.current = null;
      draggingRef.current = false;
      setDragItem(null);
      setDragPos(null);
      setDropIndicatorBoth(null);
      if (expandTimer.current !== null) {
        window.clearTimeout(expandTimer.current);
        expandTimer.current = null;
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dropLine = (id: string, position: "above" | "below") =>
    dropIndicator?.id === id && dropIndicator.position === position ? (
      <div className="mx-1 h-[2px] rounded bg-primary" />
    ) : null;

  const insideHighlight = (id: string) =>
    dropIndicator?.id === id && dropIndicator.position === "inside";

  const clickIfNotDragging = (action: () => void) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    action();
  };

  // --- Context actions ---

  const copyAsCurl = async (r: RequestItem) => {
    try {
      const input = requestToInput(r);
      const curl = generateSnippet("curl", input, {}, false);
      await navigator.clipboard.writeText(curl);
      toast.success("Copied as cURL");
    } catch {
      toast.error("Failed to copy cURL");
    }
  };

  const copyCliCommand = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      toast.success("CLI command copied");
    } catch {
      toast.error("Failed to copy CLI command");
    }
  };

  const exportCollection = async (c: Collection) => {
    try {
      const path = await save({
        defaultPath: `${c.name}.postman_collection.json`,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return;
      await api.exportCollectionPostman(c.id, path);
      toast.success(`Exported '${c.name}'`);
    } catch (e) {
      toast.error(`Export failed: ${String(e)}`);
    }
  };

  // --- Render ---

  const renderRequest = (r: RequestItem) => (
    <ContextMenu key={r.id}>
      <ContextMenuTrigger asChild>
        <button
          data-drop-type="request"
          data-drop-id={r.id}
          onPointerDown={(e) => onPointerDown(e, "request", r.id, r.name, r.method)}
          onClick={() => clickIfNotDragging(() => openRequest(r))}
          onDoubleClick={() => {
            const existing = useTabs.getState().tabs.find((t) => t.requestId === r.id);
            if (existing?.isPreview) {
              openRequest(r, { preview: false });
            } else {
              openRequest(r, { preview: false });
              startRename(r.id);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "F2") {
              e.preventDefault();
              startRename(r.id);
            }
          }}
          className={`flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left hover:bg-elevated focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
            insideHighlight(r.id) ? "bg-primary/15 ring-1 ring-primary text-foreground" : ""
          }`}
        >
          <MethodBadge method={r.method} className="w-9 shrink-0 text-left text-[10px] font-bold tracking-tight" />
          <InlineEditableText
            ref={renameRef(r.id)}
            value={r.name}
            onCommit={(v) => useData.getState().renameRequest(r.id, v)}
            onEditStateChange={(editing) => setRenamingId(editing ? r.id : null)}
            className="min-w-0 flex-1 truncate text-[12.5px] text-foreground"
          />
        </button>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuItem onClick={() => useData.getState().duplicateRequest(r.id)}>
          <Copy className="mr-2 h-3.5 w-3.5" /> Duplicate
        </ContextMenuItem>
        <ContextMenuItem onClick={() => startRename(r.id)}>
          <Pencil className="mr-2 h-3.5 w-3.5" /> Rename
        </ContextMenuItem>
        <ContextMenuItem onClick={() => copyAsCurl(r)}>
          <Terminal className="mr-2 h-3.5 w-3.5" /> Copy as cURL
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          className="text-destructive focus:text-destructive"
          onClick={() =>
            setConfirm({
              title: "Delete request?",
              description: `"${r.name}" will be moved to Trash.`,
              action: () => trashWithUndo(useData.getState().deleteRequest(r.id)),
            })
          }
        >
          <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );

  const renderFolders = (parentId: string | null, collectionId: string): React.ReactNode => {
    const list = parentId ? childFolders.get(parentId) ?? [] : rootFolders.get(collectionId) ?? [];
    return list.filter(folderMatches).map((f) => {
      const open = isOpen(f.id);
      const hasChildren =
        (childFolders.get(f.id) ?? []).some(folderMatches) ||
        (requestsByFolder.get(f.id) ?? []).some(requestMatches);
      return (
        <div key={f.id} className="group/tree">
          {dropLine(f.id, "above")}
          <ContextMenu>
            <ContextMenuTrigger asChild>
              <div
                tabIndex={0}
                data-drop-type="folder"
                data-drop-id={f.id}
                data-collapsed={collapsed.has(f.id) ? "true" : "false"}
                onPointerDown={(e) => onPointerDown(e, "folder", f.id, f.name)}
                className={`group flex h-7 w-full cursor-pointer items-center gap-1 rounded-md px-2 hover:bg-elevated focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
                  insideHighlight(f.id) ? "bg-primary/15 ring-1 ring-primary text-foreground" : ""
                }`}
                onClick={() => clickIfNotDragging(() => toggle(f.id))}
                onDoubleClick={() => startRename(f.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === "F2") {
                    e.preventDefault();
                    startRename(f.id);
                  }
                }}
              >
                {hasChildren ? (
                  open ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  )
                ) : (
                  <span className="w-3.5 shrink-0" />
                )}
                {open ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                )}
                <InlineEditableText
                  ref={renameRef(f.id)}
                  value={f.name}
                  onCommit={(v) => useData.getState().renameFolder(f.id, v)}
                  onEditStateChange={(editing) => setRenamingId(editing ? f.id : null)}
                  className="min-w-0 flex-1 truncate text-[12.5px]"
                />
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-48">
              <ContextMenuItem
                onClick={() => setPrompt({ kind: "newRequest", collectionId, folderId: f.id })}
              >
                <FilePlus2 className="mr-2 h-3.5 w-3.5" /> Add Request
              </ContextMenuItem>
              <ContextMenuItem
                onClick={() => setPrompt({ kind: "newFolder", collectionId, parentFolderId: f.id })}
              >
                <FolderPlus className="mr-2 h-3.5 w-3.5" /> Add Subfolder
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem onClick={() => startRename(f.id)}>
                <Pencil className="mr-2 h-3.5 w-3.5" /> Rename
              </ContextMenuItem>
              <ContextMenuItem onClick={() => collapseSubtree(f.id, false)}>
                <ChevronsDownUp className="mr-2 h-3.5 w-3.5" /> Collapse All
              </ContextMenuItem>
              <ContextMenuItem onClick={() => expandSubtree(f.id, false)}>
                <ChevronsUpDown className="mr-2 h-3.5 w-3.5" /> Expand All
              </ContextMenuItem>
              <ContextMenuItem onClick={() => setAuthTarget({ kind: "folder", id: f.id, name: f.name })}>
                <KeyRound className="mr-2 h-3.5 w-3.5" /> Edit Auth
              </ContextMenuItem>
              <ContextMenuItem
                onClick={() => {
                  const coll = useData.getState().collections.find((x) => x.id === collectionId);
                  const cmd = coll
                    ? `cargoman-cli run "${coll.name}" --folder "${f.name}"`
                    : `cargoman-cli run --folder "${f.name}"`;
                  copyCliCommand(cmd);
                }}
              >
                <Terminal className="mr-2 h-3.5 w-3.5" /> Copy CLI Command
              </ContextMenuItem>
              <ContextMenuItem
                className="text-destructive focus:text-destructive"
                onClick={() =>
                  setConfirm({
                    title: "Delete folder?",
                    description: `"${f.name}" and its contents will be moved to Trash.`,
                    action: () => trashWithUndo(useData.getState().deleteFolder(f.id)),
                  })
                }
              >
                <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
          {open && (
            <div className="ml-[15px] border-l border-border/70 pl-2 group-hover/tree:border-foreground/25">
              {renderFolders(f.id, collectionId)}
              {(requestsByFolder.get(f.id) ?? [])
                .filter(requestMatches)
                .map((r) => (
                  <div key={r.id}>
                    {dropLine(r.id, "above")}
                    {renderRequest(r)}
                    {dropLine(r.id, "below")}
                  </div>
                ))}
            </div>
          )}
          {dropLine(f.id, "below")}
        </div>
      );
    });
  };

  if (collections.length === 0 && requests.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
        <FileText className="h-6 w-6" />
        <p>No collections yet.</p>
        <p className="text-[11px]">Create a collection to start organizing requests.</p>
      </div>
    );
  }

  return (
    <div className="py-1">
      {sortedCollections.filter(collectionMatches).map((c) => {
        const open = isOpen(c.id);
        // Structured as an array so additional export formats can be appended here.
        const exportTargets: { label: string; run: () => void }[] = [
          { label: "Postman Collection v2.1", run: () => exportCollection(c) },
        ];
        return (
          <div key={c.id} className="group/tree">
            {dropLine(c.id, "above")}
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <div
                  tabIndex={0}
                  data-drop-type="collection"
                  data-drop-id={c.id}
                  className={`group flex h-7 w-full cursor-pointer items-center gap-1 rounded-md px-2 hover:bg-elevated focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
                    insideHighlight(c.id) ? "bg-primary/15 ring-1 ring-primary text-foreground" : ""
                  }`}
                  onClick={() => clickIfNotDragging(() => toggle(c.id))}
                  onDoubleClick={() => startRename(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "F2") {
                      e.preventDefault();
                      startRename(c.id);
                    }
                  }}
                >
                  {open ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <Folder className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <InlineEditableText
                    ref={renameRef(c.id)}
                    value={c.name}
                    onCommit={(v) => useData.getState().renameCollection(c.id, v)}
                    onEditStateChange={(editing) => setRenamingId(editing ? c.id : null)}
                    className="min-w-0 flex-1 truncate text-[12.5px] font-medium"
                  />
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent className="w-48">
                <ContextMenuItem
                  onClick={() => setPrompt({ kind: "newRequest", collectionId: c.id, folderId: null })}
                >
                  <FilePlus2 className="mr-2 h-3.5 w-3.5" /> Add Request
                </ContextMenuItem>
                <ContextMenuItem
                  onClick={() => setPrompt({ kind: "newFolder", collectionId: c.id, parentFolderId: null })}
                >
                  <FolderPlus className="mr-2 h-3.5 w-3.5" /> Add Folder
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onClick={() => startRename(c.id)}>
                  <Pencil className="mr-2 h-3.5 w-3.5" /> Rename
                </ContextMenuItem>
                <ContextMenuItem onClick={() => collapseSubtree(c.id, true)}>
                  <ChevronsDownUp className="mr-2 h-3.5 w-3.5" /> Collapse All
                </ContextMenuItem>
                <ContextMenuItem onClick={() => expandSubtree(c.id, true)}>
                  <ChevronsUpDown className="mr-2 h-3.5 w-3.5" /> Expand All
                </ContextMenuItem>
                <ContextMenuItem onClick={() => setAuthTarget({ kind: "collection", id: c.id, name: c.name })}>
                  <KeyRound className="mr-2 h-3.5 w-3.5" /> Edit Auth
                </ContextMenuItem>
                <ContextMenuSub>
                  <ContextMenuSubTrigger className="w-full gap-2 whitespace-nowrap">
                    <Download className="mr-2 h-3.5 w-3.5" /> Export
                  </ContextMenuSubTrigger>
                  <ContextMenuSubContent className="min-w-[190px]">
                    {exportTargets.map((t) => (
                      <ContextMenuItem key={t.label} onClick={t.run}>
                        {t.label}
                      </ContextMenuItem>
                    ))}
                  </ContextMenuSubContent>
                </ContextMenuSub>
                <ContextMenuItem onClick={() => copyCliCommand(`cargoman-cli run "${c.name}"`)}>
                  <Terminal className="mr-2 h-3.5 w-3.5" /> Copy CLI Command
                </ContextMenuItem>
                <ContextMenuItem
                  className="text-destructive focus:text-destructive"
                  onClick={() =>
                    setConfirm({
                      title: "Delete collection?",
                      description: `"${c.name}" and all its requests will be moved to Trash.`,
                      action: () => trashWithUndo(useData.getState().deleteCollection(c.id)),
                    })
                  }
                >
                  <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
            {open && (
              <div className="ml-[15px] border-l border-border/70 pl-2 group-hover/tree:border-foreground/25">
                {renderFolders(null, c.id)}
                {(requestsByCollection.get(c.id) ?? [])
                  .filter(requestMatches)
                  .map((r) => (
                    <div key={r.id}>
                      {dropLine(r.id, "above")}
                      {renderRequest(r)}
                      {dropLine(r.id, "below")}
                    </div>
                  ))}
              </div>
            )}
            {dropLine(c.id, "below")}
          </div>
        );
      })}

      {dragItem && dragPos && (
        <div
          className="pointer-events-none fixed z-50 flex items-center gap-1.5 rounded-md border border-border bg-popover px-2 py-1 shadow-sm"
          style={{ left: dragPos.x + 12, top: dragPos.y + 12 }}
        >
          {dragItem.kind === "request" ? (
            <MethodBadge method={dragItem.method ?? "GET"} className="text-[10px]" />
          ) : (
            <Folder className="h-3.5 w-3.5 text-muted-foreground" />
          )}
          <span className="text-xs">{dragItem.label}</span>
        </div>
      )}

      <PromptDialog
        open={prompt !== null}
        title={promptMeta().title}
        label={promptMeta().label}
        initialValue={promptMeta().initialValue}
        onOpenChange={(o) => !o && setPrompt(null)}
        onSubmit={handlePromptSubmit}
      />
      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ""}
        description={confirm?.description}
        onOpenChange={(o) => !o && setConfirm(null)}
        onConfirm={() => confirm?.action()}
      />
      <ParentAuthDialog
        open={authTarget !== null}
        onOpenChange={(o) => !o && setAuthTarget(null)}
        target={authTarget}
      />
    </div>
  );
}
