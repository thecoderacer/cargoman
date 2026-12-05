# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

**Cargoman** (v0.3.0-alpha) — a native macOS API client + terminal companion. Built with **Tauri v2** (Rust backend) + React 19 / TypeScript / Tailwind v4 / shadcn-ui, Zustand for state. All HTTP runs from Rust via `reqwest` (never browser `fetch`) to bypass CORS and support self-signed endpoints. A `cargoman-cli` binary shares the same Rust core (`cargorust_lib`) for running collections from the terminal. Repo/CI target: `github.com/thecoderacer/cargoman`, identifier `com.thecoderacer.cargoman`, Homebrew tap `thecoderacer/homebrew-tap`. Releases are summarized in `CHANGELOG.md`.

## Commands

Rust must be on `PATH` (`export PATH="$HOME/.cargo/bin:$PATH"`). `cargo-tauri` is **not** installed globally, so always run Tauri via the npm script.

```bash
npm install                 # frontend deps
npm run dev                 # Vite dev server only (no Tauri window)
npm run build               # typecheck (tsc) + production bundle
npx tsc --noEmit            # typecheck only
npm run tauri dev           # full app: Vite + cargo build + launch GUI (the normal dev workflow)

# In src-tauri/ :
cargo check                 # fast compile check (also checks the cargoman-cli bin)
cargo build                 # full build + link (validates tauri.conf.json + capabilities)
cargo test                  # unit tests (variables.rs + curl.rs + postman_import.rs)
cargo test <filter>         # single test, e.g. cargo test variables::tests::resolves_simple_placeholder
cargo build --bin cargoman-cli        # build the CLI companion
cargo run --bin cargoman-cli -- --help   # invoke the CLI (list / run / --version)
```

`Cargo.toml` sets `default-run = "cargorust"` so plain `cargo run` launches the Tauri app, not the CLI.

## Architecture

**Data flow:** React UI → typed `invoke` wrappers in `src/lib/tauri.ts` → `#[tauri::command]` fns in `src-tauri/src/commands.rs` → `db.rs` / `http.rs` / `variables.rs` / `curl.rs` / `postman_import.rs`. There is no HTTP/API layer in the browser.

**Backend (`src-tauri/src/`):**
- `lib.rs` — `AppState` (a `Mutex<rusqlite::Connection>` + shared `reqwest_cookie_store::CookieStoreMutex`), opens `app.db`, ensures the global environment, registers plugins + commands, and builds the native macOS menu (`build_menu` + `handle_menu_event`, wired via `Builder::on_menu_event`).
- `models.rs` — serde structs; the single source of truth for all persisted/transferred types.
- `db.rs` — SQLite (rusqlite `bundled`), schema + CRUD, migration via `PRAGMA user_version` (now v3). Besides collections/folders/requests/environments/history, it has a **`trash` table** for 30-day soft-delete (`move_collection/folder/request_to_trash`, `restore_trash_item`, `list_trash` purges items older than 30 days, `delete_trash_item`, `empty_trash`).
- `http.rs` — `execute()`: variable interpolation, builds `reqwest` client per-request (timeout, redirect, `danger_accept_invalid_certs` from the SSL toggle, cookie jar), measures duration, prettifies JSON, caps display at 8 MB.
- `variables.rs` — recursive `{{var}}` resolver (Global < Environment precedence, cycle detection, `\{{` escaping, max depth).
- `curl.rs` — `parse_curl` tokenizing with `shell-words` (method/headers/body/auth/query extraction).
- `auth.rs` — 8 auth types (Inherit/No Auth/Basic/Bearer/JWT Bearer/Digest/OAuth1/OAuth2) via `resolve_auth`.
- `postman_import.rs` — Postman v2.1 Collection/Environment import (single SQLite transaction) + export, plus the **pure parsers** `parse_collection`/`parse_environment` shared with `cargoman-cli`.
- `commands.rs` — command wrappers + a `lock()` helper for the DB mutex; loads Global + active-environment variables before the async HTTP call (never holds the mutex across `.await`). Also `trash_*`/`restore_trash_item`/`empty_trash` and `install_cli_to_path`/`uninstall_cli_from_path`.
- `bin/cargoman-cli.rs` — the `cargoman-cli` binary (clap): `run` (collection name/ID or Postman `.json`, `-e/--env`, `--folder`, `--bail`, `-k/--insecure`, `--delay`, `--json`), `list`, `--version`. Reuses `cargorust_lib`; modules are `pub` for this reason.

