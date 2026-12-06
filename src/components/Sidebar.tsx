import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownAZ,
  ArrowUpDown,
  ArrowUpZA,
  Check,
  ChevronsDownUp,
  FileJson,
  FolderPlus,
  Import,
  Plus,
  Search,
  Terminal,
  Trash2,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/tauri";
import { useData } from "@/store/data";
import { useTabs } from "@/store/tabs";
import { useUi } from "@/store/ui";
import { useTree } from "@/store/tree";
import { useSearch } from "@/store/search";
import { CollectionTree } from "./CollectionTree";
import { HistoryList } from "./HistoryList";
import { ImportCurlDialog } from "./ImportCurlDialog";
import { PromptDialog } from "./PromptDialog";
import { TrashModal } from "./TrashModal";
import { KbdShortcut } from "./KbdShortcut";

export function Sidebar() {
  const newTab = useTabs((s) => s.newTab);
  const createCollection = useData((s) => s.createCollection);

  const [tab, setTab] = useState<"collections" | "history">("collections");
  const [search, setSearch] = useState("");
  const [newCollectionOpen, setNewCollectionOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const trashCount = useData((s) => s.trash.length);

  const collections = useData((s) => s.collections);
  const folders = useData((s) => s.folders);
  const collapsed = useTree((s) => s.collapsed);
  const sortMode = useTree((s) => s.sortMode);
  const setSortMode = useTree((s) => s.setSortMode);
  const setCollapsed = useTree((s) => s.setCollapsed);

  const collapseAll = () =>
    setCollapsed(() => new Set([...collections.map((c) => c.id), ...folders.map((f) => f.id)]));
  const allCollapsed =
    collections.every((c) => collapsed.has(c.id)) && folders.every((f) => collapsed.has(f.id));
  const canCollapse = !search.trim() && !allCollapsed;

  const asideRef = useRef<HTMLElement>(null);

  const importFiles = useCallback(async (paths: string[]) => {
    const jsonFiles = paths.filter((p) => p.toLowerCase().endsWith(".json"));
    if (jsonFiles.length === 0) return;

    let imported = 0;
    const summaries: { kind: string; name: string; folders: number; requests: number; variables: number }[] = [];
    for (const path of jsonFiles) {
      try {
        const s = await api.importPostmanJson(path);
        summaries.push({
          kind: s.kind,
          name: s.name,
          folders: s.folders_count,
          requests: s.requests_count,
          variables: s.variables_count,
        });
        imported++;
      } catch (e) {
        toast.error(`Import failed: ${String(e)}`);
      }
    }

    if (imported > 0) {
      await useData.getState().refresh();
      for (const s of summaries) {
        if (s.kind === "collection") {
          toast.success(`Imported '${s.name}' (${s.folders} folders, ${s.requests} requests)`);
        } else {
          toast.success(`Imported environment '${s.name}' (${s.variables} variables)`);
        }
      }
    }
  }, []);

  const pickAndImport = useCallback(async () => {
    try {
      const selected = await open({
        multiple: true,
        directory: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!selected) return;
      await importFiles(Array.isArray(selected) ? selected : [selected]);
    } catch (e) {
      toast.error(`Failed to open file dialog: ${String(e)}`);
    }
  }, [importFiles]);

  // Native file drag-and-drop (macOS WebKit has no reliable HTML5 DnD for OS files).
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        const p = event.payload;
        const hasJson = (paths: string[]) => paths.some((x) => x.toLowerCase().endsWith(".json"));
        const overSidebar = (pos: { x: number; y: number }) => {
          const rect = asideRef.current?.getBoundingClientRect();
          if (!rect) return true;
          const x = pos.x / window.devicePixelRatio;
          const y = pos.y / window.devicePixelRatio;
          return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
        };
        if (p.type === "enter") {
          if (hasJson(p.paths)) setDragActive(true);
        } else if (p.type === "over") {
          setDragActive(overSidebar(p.position));
        } else if (p.type === "drop") {
          setDragActive(false);
          if (hasJson(p.paths) && overSidebar(p.position)) importFiles(p.paths);
        } else if (p.type === "leave") {
          setDragActive(false);
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [importFiles]);

  return (
    <aside
      ref={asideRef}
      className="relative flex h-full w-full flex-col border-r border-border bg-background"
      onPointerDownCapture={() => useSearch.getState().setActivePane(null)}
    >
      <div className="flex items-center gap-1 p-2">
        <Button size="sm" className="h-7 flex-1 text-xs" onClick={() => newTab()}>
          <Plus className="mr-1 h-3.5 w-3.5" /> New Request
        </Button>
        <Button
          size="icon"
          variant="outline"
          className="h-7 w-7"
          title="New Collection"
          onClick={() => setNewCollectionOpen(true)}
        >
          <FolderPlus className="h-3.5 w-3.5" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="outline" className="h-7 w-7" title="Import">
              <Import className="h-3.5 w-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={pickAndImport}>
              <FileJson className="mr-2 h-3.5 w-3.5" /> Postman JSON…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setImportOpen(true)}>
              <Terminal className="mr-2 h-3.5 w-3.5" /> cURL…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="px-2 pb-2">
        <div className="relative">
          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            data-search-input
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search requests…"
            className="h-7 pl-7 text-xs"
          />
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "collections" | "history")}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="flex items-center gap-1.5 px-2 pb-2">
          <TabsList className="grid h-8 flex-1 grid-cols-2 items-center gap-1 rounded-lg border border-border bg-muted/70 p-1">
            <TabsTrigger
              value="collections"
              className="flex h-full items-center justify-center rounded-md px-3 py-0 text-xs font-medium leading-none"
            >
              Collections
            </TabsTrigger>
            <TabsTrigger
              value="history"
              className="flex h-full items-center justify-center rounded-md px-3 py-0 text-xs font-medium leading-none"
            >
              History
            </TabsTrigger>
          </TabsList>
          {tab === "collections" && (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon"
                    variant="outline"
                    className="h-8 w-8 shrink-0"
                    title="Sort collections"
                  >
                    {sortMode === "default" ? (
                      <ArrowUpDown className="h-3.5 w-3.5" />
                    ) : sortMode === "az" ? (
                      <ArrowDownAZ className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowUpZA className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[190px]">
                  <DropdownMenuItem onClick={() => setSortMode("default")}>
                    <ArrowUpDown className="mr-2 h-3.5 w-3.5" />
                    <span>Default Order</span>
                    {sortMode === "default" && <Check className="ml-auto h-3.5 w-3.5" />}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setSortMode("az")}>
                    <ArrowDownAZ className="mr-2 h-3.5 w-3.5" />
                    <span>Name (A → Z)</span>
                    {sortMode === "az" && <Check className="ml-auto h-3.5 w-3.5" />}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setSortMode("za")}>
                    <ArrowUpZA className="mr-2 h-3.5 w-3.5" />
                    <span>Name (Z → A)</span>
                    {sortMode === "za" && <Check className="ml-auto h-3.5 w-3.5" />}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                size="icon"
                variant="outline"
                className="h-8 w-8 shrink-0"
                title="Collapse All"
                disabled={!canCollapse}
                onClick={collapseAll}
              >
                <ChevronsDownUp className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-1">
          {tab === "collections" ? (
            <CollectionTree search={search} />
          ) : (
            <HistoryList />
          )}
        </div>
      </Tabs>

      <div className="flex shrink-0 items-center justify-between border-t border-border px-2 py-1">
        <button
          onClick={() => setTrashOpen(true)}
          className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground"
        >
          <Trash2 className="h-3 w-3" /> Trash
          {trashCount > 0 && (
            <span className="rounded-full bg-muted px-1.5 py-px font-mono text-[9px] text-muted-foreground">
              {trashCount}
            </span>
          )}
        </button>
        <button
          onClick={() => useUi.getState().setShortcutsOpen(true)}
          className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground"
        >
          <KbdShortcut keys={["⌘", "/"]} /> Shortcuts
        </button>
      </div>

      {dragActive && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center border-2 border-dashed border-primary bg-primary/5">
          <span className="text-xs font-medium text-primary">Drop Postman JSON to import</span>
        </div>
      )}

      <PromptDialog
        open={newCollectionOpen}
        title="New Collection"
        label="Collection name"
        initialValue="New Collection"
        onOpenChange={setNewCollectionOpen}
        onSubmit={(name) => createCollection(name)}
      />
      <ImportCurlDialog open={importOpen} onOpenChange={setImportOpen} />
      <TrashModal open={trashOpen} onOpenChange={setTrashOpen} />
    </aside>
  );
}
