import { Code, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { useTabs, type Pane, type PaneNode, type RequestDraft } from "@/store/tabs";
import { useLayout } from "@/store/layout";
import { useUi } from "@/store/ui";
import { PaneIdContext } from "@/lib/pane-context";
import { sendDraft, saveDraft } from "@/lib/send-save";
import { RequestTabs } from "./RequestTabs";
import { UrlBar } from "./UrlBar";
import { Breadcrumb } from "./Breadcrumb";
import { RequestConfig } from "./RequestConfig";
import { ResponseViewer } from "./ResponseViewer";

function EditorSplit() {
  const paneLayout = useLayout((s) => s.paneLayout);
  const panesHorizontal = paneLayout !== "top-bottom";
  const requestFirst = paneLayout !== "right-left";

  return (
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
  );
}

function PaneView({ pane }: { pane: Pane }) {
  const tabs = useTabs((s) => s.tabs);
  const focusPane = useTabs((s) => s.focusPane);

  const drafts = pane.tabIds
    .map((id) => tabs.find((t) => t.tabId === id))
    .filter((t): t is RequestDraft => !!t);
  const activeDraft = pane.activeTabId
    ? (tabs.find((t) => t.tabId === pane.activeTabId) ?? null)
    : null;

  return (
    <PaneIdContext.Provider value={pane.id}>
      <div
        className="flex h-full min-w-0 flex-col"
        onMouseDownCapture={() => focusPane(pane.id)}
      >
        <RequestTabs pane={pane} />
        {activeDraft && (
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
            <Breadcrumb />
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <Button size="sm" className="h-7" onClick={() => saveDraft(activeDraft)}>
                <Save className="mr-1 h-3.5 w-3.5" /> Save
              </Button>
              <Button
                size="icon"
                variant="outline"
                className="h-7 w-7"
                title="Generate Code Snippet (⌘ ⇧ C)"
                onClick={() => useUi.getState().setSnippetOpen(true)}
              >
                <Code className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
        {drafts.length > 0 ? (
          <>
            <UrlBar onSend={() => activeDraft && sendDraft(activeDraft)} />
            <div className="flex min-h-0 flex-1">
              <EditorSplit />
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
            No open request in this pane
          </div>
        )}
      </div>
    </PaneIdContext.Provider>
  );
}

function PaneNodeView({ node }: { node: PaneNode }) {
  if (node.type === "pane") return <PaneView pane={node} />;

  return (
    <ResizablePanelGroup direction={node.direction} className="h-full w-full">
      <ResizablePanel defaultSize={node.firstSize} minSize={15}>
        <PaneNodeView node={node.first} />
      </ResizablePanel>
      <ResizableHandle
        orientation={node.direction === "horizontal" ? "vertical" : "horizontal"}
        className={node.direction === "horizontal" ? "w-px bg-border" : "h-px bg-border"}
      />
      <ResizablePanel defaultSize={100 - node.firstSize} minSize={15}>
        <PaneNodeView node={node.second} />
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

export function PaneWorkspace() {
  const root = useTabs((s) => s.root);
  return <PaneNodeView node={root} />;
}
