import { cn } from "@/lib/utils";
import type { VarSegment } from "@/lib/variables";

/**
 * Renders variable segments as inline spans: resolved tokens amber, unresolved
 * tokens rose, plain text inherits the surrounding color.
 */
export function VariableText({
  segments,
  className,
}: {
  segments: VarSegment[];
  className?: string;
}) {
  return (
    <span className={className}>
      {segments.map((s, i) =>
        s.kind === "plain" ? (
          <span key={i}>{s.text}</span>
        ) : (
          <span
            key={i}
            className={cn(
              "rounded px-0.5 font-medium",
              s.kind === "resolved"
                ? "bg-amber-500/15 text-amber-600 dark:bg-amber-400/15 dark:text-amber-400"
                : "bg-rose-500/15 text-rose-600 dark:bg-rose-400/15 dark:text-rose-400",
            )}
          >
            {s.text}
          </span>
        ),
      )}
    </span>
  );
}
