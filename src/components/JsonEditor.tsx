import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import CodeMirror, { type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import {
  closeSearchPanel,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from "@codemirror/search";
import { jsoncLanguage, jsoncFoldService } from "@/lib/jsonc";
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
  openSearch: () => void;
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
    backgroundColor: "var(--elevated)",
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
  ".cm-searchMatch": {
    backgroundColor: "var(--cm-search-match-bg) !important",
  },
  ".cm-searchMatch-selected": {
    backgroundColor: "var(--cm-search-match-selected-bg) !important",
    outline: "1px solid var(--cm-search-match-outline) !important",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeft: "1.5px solid var(--foreground) !important",
    marginLeft: "-0.75px !important",
  },
  ".cm-matchingBracket": {
    backgroundColor: "var(--primary)33",
    outline: "1px solid var(--primary)",
  },
  ".cm-panel.cm-search": {
    backgroundColor: "var(--elevated)",
    borderBottom: "1px solid var(--border)",
    color: "var(--foreground)",
  },
  ".cm-panel.cm-search input, .cm-panel.cm-search button": {
    backgroundColor: "var(--surface)",
    color: "var(--foreground)",
    border: "1px solid var(--border)",
  },
});

const foldAllKeymap = keymap.of([
  { key: "Mod-Alt-[", run: foldAll },
  { key: "Mod-Alt-]", run: unfoldAll },
]);

// `searchKeymap` provides: Mod-f (openSearchPanel), Mod-d (selectNextOccurrence),
// Mod-Shift-l (selectSelectionMatches), Escape/F3/Mod-g inside the search panel.
// (Cmd+U soft-undo and Escape→single cursor come from historyKeymap/defaultKeymap.)
const searchAndMultiCursorKeymap = keymap.of(searchKeymap);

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
        openSearch: () => {
          const v = cmRef.current?.view;
          if (v) openSearchPanel(v);
        },
        closeSearch: () => {
          const v = cmRef.current?.view;
          if (v) closeSearchPanel(v);
        },
      }),
      [],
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
        search({ top: true }),
        highlightSelectionMatches({ highlightWordAroundCursor: true }),
        cmTheme,
        foldAllKeymap,
        searchAndMultiCursorKeymap,
        keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap, ...closeBracketsKeymap]),
      ];
      if (editable) {
        ext.push(history(), indentOnInput(), closeBrackets());
      } else {
        ext.push(EditorState.readOnly.of(true));
      }
      if (vars) ext.push(variableHighlightExtension(vars));
      return ext;
    }, [editable, vars]);

    return (
      <CodeMirror
        ref={cmRef}
        value={value}
        onChange={onChange}
        editable={editable}
        height="100%"
        basicSetup={false}
        theme="none"
        extensions={extensions}
        className={className}
        style={{ height: "100%" }}
      />
    );
  },
);
