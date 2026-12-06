import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from "react";
import CodeMirror, { type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import {
  highlightSelectionMatches,
  selectNextOccurrence,
  selectSelectionMatches,
} from "@codemirror/search";
import { closeCmSearch, cmSearch, openCmSearch } from "@/lib/cmSearch";
import { jsoncLanguage, jsoncFoldService } from "@/lib/jsonc";
import { FloatingSearch } from "./FloatingSearch";
import {
  bracketMatching,
  codeFolding,
  foldAll,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
  unfoldAll,
} from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { EditorState } from "@codemirror/state";
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  MatchDecorator,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";

export interface JsonEditorHandle {
  foldAll: () => void;
  unfoldAll: () => void;
  openSearch: () => boolean;
  closeSearch: () => void;
}

const jsonHighlight = HighlightStyle.define([
  { tag: tags.propertyName, color: "var(--syntax-key)" },
  { tag: tags.string, color: "var(--syntax-string)" },
  { tag: tags.number, color: "var(--syntax-number)" },
  { tag: tags.bool, color: "var(--syntax-boolean)" },
  { tag: tags.null, color: "var(--syntax-boolean)" },
  { tag: tags.bracket, color: "var(--foreground)" },
  { tag: tags.punctuation, color: "var(--foreground)" },
  { tag: tags.separator, color: "var(--muted-foreground)" },
  { tag: tags.invalid, color: "var(--destructive)" },
  { tag: tags.comment, color: "var(--muted-foreground)", fontStyle: "italic" },
]);

const cmTheme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "12.5px",
    backgroundColor: "transparent",
  },
  ".cm-scroller": {
    fontFamily: '"SF Mono", "JetBrains Mono", Menlo, monospace',
    fontSize: "12.5px",
    lineHeight: "1.5",
  },
  ".cm-content": {
    caretColor: "var(--foreground)",
  },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "var(--muted-foreground)",
    border: "none",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    paddingLeft: "8px",
    paddingRight: "10px",
  },
  ".cm-activeLine": {
    backgroundColor: "var(--cm-active-line-bg)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "transparent",
    color: "var(--foreground)",
  },
  ".cm-foldGutter .cm-gutterElement": {
    cursor: "pointer",
    padding: "0 2px",
  },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--elevated)",
    border: "1px solid var(--border)",
    color: "var(--muted-foreground)",
    borderRadius: "3px",
    padding: "0 4px",
    fontFamily: '"SF Mono", "JetBrains Mono", Menlo, monospace',
  },
  ".cm-selectionBackground": {
    backgroundColor: "var(--cm-selection-bg-unfocused) !important",
  },
  "&.cm-focused .cm-selectionBackground": {
    backgroundColor: "var(--cm-selection-bg) !important",
  },
  ".cm-selectionMatch": {
    backgroundColor: "var(--cm-selection-match-bg) !important",
    outline: "1px solid var(--cm-selection-match-outline) !important",
  },
  // The blue "matching word" highlight must not cover the amber search
  // highlight when both target the same match (our !important would otherwise
  // beat CodeMirror's built-in `.cm-searchMatch .cm-selectionMatch` rule).
  ".cm-searchMatch .cm-selectionMatch": {
    backgroundColor: "transparent !important",
    outline: "none !important",
  },
  ".cm-searchMatch": {
    backgroundColor: "var(--cm-search-match-bg) !important",
  },
  ".cm-searchMatch-selected": {
    backgroundColor: "var(--cm-search-match-selected-bg) !important",
    outline: "1.5px solid var(--cm-search-match-outline) !important",
    borderRadius: "2px",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeft: "1.5px solid var(--foreground) !important",
    marginLeft: "-0.75px !important",
  },
  ".cm-matchingBracket": {
    backgroundColor: "var(--primary)33",
    outline: "1px solid var(--primary)",
  },
});

const foldAllKeymap = keymap.of([
  { key: "Mod-Alt-[", run: foldAll },
  { key: "Mod-Alt-]", run: unfoldAll },
]);

// VS Code / Sublime-style multi-cursor: Cmd+D selects the next occurrence,
// Cmd+Shift+L selects all occurrences. (Cmd+U soft-undo and Escape→single
// cursor already come from historyKeymap / defaultKeymap.) Deliberately NOT
// including `searchKeymap`'s Mod-f here — ⌘F is routed by the app to the
// floating widget, so the default openSearchPanel never opens.
const multiCursorKeymap = keymap.of([
  { key: "Mod-d", run: selectNextOccurrence, preventDefault: true },
  { key: "Mod-Shift-l", run: selectSelectionMatches },
]);

const resolvedVarMark = Decoration.mark({
  attributes: {
    style:
      "color: var(--var-resolved); background-color: var(--var-resolved-bg); border-radius: 2px; font-weight: 500;",
  },
});

