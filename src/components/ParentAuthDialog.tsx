import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/tauri";
import { defaultAuth, type AuthConfig } from "@/lib/types";
import { useData } from "@/store/data";
import { AuthEditor } from "./AuthEditor";

export interface ParentAuthTarget {
  kind: "collection" | "folder";
  id: string;
  name: string;
}

function parse(json?: string): Partial<AuthConfig> {
  try {
    return json ? (JSON.parse(json) as Partial<AuthConfig>) : {};
  } catch {
    return {};
  }
}

export function ParentAuthDialog({
  open,
  onOpenChange,
  target,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: ParentAuthTarget | null;
}) {
  const collections = useData((s) => s.collections);
  const folders = useData((s) => s.folders);
  const [auth, setAuth] = useState<AuthConfig>(defaultAuth());

  useEffect(() => {
    if (!open || !target) return;
    const json =
      target.kind === "collection"
        ? collections.find((c) => c.id === target.id)?.auth_json
        : folders.find((f) => f.id === target.id)?.auth_json;
    setAuth({ ...defaultAuth(), ...parse(json) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target]);

  const save = async () => {
    if (!target) return;
    const json = JSON.stringify(auth);
    if (target.kind === "collection") {
      await api.setCollectionAuth(target.id, json);
    } else {
      await api.setFolderAuth(target.id, json);
    }
    await useData.getState().refreshCollections();
    toast.success("Auth saved");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Auth — {target?.name}</DialogTitle>
        </DialogHeader>
        <div className="max-h-[62vh] overflow-auto pr-1">
          <AuthEditor auth={auth} onChange={setAuth} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
