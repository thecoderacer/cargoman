import { cn } from "@/lib/utils";
import { methodColor } from "@/lib/format";

export function MethodBadge({
  method,
  className,
}: {
  method: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "font-mono text-[11px] font-semibold uppercase tracking-wide",
        methodColor(method),
        className,
      )}
    >
      {method || "GET"}
    </span>
  );
}
