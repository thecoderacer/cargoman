import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { listen } from "@tauri-apps/api/event";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { PaneWorkspace } from "@/components/PaneWorkspace";
import { SaveRequestDialog } from "@/components/SaveRequestDialog";
import { UnsavedChangesDialog } from "@/components/UnsavedChangesDialog";
import { ShortcutsDialog } from "@/components/ShortcutsDialog";
import { CodeSnippetDialog } from "@/components/CodeSnippetDialog";
import { UpdateModal } from "@/components/UpdateModal";
import { AboutModal } from "@/components/AboutModal";
import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";
import { CargomanLogo } from "@/components/CargomanLogo";
import { KbdShortcut } from "@/components/KbdShortcut";
import { useData } from "@/store/data";
import { useTabs, selectActiveTabId, type RequestDraft } from "@/store/tabs";
import { useTheme } from "@/store/theme";
import type { ThemePreference } from "@/store/theme";
import { useUi } from "@/store/ui";
import { useUpdater } from "@/store/updater";
import { useZoom } from "@/store/zoom";
import { useSearch } from "@/store/search";
import { sendDraft, saveDraft } from "@/lib/send-save";
import { formatJsonc } from "@/lib/jsonc";
import { requestCloseTab } from "@/lib/close-tab";
import { openExternal } from "@/lib/openExternal";

function getFocusedDraft(): RequestDraft | null {
  const s = useTabs.getState();
  const id = selectActiveTabId(s);
  return id ? (s.tabs.find((t) => t.tabId === id) ?? null) : null;
}

function closeActiveTab() {
  const id = selectActiveTabId(useTabs.getState());
  if (id) requestCloseTab(id);
}

function focusUrlInput() {
  const el = document.querySelector<HTMLInputElement>("[data-url-input]");
  el?.focus();
  el?.select();
}

function focusSearchInput() {
  const el = document.querySelector<HTMLInputElement>("[data-search-input]");
  el?.focus();
  el?.select();
}

function prettifyJson() {
  const s = useTabs.getState();
  const id = selectActiveTabId(s);
  const draft = id ? (s.tabs.find((t) => t.tabId === id) ?? null) : null;
  if (!draft || draft.body.body_type !== "json") return;
  // Comment-preserving JSONC formatter (falls back gracefully on invalid input).
  const pretty = formatJsonc(draft.body.raw);
  if (pretty == null) {
    toast.error("Invalid JSON — cannot format");
    return;
  }
  useTabs.getState().updateActive({ body: { ...draft.body, raw: pretty } });
  toast.success("JSON formatted");
}

function toggleTheme() {
  const { preference, setPreference } = useTheme.getState();
  const order: ThemePreference[] = ["light", "dark", "system"];
  const idx = order.indexOf(preference);
  setPreference(order[(idx + 1) % order.length]);
}

interface CliResult {
  ok: boolean;
  path?: string;
  error?: string;
}

function cliResultToast(result: CliResult, verb: string) {
  if (result.ok) {
    toast.success(`cargoman-cli ${verb}${result.path ? ` (${result.path})` : ""}`);
  } else {
    toast.error(result.error ?? "Operation failed");
  }
}

function EmptyWorkspace() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-1 text-center">
      <CargomanLogo variant="icon" size={44} className="mb-3" />
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        No open requests — press <KbdShortcut keys={["⌘", "N"]} /> to start
      </div>
      <a
        href="https://github.com/thecoderacer/"
        onClick={(e) => {
          e.preventDefault();
          openExternal("https://github.com/thecoderacer/");
        }}
        className="mt-6 font-mono text-[11px] text-muted-foreground/60 hover:text-muted-foreground"
      >
        In Rust We Trust · v0.3.0-alpha · github.com/thecoderacer
      </a>
    </div>
  );
}

