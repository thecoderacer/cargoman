import { useEffect, useState } from "react";
import { FileText, Folder, Layers, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useData } from "@/store/data";
import { ConfirmDialog } from "./PromptDialog";
import type { TrashEntry } from "@/lib/types";

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 30;

function daysLeft(deletedAt: string): number {
  const expiresAt = Date.parse(deletedAt) + RETENTION_DAYS * DAY_MS;
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / DAY_MS));
}

function daysLeftLabel(deletedAt: string): string {
  const d = daysLeft(deletedAt);
  return `${d} ${d === 1 ? "day" : "days"} left`;
}

function typeIcon(type: TrashEntry["item_type"]) {
  if (type === "collection") return <Layers className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />;
  if (type === "folder") return <Folder className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />;
  return <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />;
}

export function TrashModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const trash = useData((s) => s.trash);
  const restoreTrashItem = useData((s) => s.restoreTrashItem);
  const deleteTrashItem = useData((s) => s.deleteTrashItem);
  const emptyTrash = useData((s) => s.emptyTrash);
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  useEffect(() => {
    if (open) useData.getState().refreshTrash().catch(() => {});
  }, [open]);

  const restore = async (id: string) => {
    try {
      await restoreTrashItem(id);
      toast.success("Restored from Trash");
    } catch (e) {
      toast.error(`Restore failed: ${String(e)}`);
    }
  };

  const deleteForever = async (id: string) => {
    try {
      await deleteTrashItem(id);
      toast.success("Deleted permanently");
    } catch (e) {
      toast.error(`Delete failed: ${String(e)}`);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Trash</DialogTitle>
            <DialogDescription>
              Items in Trash are permanently deleted after 30 days.
            </DialogDescription>
          </DialogHeader>

          {trash.length > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {trash.length} item{trash.length === 1 ? "" : "s"}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-destructive hover:text-destructive"
                onClick={() => setConfirmEmpty(true)}
              >
                <Trash2 className="mr-1 h-3.5 w-3.5" /> Empty Trash
              </Button>
            </div>
          )}

          <ScrollArea className="max-h-[55vh] pr-1">
            {trash.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                Trash is empty.
              </div>
            ) : (
              <div className="flex flex-col">
                {trash.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center gap-2 border-b border-border/60 py-2 last:border-b-0"
                  >
                    {typeIcon(t.item_type)}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs text-foreground">{t.name}</div>
                      <div className="truncate text-[10px] text-muted-foreground">
                        {t.parent_path || "Top level"}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                      {daysLeftLabel(t.deleted_at)}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      title="Restore"
                      onClick={() => restore(t.id)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      title="Delete forever"
                      onClick={() => deleteForever(t.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmEmpty}
        title="Empty Trash?"
        description="All items in Trash will be permanently deleted. This cannot be undone."
        onOpenChange={setConfirmEmpty}
        onConfirm={() => {
          emptyTrash().catch((e) => toast.error(`Failed to empty Trash: ${String(e)}`));
        }}
      />
    </>
  );
}
