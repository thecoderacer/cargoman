import { useEffect, useState } from "react";
import { toast } from "sonner";
import { listen } from "@tauri-apps/api/event";
import { Code, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { RequestConfig } from "@/components/RequestConfig";
import { RequestTabs } from "@/components/RequestTabs";
import { ResponseViewer } from "@/components/ResponseViewer";
import { SaveRequestDialog } from "@/components/SaveRequestDialog";
import { ShortcutsDialog } from "@/components/ShortcutsDialog";
import { CodeSnippetDialog } from "@/components/CodeSnippetDialog";
import { UpdateModal } from "@/components/UpdateModal";
import { AboutModal } from "@/components/AboutModal";
import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";
import { UrlBar } from "@/components/UrlBar";
import { Breadcrumb } from "@/components/Breadcrumb";
import { CargomanLogo } from "@/components/CargomanLogo";
import { useData } from "@/store/data";
import { useTabs } from "@/store/tabs";
import { useTheme } from "@/store/theme";
import type { ThemePreference } from "@/store/theme";
import { useUi } from "@/store/ui";
import { useLayout } from "@/store/layout";
import { useUpdater } from "@/store/updater";
import type { RequestDraft } from "@/store/tabs";
import { api } from "@/lib/tauri";
import { openExternal } from "@/lib/openExternal";
import type { HttpRequestInput } from "@/lib/types";

function bodyContent(draft: RequestDraft) {
  const body = draft.body;
  if (body.body_type === "json") return body.raw;
  if (body.body_type === "form") return JSON.stringify(body.form_fields);
  return "";
}

function closeActiveTab() {
  const { activeTabId } = useTabs.getState();
  if (activeTabId) useTabs.getState().closeTab(activeTabId);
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
  const { tabs, activeTabId } = useTabs.getState();
  const draft = tabs.find((t) => t.tabId === activeTabId);
  if (!draft || draft.body.body_type !== "json") return;
  try {
    const pretty = JSON.stringify(JSON.parse(draft.body.raw), null, 2);
    useTabs.getState().updateActive({ body: { ...draft.body, raw: pretty } });
    toast.success("JSON formatted");
  } catch {
    toast.error("Invalid JSON — cannot format");
  }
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
      <div className="text-xs text-muted-foreground">
        No open requests — press <kbd className="rounded bg-elevated px-1 font-mono">⌘N</kbd> to start
      </div>
      <a
        href="https://github.com/thecoderacer/"
        onClick={(e) => {
          e.preventDefault();
          openExternal("https://github.com/thecoderacer/");
        }}
        className="mt-6 font-mono text-[11px] text-muted-foreground/60 hover:text-muted-foreground"
      >
        In Rust We Trust · v0.1.1-alpha · github.com/thecoderacer
      </a>
    </div>
  );
}