export default function App() {
  const hasTabs = useTabs((s) => s.tabs.length > 0);
  const saveOpen = useUi((s) => s.saveOpen);
  const saveAsDraft = useUi((s) => s.saveDraft);
  const setSaveOpen = useUi((s) => s.setSaveOpen);
  const splitChordRef = useRef<{ active: boolean; timer: number | null }>({
    active: false,
    timer: null,
  });

  useEffect(() => {
    useData
      .getState()
      .refresh()
      .catch((e) => console.error(e));
    useZoom.getState().init();
  }, []);

  // Silent update check ~3s after launch; fails quietly when offline or unsigned.
  useEffect(() => {
    const t = setTimeout(() => {
      useUpdater.getState().checkForUpdates({ silent: true });
    }, 3000);
    return () => clearTimeout(t);
  }, []);

  // Native menu bar events (About, Check for Updates, Keyboard Shortcuts, CLI).
  useEffect(() => {
    const unlisteners: Array<() => void> = [];
    (async () => {
      try {
        unlisteners.push(await listen("menu:open-about", () => useUi.getState().setAboutOpen(true)));
        unlisteners.push(
          await listen("menu:open-shortcuts", () => useUi.getState().setShortcutsOpen(true)),
        );
        unlisteners.push(
          await listen("menu:check-updates", () =>
            useUpdater.getState().checkForUpdates({ silent: false }),
          ),
        );
        unlisteners.push(
          await listen<CliResult>("menu:cli-install-result", (e) =>
            cliResultToast(e.payload, "installed"),
          ),
        );
        unlisteners.push(
          await listen<CliResult>("menu:cli-uninstall-result", (e) =>
            cliResultToast(e.payload, "uninstalled"),
          ),
        );
        unlisteners.push(await listen("menu:zoom-in", () => useZoom.getState().zoomIn()));
        unlisteners.push(await listen("menu:zoom-out", () => useZoom.getState().zoomOut()));
        unlisteners.push(await listen("menu:zoom-reset", () => useZoom.getState().resetZoom()));
      } catch {
        // Running outside a Tauri window (plain web dev) — no menu events.
      }
    })();
    return () => unlisteners.forEach((u) => u());
  }, []);

  useEffect(() => {
    const chord = splitChordRef.current;
    const startChord = () => {
      chord.active = true;
      if (chord.timer !== null) window.clearTimeout(chord.timer);
      chord.timer = window.setTimeout(() => {
        chord.active = false;
        chord.timer = null;
      }, 1500);
    };
    const endChord = () => {
      chord.active = false;
      if (chord.timer !== null) {
        window.clearTimeout(chord.timer);
        chord.timer = null;
      }
    };

    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement | null;
      const inEditable =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      const isArrow =
        e.key === "ArrowRight" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowDown";

      // Split chord: ⌘K (or Ctrl+K) followed by an arrow key.
      if (!mod && isArrow) {
        if (chord.active) {
          e.preventDefault();
          endChord();
          const action =
            e.key === "ArrowRight"
              ? "right"
              : e.key === "ArrowLeft"
                ? "left"
                : e.key === "ArrowUp"
                  ? "up"
                  : "down";
          useTabs.getState().splitFocused(action);
        }
        return;
      }

      // Any non-arrow key cancels the pending split chord, so typing after ⌘K
      // never accidentally splits.
      const isChordStarter = mod && !e.shiftKey && e.key.toLowerCase() === "k";
      if (chord.active && !isChordStarter) endChord();

      if (mod) {
        // Window zoom shortcuts (Cmd/Ctrl + =/+, -, 0).
        if (e.key === "=" || e.key === "+" || e.key === "NumpadAdd") {
          e.preventDefault();
          useZoom.getState().zoomIn();
          return;
        }
        if (e.key === "-" || e.key === "NumpadSubtract") {
          e.preventDefault();
          useZoom.getState().zoomOut();
          return;
        }
        if (e.key === "0" || e.key === "Numpad0") {
          e.preventDefault();
          useZoom.getState().resetZoom();
          return;
        }

        const key = e.key.toLowerCase();
        const inEditor = !!target && !!target.closest(".cm-editor, .cm-content");

        // Let the body/response editor own these: ⌘/ toggles line comments,
        // ⌘F opens in-pane search, ⌘D selects the next occurrence, ⌘⇧L selects
        // all occurrences.
        if (
          inEditor &&
          (key === "/" || key === "d" || (key === "f" && !e.shiftKey) || (e.shiftKey && key === "l"))
        ) {
          return;
        }

        if (e.shiftKey) {
          if (key === "e") {
            e.preventDefault();
            useUi.getState().setEnvManagerOpen(true);
          } else if (key === "f") {
            e.preventDefault();
            prettifyJson();
          } else if (key === "l") {
            e.preventDefault();
            toggleTheme();
          } else if (key === "c") {
            e.preventDefault();
            useUi.getState().setSnippetOpen(true);
          }
          return;
        }
        if (key === "enter") {
          e.preventDefault();
          const d = getFocusedDraft();
          if (d) sendDraft(d);
        } else if (key === "s") {
          e.preventDefault();
          const d = getFocusedDraft();
          if (d) saveDraft(d);
        } else if (key === "n") {
          e.preventDefault();
          useTabs.getState().newTab();
        } else if (key === "w") {
          e.preventDefault();
          closeActiveTab();
        } else if (key === "l") {
          e.preventDefault();
          focusUrlInput();
        } else if (key === "k") {
          e.preventDefault();
          startChord();
        } else if (key === "f") {
          e.preventDefault();
          // Route ⌘F: request/response floating search when focused in a pane,
          // sidebar collection search otherwise.
          if (useSearch.getState().openActiveSearch()) return;
          focusSearchInput();
        } else if (key === "e") {
          e.preventDefault();
          cycleEnvironment();
        } else if (key === "/") {
          e.preventDefault();
          useUi.getState().toggleShortcuts();
        }
      } else if (!inEditable && e.key === "?") {
        e.preventDefault();
        useUi.getState().toggleShortcuts();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      endChord();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex h-full flex-col">
        <TopBar />
        <div className="flex min-h-0 flex-1">
          <ResizablePanelGroup direction="horizontal" className="h-full w-full">
            <ResizablePanel defaultSize={18} minSize={14} maxSize={32}>
              <Sidebar />
            </ResizablePanel>
            <ResizableHandle className="w-px bg-border" />
            <ResizablePanel defaultSize={82}>
              <div className="flex h-full flex-col">
                {hasTabs ? <PaneWorkspace /> : <EmptyWorkspace />}
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
        <SaveRequestDialog open={saveOpen} onOpenChange={setSaveOpen} draft={saveAsDraft} />
      </div>
      <Toaster position="bottom-right" />
      <ShortcutsDialog />
      <CodeSnippetDialog />
      <UnsavedChangesDialog />
      <UpdateModal />
      <AboutModal />
    </TooltipProvider>
  );
}

function cycleEnvironment() {
  const { environments, activeEnvironmentId, setActiveEnvironment } = useData.getState();
  const userEnvs = environments.filter((e) => !e.is_global);
  if (userEnvs.length === 0) return;
  const idx = userEnvs.findIndex((e) => e.id === activeEnvironmentId);
  const next = userEnvs[(idx + 1) % userEnvs.length];
  setActiveEnvironment(next.id);
}
