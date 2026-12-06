import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTabs } from "@/store/tabs";
import { useUi } from "@/store/ui";
import { saveDraft } from "@/lib/send-save";
import { advanceCloseQueue, cancelCloseQueue } from "@/lib/close-tab";

export function UnsavedChangesDialog() {
  const confirmCloseTabId = useUi((s) => s.confirmCloseTabId);
  const setConfirmCloseTabId = useUi((s) => s.setConfirmCloseTabId);
  const setCloseAfterSave = useUi((s) => s.setCloseAfterSave);
  const requestSaveAs = useUi((s) => s.requestSaveAs);
  const draft = useTabs((s) =>
    confirmCloseTabId ? (s.tabs.find((t) => t.tabId === confirmCloseTabId) ?? null) : null,
  );

  const closeWithoutSaving = () => {
    if (confirmCloseTabId) useTabs.getState().closeTab(confirmCloseTabId);
    advanceCloseQueue();
  };

  const cancel = () => cancelCloseQueue();

  const save = async () => {
    if (!draft) return;
    if (draft.requestId) {
      const ok = await saveDraft(draft);
      if (ok && confirmCloseTabId) {
        useTabs.getState().closeTab(confirmCloseTabId);
        advanceCloseQueue();
      } else if (!ok) {
        cancelCloseQueue();
      }
    } else {
      setCloseAfterSave(draft.tabId);
      requestSaveAs(draft);
      setConfirmCloseTabId(null);
    }
  };

  return (
    <Dialog open={confirmCloseTabId !== null} onOpenChange={(o) => !o && cancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Unsaved changes</DialogTitle>
          <DialogDescription>
            Save changes to “{draft?.name}” before closing?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="sm:justify-between">
          <Button variant="ghost" onClick={cancel}>
            Cancel
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={closeWithoutSaving}>
              Don&apos;t Save
            </Button>
            <Button onClick={save}>Save</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
