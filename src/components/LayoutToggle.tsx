import type { LucideIcon } from "lucide-react";
import { ArrowLeftRight, Columns2, Rows2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useLayout, type PaneLayout } from "@/store/layout";

interface LayoutMeta {
  Icon: LucideIcon;
  label: string;
  next: PaneLayout;
  nextLabel: string;
}

const LAYOUT_META: Record<PaneLayout, LayoutMeta> = {
  "top-bottom": {
    Icon: Rows2,
    label: "Top / Bottom",
    next: "left-right",
    nextLabel: "Left / Right",
  },
  "left-right": {
    Icon: Columns2,
    label: "Left / Right",
    next: "right-left",
    nextLabel: "Right / Left",
  },
  "right-left": {
    Icon: ArrowLeftRight,
    label: "Right / Left",
    next: "top-bottom",
    nextLabel: "Top / Bottom",
  },
};

export function LayoutToggle() {
  const paneLayout = useLayout((s) => s.paneLayout);
  const setPaneLayout = useLayout((s) => s.setPaneLayout);
  const { Icon, label, next, nextLabel } = LAYOUT_META[paneLayout];

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-7 w-7"
          aria-label="Switch request/response layout"
          onClick={() => setPaneLayout(next)}
        >
          <Icon className="h-3.5 w-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        Layout: {label} — click for {nextLabel}
      </TooltipContent>
    </Tooltip>
  );
}
