import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";

export interface InlineEditableTextHandle {
  startEdit: () => void;
}

interface InlineEditableTextProps {
  value: string;
  onCommit: (value: string) => void;
  className?: string;
  inputClassName?: string;
  onEditStateChange?: (editing: boolean) => void;
}

/**
 * Reusable inline-rename text. Renders a label normally and swaps to an
 * auto-focused, pre-selected <input> while editing. Commit on Enter/blur
 * (trimmed, non-empty, changed), cancel on Escape.
 */
export const InlineEditableText = forwardRef<InlineEditableTextHandle, InlineEditableTextProps>(
  function InlineEditableText({ value, onCommit, className, inputClassName, onEditStateChange }, ref) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(value);
    const inputRef = useRef<HTMLInputElement>(null);
    const doneRef = useRef(false);

    const onEditStateChangeRef = useRef(onEditStateChange);
    useEffect(() => {
      onEditStateChangeRef.current = onEditStateChange;
    });
    useEffect(() => {
      onEditStateChangeRef.current?.(editing);
    }, [editing]);

    const startEdit = useCallback(() => {
      setDraft(value);
      doneRef.current = false;
      setEditing(true);
    }, [value]);

    useImperativeHandle(ref, () => ({ startEdit }), [startEdit]);

    useEffect(() => {
      if (!editing) return;
      const id = requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
      return () => cancelAnimationFrame(id);
    }, [editing]);

    const finish = useCallback(
      (save: boolean) => {
        if (doneRef.current) return;
        doneRef.current = true;
        setEditing(false);
        if (save) {
          const trimmed = draft.trim();
          if (trimmed && trimmed !== value) onCommit(trimmed);
        } else {
          setDraft(value);
        }
      },
      [draft, value, onCommit],
    );

    if (editing) {
      return (
        <input
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") {
              e.preventDefault();
              finish(true);
            } else if (e.key === "Escape") {
              e.preventDefault();
              finish(false);
            }
          }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          className={cn(
            "w-full min-w-0 rounded-sm border border-primary bg-background px-1 text-foreground outline-none ring-1 ring-primary/40 focus:ring-2 focus:ring-primary",
            className,
            inputClassName,
          )}
        />
      );
    }

    return <span className={className}>{value}</span>;
  },
);
