import { SearchQuery } from "@codemirror/search";
import {
  EditorSelection,
  EditorState,
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

export interface SearchMatch {
  from: number;
  to: number;
}

export interface CmSearchState {
  open: boolean;
  query: SearchQuery;
  activeMatch: SearchMatch | null;
}

export const setCmSearchOpen = StateEffect.define<boolean>();
export const setCmSearchQuery = StateEffect.define<SearchQuery>();
export const setCmActiveMatch = StateEffect.define<SearchMatch | null>();

export const cmSearchField = StateField.define<CmSearchState>({
  create() {
    return {
      open: false,
      query: new SearchQuery({ search: "" }),
      activeMatch: null,
    };
  },
  update(value, tr) {
    let { open, query, activeMatch } = value;
    if (tr.docChanged && activeMatch) {
      if (tr.changes.touchesRange(activeMatch.from, activeMatch.to)) {
        activeMatch = null;
      } else {
        activeMatch = {
          from: tr.changes.mapPos(activeMatch.from, 1),
          to: tr.changes.mapPos(activeMatch.to, -1),
        };
      }
    }
    for (const effect of tr.effects) {
      if (effect.is(setCmSearchOpen)) {
        open = effect.value;
        if (!open) activeMatch = null;
      } else if (effect.is(setCmSearchQuery)) {
        const next = effect.value;
        const patternChanged =
          next.search !== query.search ||
          next.caseSensitive !== query.caseSensitive ||
          next.wholeWord !== query.wholeWord ||
          next.regexp !== query.regexp;
        query = next;
        if (patternChanged) activeMatch = null;
      } else if (effect.is(setCmActiveMatch)) {
        activeMatch = effect.value;
      }
    }
    return open === value.open && query === value.query && activeMatch === value.activeMatch
      ? value
      : { open, query, activeMatch };
  },
});

const matchMark = Decoration.mark({ class: "cm-searchMatch" });
const activeMatchMark = Decoration.mark({ class: "cm-searchMatch cm-searchMatch-selected" });
const HIGHLIGHT_MARGIN = 250;

/**
 * Highlights all search matches and the active match using decorations only,
 * without touching `view.state.selection` or mounting a `.cm-panels` DOM bar.
 */
const cmSearchHighlighter = Prec.low(
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(private view: EditorView) {
        this.decorations = this.buildDecorations();
      }
      update(update: ViewUpdate) {
        if (
          update.state.field(cmSearchField) !== update.startState.field(cmSearchField) ||
          update.docChanged ||
          update.viewportChanged
        ) {
          this.decorations = this.buildDecorations();
        }
      }
      buildDecorations(): DecorationSet {
        const { open, query, activeMatch } = this.view.state.field(cmSearchField);
        if (!open || !query.valid) return Decoration.none;

        const builder = new RangeSetBuilder<Decoration>();
        const ranges = this.view.visibleRanges;
        const docLen = this.view.state.doc.length;
        let lastTo = 0;

        for (let i = 0; i < ranges.length; i++) {
          const from = Math.max(0, ranges[i].from - HIGHLIGHT_MARGIN);
          let to = ranges[i].to;
          while (
            i < ranges.length - 1 &&
            to + HIGHLIGHT_MARGIN >= ranges[i + 1].from - HIGHLIGHT_MARGIN
          ) {
            to = ranges[++i].to;
          }
          to = Math.min(docLen, to + HIGHLIGHT_MARGIN);

          const cursor = query.getCursor(this.view.state, from, to);
          for (let step = cursor.next(); !step.done; step = cursor.next()) {
            const m = step.value;
            if (m.from >= lastTo && m.from < m.to) {
              const isActive =
                activeMatch !== null && m.from === activeMatch.from && m.to === activeMatch.to;
              builder.add(m.from, m.to, isActive ? activeMatchMark : matchMark);
              lastTo = m.to;
            }
          }
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations },
  ),
);

export function cmSearch(): Extension {
  return [cmSearchField, cmSearchHighlighter];
}

function firstMatchInRange(
  state: EditorState,
  query: SearchQuery,
  from: number,
  to: number,
): SearchMatch | null {
  const cursor = query.getCursor(state, from, to);
  for (let step = cursor.next(); !step.done; step = cursor.next()) {
    if (step.value.from < step.value.to) {
      return { from: step.value.from, to: step.value.to };
    }
  }
  return null;
}

function lastMatchInRange(
  state: EditorState,
  query: SearchQuery,
  from: number,
  to: number,
): SearchMatch | null {
  let last: SearchMatch | null = null;
  const cursor = query.getCursor(state, from, to);
  for (let step = cursor.next(); !step.done; step = cursor.next()) {
    if (step.value.from < step.value.to) {
      last = { from: step.value.from, to: step.value.to };
    }
  }
  return last;
}

export function openCmSearch(view: EditorView): void {
  const sel = view.state.selection.main;
  const selText =
    !sel.empty && sel.to - sel.from <= 100 ? view.state.sliceDoc(sel.from, sel.to) : "";
  const effects: StateEffect<unknown>[] = [setCmSearchOpen.of(true)];
  if (selText) {
    const prev = view.state.field(cmSearchField, false)?.query;
    effects.push(
      setCmSearchQuery.of(
        new SearchQuery({
          search: selText.replace(/\n/g, "\\n"),
          caseSensitive: prev?.caseSensitive ?? false,
          wholeWord: prev?.wholeWord ?? false,
          regexp: prev?.regexp ?? false,
          replace: prev?.replace ?? "",
        }),
      ),
    );
  }
  view.dispatch({ effects });
}

export function closeCmSearch(view: EditorView): void {
  view.dispatch({ effects: setCmSearchOpen.of(false) });
}

export function updateCmSearchQuery(view: EditorView, query: SearchQuery): void {
  view.dispatch({ effects: setCmSearchQuery.of(query) });
}

export function navigateCmSearch(view: EditorView, direction: "next" | "prev"): boolean {
  const stateField = view.state.field(cmSearchField, false);
  if (!stateField || !stateField.query.valid) return false;
  const { query, activeMatch } = stateField;
  const docLen = view.state.doc.length;

  let match: SearchMatch | null = null;
  if (direction === "next") {
    const anchor = activeMatch ? activeMatch.to : view.state.selection.main.to;
    match =
      firstMatchInRange(view.state, query, anchor, docLen) ??
      firstMatchInRange(view.state, query, 0, docLen);
  } else {
    const anchor = activeMatch ? activeMatch.from : view.state.selection.main.from;
    match =
      lastMatchInRange(view.state, query, 0, anchor) ??
      lastMatchInRange(view.state, query, anchor, docLen) ??
      lastMatchInRange(view.state, query, 0, docLen);
  }

  if (!match) return false;
  view.dispatch({
    effects: [
      setCmActiveMatch.of(match),
      EditorView.scrollIntoView(EditorSelection.range(match.from, match.to), { y: "center" }),
    ],
  });
  return true;
}

function unquoteText(text: string): string {
  return text.replace(/\\([nrt\\])/g, (_, ch: string) =>
    ch === "n" ? "\n" : ch === "r" ? "\r" : ch === "t" ? "\t" : "\\",
  );
}

function computeReplacement(state: EditorState, query: SearchQuery, match: SearchMatch): string {
  const tpl = unquoteText(query.replace);
  if (!query.regexp) return tpl;
  const matched = state.sliceDoc(match.from, match.to);
  const re = new RegExp(query.search, query.caseSensitive ? "u" : "iu");
  const exec = re.exec(matched);
  if (!exec) return tpl;
  return tpl.replace(/\$([$&]|\d+)/g, (m, i: string) => {
    if (i === "&") return exec[0];
    if (i === "$") return "$";
    for (let l = i.length; l > 0; l--) {
      const n = +i.slice(0, l);
      if (n > 0 && n < exec.length) return (exec[n] ?? "") + i.slice(l);
    }
    return m;
  });
}

export function replaceCurrentCmMatch(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  const stateField = view.state.field(cmSearchField, false);
  if (!stateField || !stateField.query.valid) return false;
  const { query, activeMatch } = stateField;

  if (!activeMatch) {
    return navigateCmSearch(view, "next");
  }

  const verified = firstMatchInRange(view.state, query, activeMatch.from, activeMatch.to);
  if (!verified || verified.from !== activeMatch.from || verified.to !== activeMatch.to) {
    return navigateCmSearch(view, "next");
  }

  const insert = computeReplacement(view.state, query, activeMatch);
  const changeSet = view.state.changes({
    from: activeMatch.from,
    to: activeMatch.to,
    insert,
  });

  const nextRaw =
    firstMatchInRange(view.state, query, activeMatch.to, view.state.doc.length) ??
    firstMatchInRange(view.state, query, 0, activeMatch.from);
  const nextMapped = nextRaw
    ? {
        from: changeSet.mapPos(nextRaw.from, 1),
        to: changeSet.mapPos(nextRaw.to, -1),
      }
    : null;

  const effects: StateEffect<unknown>[] = [setCmActiveMatch.of(nextMapped)];
  if (nextMapped) {
    effects.push(
      EditorView.scrollIntoView(EditorSelection.range(nextMapped.from, nextMapped.to), {
        y: "center",
      }),
    );
  }

  view.dispatch({
    changes: changeSet,
    effects,
    userEvent: "input.replace",
  });
  return true;
}

export function replaceAllCmMatches(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  const stateField = view.state.field(cmSearchField, false);
  if (!stateField || !stateField.query.valid) return false;
  const { query } = stateField;

  const changes: { from: number; to: number; insert: string }[] = [];
  const cursor = query.getCursor(view.state);
  for (let step = cursor.next(); !step.done; step = cursor.next()) {
    const { from, to } = step.value;
    if (from < to) {
      changes.push({
        from,
        to,
        insert: computeReplacement(view.state, query, { from, to }),
      });
    }
  }
  if (changes.length === 0) return false;

  view.dispatch({
    changes,
    effects: setCmActiveMatch.of(null),
    userEvent: "input.replace.all",
  });
  return true;
}