const unresolvedVarMark = Decoration.mark({
  attributes: {
    style:
      "color: var(--var-unresolved); background-color: var(--var-unresolved-bg); border-radius: 2px; font-weight: 500;",
  },
});

/** Highlight `{{variable}}` placeholders: resolved amber, unresolved rose. */
function variableHighlightExtension(vars: Record<string, string>) {
  const decorator = new MatchDecorator({
    regexp: /\{\{\s*([\w.-]+)\s*\}\}/g,
    decoration: (match) => (match[1] in vars ? resolvedVarMark : unresolvedVarMark),
  });

  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = decorator.createDeco(view);
      }
      update(update: ViewUpdate) {
        this.decorations = decorator.updateDeco(update, this.decorations);
      }
    },
    { decorations: (v) => v.decorations },
  );
}

interface JsonEditorProps {
  value: string;
  onChange?: (value: string) => void;
  editable?: boolean;
  className?: string;
  /** When provided, `{{variable}}` placeholders are highlighted (resolved vs unresolved). */
  vars?: Record<string, string>;
}

export const JsonEditor = forwardRef<JsonEditorHandle, JsonEditorProps>(
  function JsonEditor({ value, onChange, editable = false, className, vars }, ref) {
    const cmRef = useRef<ReactCodeMirrorRef>(null);
    const [searchState, setSearchState] = useState<{
      open: boolean;
      view: EditorView | null;
      focusSeq: number;
    }>({
      open: false,
      view: null,
      focusSeq: 0,
    });
    const searchUpdateRef = useRef<(() => void) | null>(null);

    const openSearch = useCallback((): boolean => {
      const v = cmRef.current?.view;
      if (!v) return false;
      openCmSearch(v);
      setSearchState((prev) => ({ open: true, view: v, focusSeq: prev.focusSeq + 1 }));
      return true;
    }, []);

    const closeSearch = useCallback(() => {
      const v = cmRef.current?.view;
      if (v) {
        closeCmSearch(v);
        v.focus();
      }
      setSearchState((prev) => ({ open: false, view: null, focusSeq: prev.focusSeq }));
    }, []);

    const handleSearchSubscribe = useCallback((cb: (() => void) | null) => {
      searchUpdateRef.current = cb;
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        foldAll: () => {
          const v = cmRef.current?.view;
          if (v) foldAll(v);
        },
        unfoldAll: () => {
          const v = cmRef.current?.view;
          if (v) unfoldAll(v);
        },
        openSearch,
        closeSearch,
      }),
      [openSearch, closeSearch],
    );

    const extensions = useMemo(() => {
      const ext = [
        lineNumbers(),
        codeFolding(),
        foldGutter({ openText: "▾", closedText: "▸" }),
        jsoncLanguage,
        jsoncFoldService,
        syntaxHighlighting(jsonHighlight),
        bracketMatching(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        drawSelection(),
        EditorState.allowMultipleSelections.of(true),
        // Custom decoration-only search: highlights matches + active match without
        // mutating `view.state.selection` or mounting `.cm-panels`.
        cmSearch(),
        // Recompute the counter when the document changes. Deliberately NOT on
        // selectionSet: firing a full-document scan on every mouse-drag selection
        // change stalls the editor and makes drag-selection jump/expand.
        EditorView.updateListener.of((update) => {
          if (update.docChanged) searchUpdateRef.current?.();
        }),
        highlightSelectionMatches({ highlightWordAroundCursor: true }),
        cmTheme,
        foldAllKeymap,
        // ⌘F opens this editor's floating search (fires when the editor has
        // focus, so it works regardless of the app-level pane tracking).
        keymap.of([{ key: "Mod-f", run: () => openSearch(), preventDefault: true }]),
        multiCursorKeymap,
        keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap, ...closeBracketsKeymap]),
      ];
      if (editable) {
        ext.push(history(), indentOnInput(), closeBrackets());
      } else {
        ext.push(EditorState.readOnly.of(true));
      }
      if (vars) ext.push(variableHighlightExtension(vars));
      return ext;
    }, [editable, vars, openSearch]);

    return (
      <div className="relative h-full">
        <CodeMirror
          ref={cmRef}
          value={value}
          onChange={onChange}
          // Keep `editable` true even for read-only editors: the read-only
          // behavior comes from `EditorState.readOnly.of(true)` below, which
          // leaves `.cm-content` `contenteditable=true` (focusable + keyboard
          // shortcuts work). Passing `editable={false}` would set
          // `contenteditable=false`, which WKWebView won't reliably focus.
          editable
          height="100%"
          basicSetup={false}
          theme="none"
          extensions={extensions}
          className={className}
          style={{ height: "100%" }}
        />
        {searchState.open && (
          <FloatingSearch
            view={searchState.view}
            readOnly={!editable}
            focusSeq={searchState.focusSeq}
            onClose={closeSearch}
            onSubscribe={handleSearchSubscribe}
          />
        )}
      </div>
    );
  },
);
