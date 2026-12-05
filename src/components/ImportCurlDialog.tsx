import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/tauri";
import { applyCurl } from "@/lib/curl";

export function ImportCurlDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [text, setText] = useState("");

  const importText = async () => {
    const raw = text.trim();
    if (!raw.toLowerCase().startsWith("curl")) return;
    try {
      const p = await api.parseCurl(raw);
      applyCurl(p, true);
      toast.success("Imported from cURL");
      setText("");
      onOpenChange(false);
    } catch (e) {
      toast.error(`Failed to parse cURL: ${String(e)}`);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import cURL</DialogTitle>
          <DialogDescription>
            Paste a curl command to import it as a new request.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          value={text}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          placeholder={
            "curl -X POST https://example.com/api \\\n  -H 'Content-Type: application/json' \\\n  -d '{\"a\": 1}'"
          }
          className="h-36 font-mono text-xs"
        />
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!text.trim().toLowerCase().startsWith("curl")}
            onClick={importText}
          >
            Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
