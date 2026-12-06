# Changelog

All notable changes to Cargoman are documented in this file.

## [0.3.2-alpha] - 2026-12-06

### Added

- **Preview tabs** — single-clicking a request opens an *italic* preview tab that replaces the previous single-click preview until modified, double-clicked, or pinned via **Keep Open**.
- **Session & draft persistence** — open tabs, split-pane layout/groups, active-tab focus, preview states, and unsaved request drafts automatically persist and restore across app restarts.
- **Tab context menu with unsaved-changes protection** — right-clicking a tab exposes **Keep Open**, **Close**, **Close Others**, **Close to the Right**, and **Close All**, prompting **Save / Don't Save / Cancel** before closing any dirty tab.

### Fixed

- **Manage Environments list scrolling** — the environment sidebar and variable editor now scroll when they overflow, instead of clipping entries past the visible height.

## [0.3.1-alpha] - 2026-12-06

### Added

- **JSONC editor support** — the JSON request body editor now accepts `//` line and `/* */` block comments (rendered as muted italic comments) and trailing commas; `⌘ /` toggles line comments, and a string-aware sanitizer strips comments and trailing commas before sending.
- **Multi-cursor editing** — `⌘ D` selects the next occurrence, `⌘ ⇧ L` selects all occurrences, `⌘ U` soft-undoes the last cursor, and `Esc` collapses back to a single cursor (also documented in the Shortcuts dialog).
- **Floating in-editor search & replace** — `⌘ F` (or the pane Search button) opens a VS Code-style floating search widget in both the Request Body (find + collapsible replace) and Response Viewer (read-only find), with `Aa` / `ab` / `.*` toggles, live `1 of N` match counter, `Enter` / `⇧ Enter` / `↑` / `↓` navigation, and selection pre-fill.

### Improved

- **Comment-preserving JSONC formatter** — `Prettify` (`⌘ ⇧ F`) now uses a token-based JSONC formatter that preserves `//` and `/* */` comments and falls back gracefully on incomplete JSON.
- **Editor layout & selection styling** — the JSON body editor now fills the available pane height, Response tabs spacing matches Request tabs, search matches highlight clearly in yellow/orange and center vertically on navigation, and selection/cursor colors use higher-contrast CSS tokens.

### Fixed

- **Mouse drag-selection after search** — replaced CodeMirror's hidden `.cm-panels` search panel and selection-based active match tracking with a decoration-only search state, preventing WKWebView drag-selections from auto-scrolling and expanding down the document.
- **Single-line selection highlight** — switched `.cm-activeLine` to a translucent background so `.cm-selectionBackground` shows through when selecting within a single line.
- **Read-only response editor focus (`⌘ F`)** — kept `.cm-content` focusable in WKWebView using `EditorState.readOnly.of(true)` and bound `⌘ F` directly inside each editor.

## [0.3.0-alpha] - 2026-12-05

### Added

- **Window zoom** — `⌘ +` / `⌘ -` / `⌘ 0` (and numpad equivalents) zoom the whole app 75%–150% in 10% steps, with a native **View** menu (Zoom In / Zoom Out / Actual Size), a brief `Zoom: N%` toast, and `localStorage` persistence across restarts.
- **Collection sorting** — sort collections by name (`A → Z`, `Z → A`) or keep the default manual/creation order, persisted to `localStorage`.
- **Collapse All / Expand All** — a global Collapse All button in the Collections toolbar, plus per-collection and per-folder Collapse/Expand actions in the context menu.
- **Unsaved-changes confirmation** — closing a dirty request tab (via the × button or `⌘ W`) now prompts Save / Don't Save / Cancel.
- **Environment delete confirmation** — deleting a custom environment asks for confirmation before removing it and its variables.
- **Duplicate environment** — copy an environment (name + variables) from the sidebar.
- **4-way editor split** — a Split Editor dropdown next to the `+` tab button splits the focused tab group right/left/up/down (single-tab splits now duplicate the active request).

### Improved

- **Manage Environments modal** — redesigned as a full-bleed, flush-aligned two-column layout with a wider sidebar, a right-pane header (rename, variable count, Set Active), and a full-width variable editor.
- **Environment selector** — `Manage Environments…` now lives at the bottom of the environment dropdown (with the `⌘ ⇧ E` shortcut hint) instead of a separate header button.
- **Dialogs** — small modal dialogs enlarged to a comfortable width, and the dialog overlay switched from flat black to a frosted-glass blur.

### Fixed

- **Instant tree expand/collapse** — removed the 220ms click-delay debounce so folders/collections toggle immediately.
- **Environment name clipping** — long names now truncate with `…` before the divider using a grid layout, and hover actions no longer get pushed off-screen.
- **Environment action buttons** — delete (and rename/duplicate) are reliably visible inside the row.
