import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { VariableText } from "./VariableText";
import type { VarSegment } from "@/lib/variables";

interface HighlightedInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "className"> {
  value: string;
  onChange: (value: string) => void;
  segments: VarSegment[];
  /** Outer wrapper classes: border, background, height, radius, focus. */
  className?: string;
  /** Shared text classes applied identically to the overlay and the transparent input. */
  textClassName?: string;
}

/**
 * An `<input>` with a pixel-synced, pointer-events-none backdrop overlay that
 * highlights `{{variable}}` tokens while the real input stays interactive
 * (transparent text, visible caret). The overlay mirrors the input's font,
 * padding, and horizontal scroll.
 */
export function HighlightedInput({
  value,
  onChange,
  segments,
  className,
  textClassName,
  ...props
}: HighlightedInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  const syncScroll = () => {
    if (inputRef.current && overlayRef.current) {
      overlayRef.current.scrollLeft = inputRef.current.scrollLeft;
    }
  };

  useLayoutEffect(syncScroll, [value]);

  return (
    <div className={cn("relative overflow-hidden", className)}>
      <div
        ref={overlayRef}
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 flex items-center overflow-hidden",
          textClassName,
        )}
      >
        <VariableText segments={segments} className="whitespace-pre" />
      </div>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={syncScroll}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        className={cn(
          "relative h-full w-full bg-transparent text-transparent caret-[var(--foreground)] outline-none placeholder:text-muted-foreground",
          textClassName,
        )}
        {...props}
      />
    </div>
  );
}
