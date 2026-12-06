import { useEffect, useMemo, useState } from "react";
import { Code, Coffee, Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { KbdShortcut } from "./KbdShortcut";
import { openExternal } from "@/lib/openExternal";
import { useUi } from "@/store/ui";

interface ShortcutDef {
  action: string;
  category: string;
  chords: string[][];
  note?: string;
}

const CATEGORIES = [
  "Requests & Tabs",
  "Navigation & Environments",
  "Editing & View",
  "Split Panes",
];

const SHORTCUTS: ShortcutDef[] = [
  // Requests & Tabs
  { action: "Send Request", category: "Requests & Tabs", chords: [["⌘", "Enter"]] },
  { action: "New Request Tab", category: "Requests & Tabs", chords: [["⌘", "N"]] },
  { action: "Close Active Tab", category: "Requests & Tabs", chords: [["⌘", "W"]] },
  { action: "Save Current Request", category: "Requests & Tabs", chords: [["⌘", "S"]] },
  { action: "Focus URL Bar / Paste cURL", category: "Requests & Tabs", chords: [["⌘", "L"]] },
  // Navigation & Environments
  {
    action: "Search Collections & History",
    category: "Navigation & Environments",
    chords: [["⌘", "F"]],
  },
  { action: "Switch Environment", category: "Navigation & Environments", chords: [["⌘", "E"]] },
  {
    action: "Manage Environments & Variables",
    category: "Navigation & Environments",
    chords: [["⌘", "⇧", "E"]],
  },
  // Editing & View
  {
    action: "Inline Rename Selected Item",
    category: "Editing & View",
    chords: [["Enter"], ["F2"]],
    note: "or double-click",
  },
  { action: "Format / Prettify JSON Body", category: "Editing & View", chords: [["⌘", "⇧", "F"]] },
  {
    action: "Toggle Line Comment",
    category: "Editing & View",
    chords: [["⌘", "/"]],
    note: "in body editor",
  },
  {
    action: "Select Next Occurrence",
    category: "Editing & View",
    chords: [["⌘", "D"]],
    note: "in body editor",
  },
  {
    action: "Toggle Light / Dark / System Theme",
    category: "Editing & View",
    chords: [["⌘", "⇧", "L"]],
  },
  { action: "Generate Code Snippet", category: "Editing & View", chords: [["⌘", "⇧", "C"]] },
  { action: "Zoom In", category: "Editing & View", chords: [["⌘", "+"]] },
  { action: "Zoom Out", category: "Editing & View", chords: [["⌘", "-"]] },
  { action: "Reset Zoom", category: "Editing & View", chords: [["⌘", "0"]] },
  { action: "Open Keyboard Shortcuts Help", category: "Editing & View", chords: [["⌘", "/"]] },
  // Split Panes
  { action: "Split Editor Right", category: "Split Panes", chords: [["⌘", "K", "→"]] },
  { action: "Split Editor Left", category: "Split Panes", chords: [["⌘", "K", "←"]] },
  { action: "Split Editor Up", category: "Split Panes", chords: [["⌘", "K", "↑"]] },
  { action: "Split Editor Down", category: "Split Panes", chords: [["⌘", "K", "↓"]] },
];

export function ShortcutsDialog() {
  const open = useUi((s) => s.shortcutsOpen);
  const setOpen = useUi((s) => s.setShortcutsOpen);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (open) setFilter("");
  }, [open]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return SHORTCUTS;
    return SHORTCUTS.filter((s) => s.action.toLowerCase().includes(q));
  }, [filter]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-[640px] overflow-hidden px-6 py-5">
        <DialogHeader>
          <DialogTitle>Keyboard Shortcuts</DialogTitle>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter shortcuts…"
            className="h-8 pl-7 text-xs"
          />
        </div>

        <ScrollArea className="max-h-[62vh] pr-1">
          <div className="flex flex-col gap-3 pt-1">
            {CATEGORIES.map((cat) => {
              const items = filtered.filter((s) => s.category === cat);
              if (items.length === 0) return null;
              return (
                <div key={cat}>
                  <div className="mb-1 px-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    {cat}
                  </div>
                  <div className="flex flex-col">
                    {items.map((s) => (
                      <div
                        key={s.action}
                        className="flex items-center justify-between gap-4 rounded px-1 py-1.5 hover:bg-elevated/60"
                      >
                        <span className="text-xs text-foreground">{s.action}</span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {s.chords.map((chord, i) => (
                            <span key={i} className="flex items-center gap-1">
                              {i > 0 && (
                                <span className="text-[10px] text-muted-foreground">or</span>
                              )}
                              <KbdShortcut keys={chord} />
                            </span>
                          ))}
                          {s.note && (
                            <span className="text-[10px] text-muted-foreground">{s.note}</span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="py-6 text-center text-xs text-muted-foreground">
                No shortcuts match “{filter}”.
              </div>
            )}
          </div>
        </ScrollArea>

        <div className="-mx-6 -mb-5 flex w-full items-center justify-between gap-4 border-t border-border px-6 py-3 text-xs text-muted-foreground">
          <span className="flex shrink-0 items-center gap-2 whitespace-nowrap">
            <span className="flex items-center gap-1.5 font-mono text-[11px]">
              <Code className="h-3.5 w-3.5" />
              In Rust We Trust
            </span>
            <span className="whitespace-nowrap rounded bg-muted px-2 py-0.5 font-mono text-[11px]">
              v0.3.1-alpha
            </span>
            <span aria-hidden>·</span>
            <a
              href="https://github.com/thecoderacer/"
              onClick={(e) => {
                e.preventDefault();
                openExternal("https://github.com/thecoderacer/");
              }}
              className="whitespace-nowrap underline-offset-4 hover:text-foreground hover:underline"
            >
              Built by @thecoderacer
            </a>
          </span>
          <button
            onClick={() => openExternal("https://ko-fi.com/thecoderacer")}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-background px-2.5 py-1 font-medium transition-colors hover:bg-muted hover:text-foreground"
          >
            <Coffee className="h-3 w-3" /> Support on Ko-fi
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