**Frontend (`src/`):**

The workspace is a **multi-pane editor** (VS Code-style split groups), not a single tab list. The pieces that tie it together:
- `store/tabs.ts` — a recursive **pane tree** (`root: Pane | PaneSplit`, `focusedPaneId`) over flat `tabs`/`responses`/`sending` maps keyed by `tabId`. `splitPane`/`closePane` mutate the tree; `selectActiveTabId(s)` derives the focused pane's active tab.
- `lib/pane-context.ts` — `PaneIdContext` + `useActiveTabId()`/`useActiveDraft()` scope the request-editor components (URL bar, request config, response viewer, breadcrumb) to a specific pane, falling back to the focused pane in dialogs.
- `components/PaneWorkspace.tsx` — recursively renders the tree. Each `PaneView` renders its own `RequestTabs` + breadcrumb/Save header + `UrlBar` + `RequestConfig`/`ResponseViewer` (`EditorSplit`).
- `lib/send-save.ts` / `lib/close-tab.ts` — `sendDraft`/`saveDraft` are draft-parameterized (each pane acts on its own tab); `requestCloseTab` prompts when a draft is `dirty`.

**Stores (`src/store/`):**
- `tabs.ts` — pane tree (above).
- `data.ts` — collections/folders/requests/environments/history/**trash** + CRUD actions that refresh state; deletes are soft (move to trash).
- `tree.ts` — sidebar tree UI state: `collapsed` (Set) + `sortMode` (persisted to localStorage).
- `layout.ts` — request/response pane orientation (top-bottom / left-right / right-left), persisted.
- `zoom.ts` — window zoom level (persisted; `getCurrentWebview().setZoom`).
- `theme.ts` — Light/Dark/System preference. `ui.ts` — modal open state, save-as dialog state, and unsaved-close confirmation state. `updater.ts` — in-app updater (silent check + "Ready for update" toast).

**Key components (`src/components/`):** `PaneWorkspace`, `RequestTabs` (per-pane tab strip + Split Editor dropdown), `UnsavedChangesDialog` (Save/Don't Save/Cancel), `TrashModal` (30-day trash), `HighlightedInput` + `VariableText` (`{{var}}` highlight — blue resolved / rose unresolved — in the URL bar and key/value inputs), `KbdShortcut` (separated `<kbd>` keycaps), `EnvironmentManager` (Manage Environments modal).

**Variable highlighting:** `lib/variables.ts` exposes `segmentVariables`/`resolveSegmented` (plain/resolved/unresolved segments); `lib/useVariables.ts` memoizes the merged Global+active variable map. The `{{var}}` tokens are highlighted in the URL input (via `HighlightedInput`), the resolved preview, the request body (CodeMirror `MatchDecorator` in `JsonEditor.tsx`), and Params/Headers value inputs.

**Persistence:** `app_data_dir/app.db` (SQLite) + `app_data_dir/cookies.json` (cookie jar). Environments store variables as a JSON string (`variables_json`). A request's `body_content` is overloaded by `body_type`: JSON → raw text, form → JSON array of key-value rows, none → empty. Trash entries store `item_type` + a serialized payload (`collection`/`folders`/`requests`).

**Native menu → frontend:** custom menu items carry string IDs (`MenuItem::with_id`); `handle_menu_event` matches `event.id()` and emits a `menu:*` event to the main window via `emit_to_main` (`app.get_webview_window("main")`), which `App.tsx` `listen`s for. Menus: **Cargoman / Edit / View (Zoom In·Out·Actual Size → `menu:zoom-*`) / Window / Help**. `Help → Documentation` opens the repo via `tauri_plugin_opener`.

## Conventions & gotchas

- **Invoke argument naming (critical):** Tauri converts top-level command *parameters* to camelCase (Rust `collection_id` → JS `collectionId`), but nested struct *fields* use the Rust snake_case names via serde (e.g. `HttpRequestInput.query_params`, `environment_id`, `verify_ssl`). The TS types in `lib/types.ts` mirror the Rust snake_case field names exactly.
- **Theming:** all colors are semantic CSS variables — `:root` is light, `.dark` (a class on `<html>`) is dark; `@theme inline` in `src/index.css` maps them to Tailwind utilities (`bg-background`, `bg-surface`, `bg-elevated`, `text-syntax-key`, etc.). Never hardcode hex colors or `text-sky-*`-style classes in components; add a token instead.
- **`react-resizable-panels` is pinned to v3** — `src/components/ui/resizable.tsx` was rewritten for v3 (`PanelGroup`/`Panel`/`PanelResizeHandle` + `direction` prop). Do not upgrade to v4 (renames to `Group`/`Separator`/`orientation`).
- **Tailwind v4** (via `@tailwindcss/vite`), not v3 — no `tailwind.config.js`; theme lives in `src/index.css`.
- **shadcn/ui** components live in `src/components/ui/` and import `cn` from `@/lib/utils`; `npx shadcn@latest add <component>` may regenerate `from "cn"` imports that must be corrected back to `@/lib/utils`.
- **Rust edition 2024**, crate `cargorust` / lib `cargorust_lib`. Two bins: `cargorust` (app, `default-run`) and `cargoman-cli`.
- **Version is `0.3.0-alpha`, kept in four places**: `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and the hardcoded version string in `src/bin/cargoman-cli.rs` — plus UI labels (`App.tsx`, `AboutModal.tsx`, `ShortcutsDialog.tsx`) and `README.md`/`CLAUDE.md`. Bump them all together and add a `CHANGELOG.md` entry.
- **Updater signing:** `plugins.updater.pubkey` is the **real** minisign public key (from `~/.tauri/cargoman.key.pub`). The private key is **password-protected**, so CI needs BOTH `TAURI_SIGNING_PRIVATE_KEY` AND `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets. `createUpdaterArtifacts: true` makes an unsigned local `tauri build` fail at signing — flip to `false` for local-only builds.
- **CLI sidecar bundling:** do **not** use `bundle.externalBin` for `cargoman-cli` — it makes `tauri-build` fail at `cargo check` time when the binary isn't pre-staged. The CLI is bundled via `bundle.resources: ["binaries/*"]` + a committed `binaries/.gitkeep` (globs tolerate empty); the release workflow stages `target/<triple>/release/cargoman-cli` → `binaries/cargoman-cli` before `tauri build`.
- **Window zoom** uses `getCurrentWebview().setZoom` and needs the `core:webview:allow-set-webview-zoom` capability (already in `capabilities/default.json`). `zoomHotkeysEnabled` is left `false`, so there's no competing native zoom polyfill.
- **`⌘K` is a chord**, not a search shortcut anymore: `⌘K` starts a 1.5s chord, then an arrow key (`←→↑↓`) splits the focused pane. The frontend keydown handler in `App.tsx` cancels the chord on any non-arrow key.
- **Native macOS menu owns `⌘W`** (the Window menu has `Close Window`), so `⌘W` may close the window, not a tab — the app's keydown handler also maps `⌘W` → `closeActiveTab`. Verify which wins in `tauri dev` before changing either.
- **Tree drag-and-drop is POINTER-BASED** (HTML5 DnD is broken in macOS WKWebView). See `CollectionTree` `onPointerDown` / `hitTest` / `commitDrop`. Tree expand/collapse is also click-only (no 220ms debounce) — see `CollectionTree` `clickIfNotDragging`.
- **Our body model is only `none`/`json`/`form`** — Postman `raw` (JSON and plain text) both import as `json`; `formdata`/`file` are dropped to `none`.
- Unit tests are colocated under `#[cfg(test)]` in `variables.rs`, `curl.rs`, and `postman_import.rs`; the variable resolver, cURL parser, and Postman auth/URL/body mappers are the trickiest pure logic and should stay covered.
