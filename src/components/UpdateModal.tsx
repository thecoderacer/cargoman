import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { CargomanLogo } from "./CargomanLogo";
import { useUpdater } from "@/store/updater";

export function UpdateModal() {
  const update = useUpdater((s) => s.update);
  const modalOpen = useUpdater((s) => s.modalOpen);
  const setModalOpen = useUpdater((s) => s.setModalOpen);
  const status = useUpdater((s) => s.status);
  const progress = useUpdater((s) => s.progress);
  const downloadAndInstall = useUpdater((s) => s.downloadAndInstall);

  const downloading = status === "downloading";

  return (
    <Dialog open={modalOpen} onOpenChange={setModalOpen}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="items-center text-center sm:items-center sm:text-center">
          <CargomanLogo variant="icon" size={40} />
          <DialogTitle>Cargoman v{update?.version} is available</DialogTitle>
          <DialogDescription>
            You're on v{update?.currentVersion}. Install the latest version to keep going.
          </DialogDescription>
        </DialogHeader>

        {update?.body ? (
          <ScrollArea className="max-h-48 rounded-md border border-border bg-muted/40 p-3">
            <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-muted-foreground">
              {update.body}
            </pre>
          </ScrollArea>
        ) : null}

        {downloading && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Downloading update…</span>
              <span className="font-mono">{progress}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        <DialogFooter className="sm:justify-between">
          <Button variant="ghost" size="sm" onClick={() => setModalOpen(false)} disabled={downloading}>
            Later
          </Button>
          <Button size="sm" onClick={downloadAndInstall} disabled={downloading}>
            <Download className="mr-1 h-3.5 w-3.5" /> Install &amp; Relaunch
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
