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

// ---------------------------------------------------------------------------
// Comment-preserving JSONC pretty-printer (VS Code-style). Tokenizes the
// source (strings kept verbatim, comments kept, whitespace dropped but its
// newline signal preserved for inline-vs-standalone comments), then re-emits
// with 2-space indentation. Returns null for unclosed strings/brackets so the
// caller can fall back to the original text.
// ---------------------------------------------------------------------------

type JsoncTokenKind =
  | "str"
  | "num"
  | "word"
  | "{"
  | "}"
  | "["
  | "]"
  | ":"
  | ","
  | "line"
  | "block";

interface JsoncToken {
  kind: JsoncTokenKind;
  text: string;
  /** Whether the original had at least one newline before this token. */
  newlineBefore: boolean;
}

function tokenizeJsonc(text: string): JsoncToken[] | null {
  const tokens: JsoncToken[] = [];
  const n = text.length;
  let i = 0;
  let newlineBefore = false;

  const push = (kind: JsoncTokenKind, value: string) => {
    tokens.push({ kind, text: value, newlineBefore });
    newlineBefore = false;
  };

  while (i < n) {
    const ch = text[i];

    if (/\s/.test(ch)) {
      if (ch === "\n") newlineBefore = true;
      i++;
      continue;
    }

    if (ch === "/" && text[i + 1] === "/") {
      let j = i + 2;
      while (j < n && text[j] !== "\n") j++;
      push("line", text.slice(i, j));
      i = j;
      continue;
    }

    if (ch === "/" && text[i + 1] === "*") {
      let j = i + 2;
      while (j < n && !(text[j] === "*" && text[j + 1] === "/")) j++;
      if (j >= n) {
        // Unclosed block comment: emit the remainder as a comment.
        push("block", text.slice(i));
        i = n;
        continue;
      }
      j += 2;
      push("block", text.slice(i, j));
      i = j;
      continue;
    }

    if (ch === '"') {
      let j = i + 1;
      while (j < n) {
        if (text[j] === "\\") {
          j += 2;
          continue;
        }
        if (text[j] === '"') break;
        j++;
      }
      if (j >= n) return null; // unclosed string
      j++;
      push("str", text.slice(i, j));
      i = j;
      continue;
    }

    if (ch === "-" || (ch >= "0" && ch <= "9")) {
      const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i));
      if (m && m[0]) {
        push("num", m[0]);
        i += m[0].length;
        continue;
      }
    }

    if (/^true\b/.test(text.slice(i))) {
      push("word", "true");
      i += 4;
      continue;
    }
    if (/^false\b/.test(text.slice(i))) {
      push("word", "false");
      i += 5;
      continue;
    }
    if (/^null\b/.test(text.slice(i))) {
      push("word", "null");
      i += 4;
      continue;
    }

    if ("{}[]:,".includes(ch)) {
      push(ch as JsoncTokenKind, ch);
      i++;
      continue;
    }

    // Unknown/invalid character: skip it without crashing.
    i++;
  }

  return tokens;
}

function bracketsMatch(open: JsoncToken, close: JsoncToken): boolean {
  return (
    (open.text === "{" && close.text === "}") ||
    (open.text === "[" && close.text === "]")
  );
}

function prefixOf(prev: JsoncToken | null, t: JsoncToken, depth: number): string {
  if (!prev) return "";
  const ind = "  ".repeat(depth);

  // Closing brackets go on their own line, unless closing an empty container.
  if (t.kind === "}" || t.kind === "]") {
    return (prev.kind === "{" || prev.kind === "[") && bracketsMatch(prev, t) ? "" : "\n" + ind;
  }

  // Comments: standalone if the original had a newline before them.
  if (t.kind === "line" || t.kind === "block") {
    return t.newlineBefore ? "\n" + ind : " ";
  }

  switch (prev.kind) {
    case ":":
      return " ";
    case ",":
      return "\n" + ind;
    case "{":
    case "[":
      return "\n" + ind;
    case "line":
      return "\n" + ind;
    case "block":
      // A block comment is transparent to the following token's layout: use
      // whether THAT token originally started a new line.
      if (t.newlineBefore) return "\n" + ind;
      return t.kind === "," || t.kind === ":" ? "" : " ";
    case "}":
    case "]":
      return t.kind === "," ? "" : "\n" + ind;
    default:
      return "";
  }
}

function reindentBlock(text: string, depth: number): string {
  if (!text.includes("\n")) return text;
  return text.split("\n").join("\n" + "  ".repeat(depth));
}

export function formatJsonc(text: string): string | null {
  const tokens = tokenizeJsonc(text);
  if (!tokens) return null;

  let depth = 0;
  let out = "";

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : null;

    if (t.kind === "}" || t.kind === "]") depth--;
    if (depth < 0) return null; // unbalanced close

    out += prefixOf(prev, t, depth);
    out += t.kind === "block" ? reindentBlock(t.text, depth) : t.text;

    if (t.kind === "{" || t.kind === "[") depth++;
  }

  if (depth !== 0) return null; // unclosed bracket
  return out.trimEnd();
}
