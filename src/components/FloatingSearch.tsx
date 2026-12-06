import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, X } from "lucide-react";
import { SearchQuery } from "@codemirror/search";
import { EditorView } from "@codemirror/view";
import {
  cmSearchField,
  navigateCmSearch,
  replaceAllCmMatches,
  replaceCurrentCmMatch,
  updateCmSearchQuery,
} from "@/lib/cmSearch";
import { cn } from "@/lib/utils";

interface Flags {
  caseSensitive: boolean;
  wholeWord: boolean;
  regexp: boolean;
}

/** Minimal structural view of a `SearchQuery.getCursor` result cursor. */
interface MatchCursor {
  done: boolean;
  value: { from: number; to: number };
  next(): MatchCursor;
}

interface FloatingSearchProps {
  view: EditorView | null;
  readOnly: boolean;
  /** Incremented each time the user triggers ⌘F so an already-open widget re-focuses. */
  focusSeq: number;
  onClose: () => void;
  /** Register a callback fired when the view's doc changes. */
  onSubscribe: (cb: (() => void) | null) => void;
}

export function FloatingSearch({ view, readOnly, focusSeq, onClose, onSubscribe }: FloatingSearchProps) {
  const [query, setQuery] = useState(
    () => view?.state.field(cmSearchField, false)?.query.search ?? "",
  );
  const [flags, setFlags] = useState<Flags>(() => {
    const q = view?.state.field(cmSearchField, false)?.query;
    return {
      caseSensitive: q?.caseSensitive ?? false,
      wholeWord: q?.wholeWord ?? false,
      regexp: q?.regexp ?? false,
    };
  });
  const [replaceText, setReplaceText] = useState(
    () => view?.state.field(cmSearchField, false)?.query.replace ?? "",
  );
  const [expanded, setExpanded] = useState(false);
  const [result, setResult] = useState<{ total: number; current: number }>({ total: 0, current: -1 });

  const findRef = useRef<HTMLInputElement>(null);
  const refreshRafRef = useRef<number | null>(null);

  // Keep the latest query/flags available to the update listener without
  // re-subscribing on every keystroke.
  const specRef = useRef({ search: query, ...flags });
  specRef.current = { search: query, ...flags };

  // Recompute the match counter, debounced to the next animation frame.
  const refresh = useCallback(() => {
    if (!view) return;
    if (refreshRafRef.current != null) return;
    refreshRafRef.current = requestAnimationFrame(() => {
      refreshRafRef.current = null;
      if (!view) return;
      const { search, caseSensitive, wholeWord, regexp } = specRef.current;
      const q = new SearchQuery({ search, caseSensitive, wholeWord, regexp });
      if (!q.valid) {
        setResult({ total: 0, current: -1 });
        return;
      }
      let total = 0;
      let current = -1;
      const active = view.state.field(cmSearchField, false)?.activeMatch ?? null;
      const cursor = q.getCursor(view.state) as unknown as MatchCursor;
      while (!cursor.next().done) {
        const { from, to } = cursor.value;
        if (from >= to) continue;
        if (current < 0 && active && from === active.from && to === active.to) current = total;
        total++;
        if (total >= 1000) break;
      }
      setResult({ total, current });
    });
  }, [view]);

  useEffect(() => {
    onSubscribe(refresh);
    return () => {
      onSubscribe(null);
      if (refreshRafRef.current != null) {
        cancelAnimationFrame(refreshRafRef.current);
        refreshRafRef.current = null;
      }
    };
  }, [onSubscribe, refresh]);

  useEffect(() => {
    if (view) {
      const q = view.state.field(cmSearchField, false)?.query;
      if (q && q.search !== specRef.current.search) {
        const nextFlags = {
          caseSensitive: q.caseSensitive,
          wholeWord: q.wholeWord,
          regexp: q.regexp,
        };
        specRef.current = { search: q.search, ...nextFlags };
        setQuery(q.search);
        setFlags(nextFlags);
      }
    }
    findRef.current?.focus();
    findRef.current?.select();
    refresh();
  }, [focusSeq, view, refresh]);

  const applyQuery = (search: string, nextFlags: Flags) => {
    if (!view) return;
    setQuery(search);
    setFlags(nextFlags);
    // Update the ref synchronously so refresh() below sees the new query
    // (React state won't be committed until the next render).
    specRef.current = { search, ...nextFlags };
    updateCmSearchQuery(
      view,
      new SearchQuery({
        search,
        caseSensitive: nextFlags.caseSensitive,
        wholeWord: nextFlags.wholeWord,
        regexp: nextFlags.regexp,
        replace: replaceText,
      }),
    );
    refresh();
  };

  const updateReplace = (text: string) => {
    setReplaceText(text);
    if (!view) return;
    updateCmSearchQuery(view, new SearchQuery({ ...specRef.current, replace: text }));
  };

  const goNext = () => {
    if (!view) return;
    navigateCmSearch(view, "next");
    refresh();
    findRef.current?.focus();
  };

  const goPrev = () => {
    if (!view) return;
    navigateCmSearch(view, "prev");
    refresh();
    findRef.current?.focus();
  };

  const doReplace = () => {
    if (!view || readOnly) return;
    replaceCurrentCmMatch(view);
    refresh();
    findRef.current?.focus();
  };

  const doReplaceAll = () => {
    if (!view || readOnly) return;
    replaceAllCmMatches(view);
    refresh();
  };

  const onFindKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) goPrev();
      else goNext();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const counter =
    !query.trim()
      ? ""
      : result.total === 0
        ? "No results"
        : result.current >= 0
          ? `${result.current + 1} of ${result.total}`
          : `${result.total} result${result.total === 1 ? "" : "s"}`;

  const toggle = (key: keyof Flags) => {
    const next = { ...flags, [key]: !flags[key] };
    applyQuery(query, next);
  };

  const flagButton = (active: boolean, label: string, onClick: () => void, title: string) => (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={cn(
        "h-5 w-7 shrink-0 rounded px-0.5 font-mono text-[10px] leading-none transition-colors",
        active ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="absolute right-2 top-2 z-30 w-[min(340px,calc(100%-16px))] rounded-lg border border-border bg-popover/95 p-1.5 shadow-lg backdrop-blur-md">
      {/* Row 1: toggle + find input (with inline flags) + counter + nav + close */}
      <div className="flex items-center gap-1">
        {!readOnly && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? "Collapse Replace" : "Expand Replace"}
            className="flex h-7 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
          >
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
        )}

        <div className="relative min-w-0 flex-1">
          <input
            ref={findRef}
            value={query}
            onChange={(e) => applyQuery(e.target.value, flags)}
            onKeyDown={onFindKeyDown}
            placeholder="Find"
            spellCheck={false}
            className="h-7 w-full rounded-md border border-border bg-background px-2 pr-[84px] text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
          <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center">
            {flagButton(flags.caseSensitive, "Aa", () => toggle("caseSensitive"), "Match Case")}
            {flagButton(flags.wholeWord, "ab", () => toggle("wholeWord"), "Match Whole Word")}
            {flagButton(flags.regexp, ".*", () => toggle("regexp"), "Use Regular Expression")}
          </div>
        </div>

        <span className="w-[72px] shrink-0 text-right font-mono text-[10px] text-muted-foreground">
          {counter}
        </span>

        <button
          type="button"
          onClick={goPrev}
          title="Previous Match (⇧ Enter)"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-elevated hover:text-foreground"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={goNext}
          title="Next Match (Enter)"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-elevated hover:text-foreground"
        >
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close (Esc)"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-elevated hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Row 2: replace (collapsible; request body only) */}
      {!readOnly && expanded && (
        <div className="mt-1.5 flex items-center gap-1 border-t border-border pt-1.5">
          <input
            value={replaceText}
            onChange={(e) => updateReplace(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                doReplace();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder="Replace"
            spellCheck={false}
            className="h-7 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
          <button
            type="button"
            onClick={doReplace}
            className="h-7 shrink-0 rounded-md px-2 text-xs text-foreground hover:bg-elevated"
          >
            Replace
          </button>
          <button
            type="button"
            onClick={doReplaceAll}
            className="h-7 shrink-0 rounded-md px-2 text-xs text-foreground hover:bg-elevated"
          >
            Replace All
          </button>
        </div>
      )}
    </div>
  );
}
