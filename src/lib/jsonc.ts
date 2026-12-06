import {
  StreamLanguage,
  foldService,
  type StreamParser,
  type StringStream,
} from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

// ---------------------------------------------------------------------------
// JSONC (JSON with Comments) language for CodeMirror 6.
//
// The built-in `@codemirror/lang-json` parser is strict JSON, so `//` and
// `/* ... */` are reported as syntax errors (red). This StreamLanguage
// tokenizes comments as comments, keeps the `commentTokens` language data so
// `toggleComment` (Cmd+/) works, and tracks brace depth so indentation works.
// ---------------------------------------------------------------------------

interface JsoncState {
  /** Current bracket/brace nesting depth, used for indentation. */
  level: number;
  /** Whether the previous line left us inside an unterminated block comment. */
  inBlockComment: boolean;
}

function readJsoncToken(stream: StringStream, state: JsoncState): string | null {
  // Continue an unterminated `/*` block comment from a previous line.
  if (state.inBlockComment) {
    if (stream.match(/^[\s\S]*?\*\//)) {
      state.inBlockComment = false;
    } else {
      stream.skipToEnd();
    }
    return "comment";
  }

  if (stream.eatSpace()) return null;
  const ch = stream.peek();

  // Comments (line + block). Blocks may span lines, tracked via state.
  if (ch === "/") {
    if (stream.match(/^\/\/.*/)) return "comment";
    if (stream.match(/^\/\*/)) {
      if (!stream.match(/^[\s\S]*?\*\//)) {
        stream.skipToEnd();
        state.inBlockComment = true;
      }
      return "comment";
    }
  }

  // Strings. A quoted string immediately followed by `:` is a property name,
  // so it keeps its distinct "key" color (matching the previous json() editor).
  if (ch === '"') {
    const isKey = stream.match(/^"(?:\\.|[^"\\])*"(?=\s*:)/, false);
    const ok = stream.match(/^"(?:\\.|[^"\\])*"/);
    if (!ok) {
      stream.skipToEnd();
      return "invalid";
    }
    return isKey ? "propertyName" : "string";
  }

  // Numbers.
  if (ch === "-" || (ch !== undefined && ch >= "0" && ch <= "9")) {
    stream.match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    return "number";
  }

  // Literals.
  if (stream.match(/^true\b/)) return "bool";
  if (stream.match(/^false\b/)) return "bool";
  if (stream.match(/^null\b/)) return "null";

  // Brackets (track depth for indentation) and punctuation.
  if (ch === "{" || ch === "[") {
    stream.next();
    state.level++;
    return "bracket";
  }
  if (ch === "}" || ch === "]") {
    stream.next();
    state.level = Math.max(0, state.level - 1);
    return "bracket";
  }
  if (ch === "," || ch === ":") {
    stream.next();
    return "punctuation";
  }

  // Anything else is genuinely invalid JSON (keeps the red squiggle).
  stream.next();
  return "invalid";
}

const jsoncParser: StreamParser<JsoncState> = {
  name: "jsonc",
  startState: () => ({ level: 0, inBlockComment: false }),
  token: readJsoncToken,
  indent(state, textAfter, context) {
    let level = state.level;
    // Outdent a line that starts by closing a bracket.
    if (/^\s*[}\]]/.test(textAfter)) level = Math.max(0, level - 1);
    return level * context.unit;
  },
  languageData: {
    // Lets `toggleComment` (Cmd+/) and `toggleBlockComment` work.
    commentTokens: { line: "//", block: { open: "/*", close: "*/" } },
    closeBrackets: { brackets: ["(", "[", "{", '"'] },
    indentOnInput: /^\s*[\}\]]$/,
  },
};

export const jsoncLanguage = StreamLanguage.define(jsoncParser);

// ---------------------------------------------------------------------------
// Folding: StreamLanguage does not attach `foldNodeProp`, so register a
// fold service that folds `{...}` / `[...]` blocks (string/comment-aware).
// ---------------------------------------------------------------------------

function findMatchingClose(text: string, openPos: number): number {
  const stack: string[] = [];
  let inString = false;
  const n = text.length;
  for (let i = openPos; i < n; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      while (i < n && text[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") {
      stack.pop();
      if (stack.length === 0) return i;
    }
  }
  return -1;
}

function jsoncFold(
  state: EditorState,
  lineStart: number,
  lineEnd: number,
): { from: number; to: number } | null {
  const match = /[\[{]/.exec(state.doc.sliceString(lineStart, lineEnd));
  if (!match) return null;
  const openPos = lineStart + match.index;
  const closePos = findMatchingClose(state.doc.toString(), openPos);
  if (closePos <= openPos + 1) return null;
  return { from: openPos + 1, to: closePos - 1 };
}

export const jsoncFoldService = foldService.of(jsoncFold);

// ---------------------------------------------------------------------------
// String-aware JSONC sanitizer: strips `//` and `/* ... */` comments that
// appear OUTSIDE double-quoted strings (preserving URLs like `https://…`),
// then drops trailing commas before `}` / `]`. The editor text is never
// mutated — this produces a valid JSON string right before a request is sent
// or formatted.
// ---------------------------------------------------------------------------

function skipTrivia(text: string, i: number): number {
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      while (i < n && text[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    break;
  }
  return i;
}

export function sanitizeJsonc(text: string): string {
  let out = "";
  let inString = false;
  const n = text.length;
  let i = 0;

  while (i < n) {
    const ch = text[i];
    const next = text[i + 1];

    if (inString) {
      out += ch;
      if (ch === "\\" && i + 1 < n) {
        out += text[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i++;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }

    // Line comment.
    if (ch === "/" && next === "/") {
      while (i < n && text[i] !== "\n") i++;
      continue;
    }

    // Block comment.
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i += 2;
      continue;
    }

    // Trailing comma: drop a comma whose next significant char closes a
    // container (skipping whitespace and comments).
    if (ch === ",") {
      const j = skipTrivia(text, i + 1);
      if (j < n && (text[j] === "}" || text[j] === "]")) {
        i++;
        continue;
      }
    }

    out += ch;
    i++;
  }

  return out;
}
