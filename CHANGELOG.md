# Changelog

All notable changes to Cargoman are documented in this file.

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
