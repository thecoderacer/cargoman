import { useData } from "@/store/data";
import { useTabs } from "@/store/tabs";
import type { Folder } from "@/lib/types";
import { InlineEditableText } from "./InlineEditableText";
import { MethodBadge } from "./MethodBadge";

function folderPath(folders: Folder[], folderId: string | null): Folder[] {
  const path: Folder[] = [];
  let current = folderId;
  while (current) {
    const f = folders.find((x) => x.id === current);
    if (!f) break;
    path.unshift(f);
    current = f.parent_folder_id;
  }
  return path;
}

export function Breadcrumb() {
  const draft = useTabs((s) => s.tabs.find((t) => t.tabId === s.activeTabId) ?? null);
  const collections = useData((s) => s.collections);
  const folders = useData((s) => s.folders);
  const renameTab = useTabs((s) => s.renameTab);

  if (!draft) return null;

  const collection = collections.find((c) => c.id === draft.collectionId) ?? null;
  const path = folderPath(folders, draft.folderId);
  const saved = !!draft.requestId && !!collection;

  const name = (
    <InlineEditableText
      value={draft.name}
      onCommit={(v) => renameTab(draft.tabId, v)}
      className="min-w-0 truncate text-xs font-semibold text-foreground"
      inputClassName="max-w-[220px]"
    />
  );

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
      <MethodBadge method={draft.method} className="shrink-0" />
      {saved ? (
        <>
          <span className="shrink-0 rounded bg-muted px-2 py-0.5 text-xs font-medium text-foreground/90">
            {collection.name}
          </span>
          {path.map((f) => (
            <span key={f.id} className="flex shrink-0 items-center gap-1.5">
              <span className="text-xs text-muted-foreground">›</span>
              <span className="text-xs text-muted-foreground">{f.name}</span>
            </span>
          ))}
          <span className="shrink-0 text-xs text-muted-foreground">›</span>
          {name}
        </>
      ) : (
        <>
          <span className="shrink-0 rounded bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
            Unsaved Request
          </span>
          {name}
        </>
      )}
    </div>
  );
}