export default function App() {
  const [saveOpen, setSaveOpen] = useState(false);
  const activeDraft = useTabs((s) => s.tabs.find((t) => t.tabId === s.activeTabId) ?? null);
  const hasTabs = useTabs((s) => s.tabs.length > 0);
  const paneLayout = useLayout((s) => s.paneLayout);
  const panesHorizontal = paneLayout !== "top-bottom";
  const requestFirst = paneLayout !== "right-left";

  useEffect(() => {
    useData
      .getState()
      .refresh()
      .catch((e) => console.error(e));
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
      } catch {
        // Running outside a Tauri window (plain web dev) — no menu events.
      }
    })();
    return () => unlisteners.forEach((u) => u());
  }, []);

  const send = async () => {
    const { tabs, activeTabId } = useTabs.getState();
    const draft = tabs.find((t) => t.tabId === activeTabId);
    if (!draft) return;
    if (!draft.url.trim()) {
      toast.warning("Enter a request URL first");
      return;
    }
    useTabs.getState().setSending(draft.tabId, true);
    try {
      const input: HttpRequestInput = {
        method: draft.method,
        url: draft.url,
        headers: draft.headers,
        query_params: draft.queryParams,
        body: draft.body,
        auth: draft.auth,
        environment_id: useData.getState().activeEnvironmentId,
        timeout_ms: 30000,
        verify_ssl: draft.verifySsl,
      };
      const resp = await api.executeHttpRequest(input);
      useTabs.getState().setResponse(draft.tabId, resp);
    } catch (e) {
      useTabs.getState().setResponse(draft.tabId, {
        status_code: null,
        status_text: "",
        headers: [],
        body: "",
        pretty_body: "",
        size_bytes: 0,
        duration_ms: 0,
        error: String(e),
        missing_variables: [],
      });
    } finally {
      useTabs.getState().setSending(draft.tabId, false);
      useData.getState().refreshHistory().catch(() => {});
    }
  };

  const save = async () => {
    const { tabs, activeTabId } = useTabs.getState();
    const draft = tabs.find((t) => t.tabId === activeTabId);
    if (!draft) return;
    if (draft.requestId) {
      try {
        await api.updateRequest({
          id: draft.requestId,
          name: draft.name,
          method: draft.method,
          url: draft.url,
          queryParamsJson: JSON.stringify(draft.queryParams),
          headersJson: JSON.stringify(draft.headers),
          bodyType: draft.body.body_type,
          bodyContent: bodyContent(draft),
          authJson: JSON.stringify(draft.auth),
        });
        useTabs.getState().setClean(draft.tabId);
        await useData.getState().refreshCollections();
        toast.success("Request saved");
      } catch (e) {
        toast.error(String(e));
      }
    } else {
      setSaveOpen(true);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement | null;
      const inEditable =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (mod) {
        const key = e.key.toLowerCase();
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
          send();
        } else if (key === "s") {
          e.preventDefault();
          save();
        } else if (key === "n") {
          e.preventDefault();
          useTabs.getState().newTab();
        } else if (key === "w") {
          e.preventDefault();
          closeActiveTab();
        } else if (key === "l") {
          e.preventDefault();
          focusUrlInput();
        } else if (key === "f" || key === "k") {
          e.preventDefault();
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
    return () => window.removeEventListener("keydown", onKey);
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
                {hasTabs ? (
                  <>
                    <RequestTabs />
                    {activeDraft && (
                      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
                        <Breadcrumb />
                        <div className="ml-auto flex shrink-0 items-center gap-1.5">
                          <Button size="sm" className="h-7" onClick={save}>
                            <Save className="mr-1 h-3.5 w-3.5" /> Save
                          </Button>
                          <Button
                            size="icon"
                            variant="outline"
                            className="h-7 w-7"
                            title="Generate Code Snippet (⌘⇧C)"
                            onClick={() => useUi.getState().setSnippetOpen(true)}
                          >
                            <Code className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                    <UrlBar onSend={send} />
                    <div className="flex min-h-0 flex-1">
                      <ResizablePanelGroup
                        direction={panesHorizontal ? "horizontal" : "vertical"}
                        className="h-full w-full"
                      >
                        {requestFirst ? (
                          <>
                            <ResizablePanel
                              key="request"
                              defaultSize={55}
                              minSize={25}
                              className="flex flex-col overflow-hidden"
                            >
                              <RequestConfig />
                            </ResizablePanel>
                            <ResizableHandle
                              orientation={panesHorizontal ? "vertical" : "horizontal"}
                              className={panesHorizontal ? "w-px bg-border" : "h-px bg-border"}
                            />
                            <ResizablePanel key="response" defaultSize={45} minSize={20}>
                              <ResponseViewer />
                            </ResizablePanel>
                          </>
                        ) : (
                          <>
                            <ResizablePanel key="response" defaultSize={45} minSize={20}>
                              <ResponseViewer />
                            </ResizablePanel>
                            <ResizableHandle
                              orientation={panesHorizontal ? "vertical" : "horizontal"}
                              className={panesHorizontal ? "w-px bg-border" : "h-px bg-border"}
                            />
                            <ResizablePanel
                              key="request"
                              defaultSize={55}
                              minSize={25}
                              className="flex flex-col overflow-hidden"
                            >
                              <RequestConfig />
                            </ResizablePanel>
                          </>
                        )}
                      </ResizablePanelGroup>
                    </div>
                  </>
                ) : (
                  <EmptyWorkspace />
                )}
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
        <SaveRequestDialog open={saveOpen} onOpenChange={setSaveOpen} draft={activeDraft} />
      </div>
      <Toaster position="bottom-right" />
      <ShortcutsDialog />
      <CodeSnippetDialog />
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
