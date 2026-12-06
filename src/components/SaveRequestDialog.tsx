import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/tauri";
import { advanceCloseQueue, cancelCloseQueue } from "@/lib/close-tab";
import { useData } from "@/store/data";
import { useTabs } from "@/store/tabs";
import { useUi } from "@/store/ui";
import type { RequestDraft } from "@/store/tabs";

export function SaveRequestDialog({
  open,
  onOpenChange,
  draft,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: RequestDraft | null;
}) {
  const collections = useData((s) => s.collections);
  const folders = useData((s) => s.folders);
  const refreshCollections = useData((s) => s.refreshCollections);
  const createCollection = useData((s) => s.createCollection);
  const createFolder = useData((s) => s.createFolder);

  const [name, setName] = useState("");
  const [collectionId, setCollectionId] = useState(""); // "" | existing id | "new"
  const [newCollectionName, setNewCollectionName] = useState("");
  const [folderId, setFolderId] = useState(""); // "" root | "new" | existing id
  const [newFolderName, setNewFolderName] = useState("");

  useEffect(() => {
    if (open) {
      setName(draft?.name ?? "");
      setCollectionId(collections[0]?.id ?? "new");
      setNewCollectionName("");
      setFolderId("");
      setNewFolderName("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const isNewCollection = collectionId === "new";
  const folderOptions = isNewCollection
    ? []
    : folders.filter((f) => f.collection_id === collectionId);

  const save = async () => {
    if (!draft) return;

    // Resolve the target collection (create it first when "new" is selected).
    let resolvedCollectionId = collectionId;
    if (isNewCollection) {
      const c = await createCollection(newCollectionName.trim() || "New Collection");
      resolvedCollectionId = c.id;
    }
    if (!resolvedCollectionId) return;

    // Resolve the target folder (create it first when "new" is selected).
    let resolvedFolderId: string | null = folderId === "new" ? null : folderId || null;
    if (folderId === "new") {
      const f = await createFolder(
        resolvedCollectionId,
        null,
        newFolderName.trim() || "New Folder",
      );
      resolvedFolderId = f.id;
    }

    const finalName = name.trim() || "Untitled Request";
    const body = draft.body;
    const bodyContent =
      body.body_type === "json"
        ? body.raw
        : body.body_type === "form"
          ? JSON.stringify(body.form_fields)
          : "";

    const r = await api.createRequest(
      resolvedCollectionId,
      resolvedFolderId,
      finalName,
      draft.method,
      draft.url,
    );
    await api.updateRequest({
      id: r.id,
      name: finalName,
      method: draft.method,
      url: draft.url,
      queryParamsJson: JSON.stringify(draft.queryParams),
      headersJson: JSON.stringify(draft.headers),
      bodyType: body.body_type,
      bodyContent,
      authJson: JSON.stringify(draft.auth),
    });
    useTabs.getState().markSaved(draft.tabId, r);
    await refreshCollections();
    // If this save was triggered by "Save" on the unsaved-changes close dialog,
    // close the tab now that it has a persisted request and advance any batch close queue.
    if (useUi.getState().closeAfterSave === draft.tabId) {
      useUi.getState().setCloseAfterSave(null);
      useTabs.getState().closeTab(draft.tabId);
      onOpenChange(false);
      advanceCloseQueue();
    } else {
      onOpenChange(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && draft && useUi.getState().closeAfterSave === draft.tabId) {
      cancelCloseQueue();
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Save Request</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">Name</label>
            <Input
              value={name}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              placeholder="Request name"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-muted-foreground">Collection</label>
            <Select
              value={collectionId}
              onValueChange={(v) => {
                setCollectionId(v);
                setFolderId("");
              }}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="Select collection" />
              </SelectTrigger>
              <SelectContent>
                {collections.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
                <SelectItem value="new">+ New collection…</SelectItem>
              </SelectContent>
            </Select>
            {isNewCollection && (
              <Input
                value={newCollectionName}
                onChange={(e) => setNewCollectionName(e.target.value)}
                placeholder="New collection name"
                className="mt-1.5 h-8 text-xs"
              />
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              Folder (optional)
            </label>
            <Select value={folderId} onValueChange={setFolderId}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="Root" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">Root</SelectItem>
                {folderOptions.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.name}
                  </SelectItem>
                ))}
                <SelectItem value="new">+ New folder…</SelectItem>
              </SelectContent>
            </Select>
            {folderId === "new" && (
              <Input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder name"
                className="mt-1.5 h-8 text-xs"
              />
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => handleOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={save}
            disabled={!collectionId || (isNewCollection && !newCollectionName.trim())}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
