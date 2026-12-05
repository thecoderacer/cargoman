import { cn } from "@/lib/utils";

const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent);

function displayKey(key: string): string {
  return key === "⌘" && !IS_MAC ? "Ctrl" : key;
}

/** A group of separated keycaps, e.g. `[⌘] [K] [→]`. */
export function KbdShortcut({ keys, className }: { keys: string[]; className?: string }) {
  if (keys.length === 0) return null;
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      {keys.map((k, i) => (
        <kbd
          key={`${k}-${i}`}
          className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded border border-border bg-muted/70 px-1.5 font-mono text-[11px] font-medium text-muted-foreground shadow-[0_1px_0_0_rgba(0,0,0,0.05)]"
        >
          {displayKey(k)}
        </kbd>
      ))}
    </span>
  );
}
