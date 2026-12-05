import { cn } from "@/lib/utils";
import * as ResizablePrimitive from "react-resizable-panels";

function ResizablePanelGroup({
  className,
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.PanelGroup>) {
  return (
    <ResizablePrimitive.PanelGroup
      className={cn(
        "flex h-full w-full data-[panel-group-direction=vertical]:flex-col",
        className,
      )}
      {...props}
    />
  );
}

function ResizablePanel({
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.Panel>) {
  return <ResizablePrimitive.Panel {...props} />;
}

function ResizableHandle({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.PanelResizeHandle> & {
  /** Visual orientation of the bar: "vertical" between left/right panes, "horizontal" between top/bottom panes. */
  orientation?: "vertical" | "horizontal";
}) {
  const hitArea =
    orientation === "horizontal"
      ? "after:inset-x-0 after:top-1/2 after:h-1 after:-translate-y-1/2"
      : "after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2";
  return (
    <ResizablePrimitive.PanelResizeHandle
      className={cn(
        "relative flex items-center justify-center bg-border transition-colors after:absolute hover:bg-primary/40",
        hitArea,
        className,
      )}
      {...props}
    />
  );
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup };
