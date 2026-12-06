import { BookOpen, Coffee, ExternalLink } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CargomanLogo } from "./CargomanLogo";
import { openExternal } from "@/lib/openExternal";
import { useUi } from "@/store/ui";

const REPO = "https://github.com/thecoderacer/cargoman";

export function AboutModal() {
  const open = useUi((s) => s.aboutOpen);
  const setOpen = useUi((s) => s.setAboutOpen);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="items-center text-center sm:items-center sm:text-center">
          <CargomanLogo variant="icon" size={56} />
          <DialogTitle>Cargoman</DialogTitle>
          <DialogDescription className="flex flex-col items-center gap-1.5">
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              v0.3.2-alpha
            </span>
            <span className="text-xs leading-relaxed text-muted-foreground">
              A fast, minimalist native macOS API client &amp; CLI built with Rust and Tauri.
            </span>
            <span className="font-mono text-[11px] text-muted-foreground/70">In Rust We Trust.</span>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
          <button
            onClick={() => openExternal(`${REPO}#readme`)}
            className="flex items-center gap-1.5 underline-offset-4 hover:text-foreground hover:underline"
          >
            <BookOpen className="h-3.5 w-3.5" /> Documentation
          </button>
          <button
            onClick={() => openExternal("https://ko-fi.com/thecoderacer")}
            className="flex items-center gap-1.5 underline-offset-4 hover:text-foreground hover:underline"
          >
            <Coffee className="h-3.5 w-3.5" /> Support on Ko-fi
          </button>
          <a
            href={REPO}
            onClick={(e) => {
              e.preventDefault();
              openExternal(REPO);
            }}
            className="flex items-center gap-1.5 underline-offset-4 hover:text-foreground hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Built by @thecoderacer · MIT License
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
