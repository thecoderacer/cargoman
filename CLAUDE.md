# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

**Cargoman** (v0.1.1-alpha) — a native macOS API client + terminal companion. Built with **Tauri v2** (Rust backend) + React 19 / TypeScript / Tailwind v4 / shadcn-ui, Zustand for state. All HTTP runs from Rust via `reqwest` (never browser `fetch`) to bypass CORS and support self-signed endpoints. A `cargoman-cli` binary shares the same Rust core (`cargorust_lib`) for running collections from the terminal. Repo/CI target: `github.com/thecoderacer/cargoman`, identifier `com.thecoderacer.cargoman`, Homebrew tap `thecoderacer/homebrew-tap`.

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
cargo test                  # 21 unit tests (variables.rs + curl.rs + postman_import.rs)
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
- `db.rs` — SQLite (rusqlite `bundled`), schema + CRUD, migration via `PRAGMA user_version`.
- `http.rs` — `execute()`: variable interpolation, builds `reqwest` client per-request (timeout, redirect, `danger_accept_invalid_certs` from the SSL toggle, cookie jar), measures duration, prettifies JSON, caps display at 8 MB.
- `variables.rs` — recursive `{{var}}` resolver (Global < Environment precedence, cycle detection, `\{{` escaping, max depth).
- `curl.rs` — `parse_curl` tokenizing with `shell-words` (method/headers/body/auth/query extraction).
- `auth.rs` — 8 auth types (Inherit/No Auth/Basic/Bearer/JWT Bearer/Digest/OAuth1/OAuth2) via `resolve_auth`.
- `postman_import.rs` — Postman v2.1 Collection/Environment import (single SQLite transaction) + export, plus the **pure parsers** `parse_collection`/`parse_environment` shared with `cargoman-cli`.
- `commands.rs` — command wrappers + a `lock()` helper for the DB mutex; loads Global + active-environment variables before the async HTTP call (never holds the mutex across `.await`). Also `install_cli_to_path`/`uninstall_cli_from_path` (invoked by the menu, not just the frontend).
- `bin/cargoman-cli.rs` — the `cargoman-cli` binary (clap): `run` (collection name/ID or Postman `.json`, `-e/--env`, `--folder`, `--bail`, `-k/--insecure`, `--delay`, `--json`), `list`, `--version`. Reuses `cargorust_lib`; modules are `pub` for this reason.

**Frontend (`src/`):**
- `lib/tauri.ts` — the only place `invoke` is called; documents the arg-naming convention below.
- `store/tabs.ts` — open request drafts (multi-tab workspace, `dirty` flag, per-tab responses/sending state).
- `store/data.ts` — collections/folders/requests/environments/history + CRUD actions that refresh state.
- `store/theme.ts` — Light/Dark/System preference (localStorage + `matchMedia` + native `setTheme`).
- `store/ui.ts` — modal open state (`shortcutsOpen`, `aboutOpen`, `envManagerOpen`, `snippetOpen`).
- `store/updater.ts` — in-app updater state (`checkForUpdates` / `downloadAndInstall`).
- `App.tsx` — layout, keyboard shortcuts, send/save orchestration, and the native-menu event listeners (`listen("menu:…")` in a `useEffect`).

**Persistence:** `app_data_dir/app.db` (SQLite) + `app_data_dir/cookies.json` (cookie jar). Environments store variables as a JSON string (`variables_json`). A request's `body_content` is overloaded by `body_type`: JSON → raw text, form → JSON array of key-value rows, none → empty.

**Native menu → frontend:** custom menu items carry string IDs (`MenuItem::with_id`); `handle_menu_event` matches `event.id()` and emits a `menu:*` event to the main window via `emit_to_main` (`app.get_webview_window("main")`), which `App.tsx` `listen`s for. `Help → Documentation` opens the repo via `tauri_plugin_opener`.

## Conventions & gotchas

- **Invoke argument naming (critical):** Tauri converts top-level command *parameters* to camelCase (Rust `collection_id` → JS `collectionId`), but nested struct *fields* use the Rust snake_case names via serde (e.g. `HttpRequestInput.query_params`, `environment_id`, `verify_ssl`). The TS types in `lib/types.ts` mirror the Rust snake_case field names exactly.
- **Theming:** all colors are semantic CSS variables — `:root` is light, `.dark` (a class on `<html>`) is dark; `@theme inline` in `src/index.css` maps them to Tailwind utilities (`bg-background`, `bg-surface`, `bg-elevated`, `text-syntax-key`, etc.). Never hardcode hex colors or `text-sky-*`-style classes in components; add a token instead.
- **`react-resizable-panels` is pinned to v3** — `src/components/ui/resizable.tsx` was rewritten for v3 (`PanelGroup`/`Panel`/`PanelResizeHandle` + `direction` prop). Do not upgrade to v4 (renames to `Group`/`Separator`/`orientation`).
- **Tailwind v4** (via `@tailwindcss/vite`), not v3 — no `tailwind.config.js`; theme lives in `src/index.css`.
- **shadcn/ui** components live in `src/components/ui/` and import `cn` from `@/lib/utils`; `npx shadcn@latest add <component>` may regenerate `from "cn"` imports that must be corrected back to `@/lib/utils`.
- **Rust edition 2024**, crate `cargorust` / lib `cargorust_lib`. Two bins: `cargorust` (app, `default-run`) and `cargoman-cli`.
- **Version is `0.1.1-alpha`, kept in four places**: `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and the hardcoded version string in `src/bin/cargoman-cli.rs`. Bump all four together.
- **Updater `pubkey` is still `PASTE_PUBLIC_KEY_HERE`** in `tauri.conf.json` → `plugins.updater.pubkey`; set the real pubkey + `TAURI_SIGNING_PRIVATE_KEY`(+password) secrets before a release. `createUpdaterArtifacts: true` makes an unsigned local `tauri build` fail at signing — flip to `false` for local-only builds.
- **CLI sidecar bundling:** do **not** use `bundle.externalBin` for `cargoman-cli` — it makes `tauri-build` fail at `cargo check` time when the binary isn't pre-staged. The CLI is bundled via `bundle.resources: ["binaries/*"]` + a committed `binaries/.gitkeep` (globs tolerate empty); the release workflow stages `target/<triple>/release/cargoman-cli` → `binaries/cargoman-cli` before `tauri build`.
- **Native macOS menu owns `⌘W`** (the Window menu now has `Close Window`), so `⌘W` closes the window, not a tab; tabs close via their × button.
- **Tree drag-and-drop is POINTER-BASED** (HTML5 DnD is broken in macOS WKWebView). See `CollectionTree` `onPointerDown` / `hitTest` / `commitDrop`.
- **Our body model is only `none`/`json`/`form`** — Postman `raw` (JSON and plain text) both import as `json`; `formdata`/`file` are dropped to `none`.
- Unit tests are colocated under `#[cfg(test)]` in `variables.rs`, `curl.rs`, and `postman_import.rs`; the variable resolver, cURL parser, and Postman auth/URL/body mappers are the trickiest pure logic and should stay covered.
