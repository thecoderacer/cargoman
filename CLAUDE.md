# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

A native macOS desktop API client (Postman/Insomnia-like) built with **Tauri v2** — Rust backend + React 19 / TypeScript / Tailwind v4 / shadcn-ui frontend, Zustand for state. All HTTP is executed from Rust via `reqwest` (never browser `fetch`) to bypass CORS and support self-signed endpoints. Theme is DBDelve-inspired with Light/Dark/System modes.

## Commands

Rust must be on `PATH` (`export PATH="$HOME/.cargo/bin:$PATH"`). `cargo-tauri` is **not** installed globally, so always run Tauri via the npm script.

```bash
npm install                 # frontend deps
npm run dev                 # Vite dev server only (no Tauri window)
npm run build               # typecheck (tsc) + production bundle
npx tsc --noEmit            # typecheck only
npm run tauri dev           # full app: Vite + cargo build + launch GUI (the normal dev workflow)

# In src-tauri/ :
cargo check                 # fast compile check
cargo build                 # full build + link (validates tauri.conf.json + capabilities)
cargo test                  # 15 unit tests (variables resolver + curl parser)
cargo test <filter>         # single test, e.g. cargo test variables::tests::resolves_simple_placeholder
```

## Architecture

**Data flow:** React UI → typed `invoke` wrappers in `src/lib/tauri.ts` → `#[tauri::command]` fns in `src-tauri/src/commands.rs` → `db.rs` / `http.rs` / `variables.rs` / `curl.rs`. There is no HTTP/API layer in the browser.

**Backend (`src-tauri/src/`):**
- `lib.rs` — `AppState` (a `Mutex<rusqlite::Connection>` + shared `reqwest_cookie_store::CookieStoreMutex`), opens `app.db` and ensures the global environment on setup, registers all commands.
- `models.rs` — serde structs; the single source of truth for all persisted/transferred types.
- `db.rs` — SQLite (rusqlite `bundled`), schema + CRUD, migration via `PRAGMA user_version`.
- `http.rs` — `execute()`: variable interpolation, builds `reqwest` client per-request (timeout, redirect, `danger_accept_invalid_certs` from the SSL toggle, cookie jar), measures duration, prettifies JSON, caps display at 8 MB.
- `variables.rs` — recursive `{{var}}` resolver (Global < Environment precedence, cycle detection, `\{{` escaping, max depth).
- `curl.rs` — `parse_curl` tokenizing with `shell-words` (method/headers/body/auth/query extraction).
- `commands.rs` — command wrappers + a `lock()` helper for the DB mutex; loads Global + active-environment variables before the async HTTP call (never holds the mutex across `.await`).

**Frontend (`src/`):**
- `lib/tauri.ts` — the only place `invoke` is called; also documents the arg-naming convention below.
- `store/tabs.ts` — open request drafts (multi-tab workspace, `dirty` flag, per-tab responses/sending state).
- `store/data.ts` — collections/folders/requests/environments/history + CRUD actions that refresh state.
- `store/theme.ts` — Light/Dark/System preference (localStorage + `matchMedia` + native `setTheme`).
- `App.tsx` — layout, keyboard shortcuts (⌘Enter/⌘S/⌘N/⌘E), send/save orchestration.

**Persistence:** `app_data_dir/app.db` (SQLite) + `app_data_dir/cookies.json` (cookie jar). Environments store variables as a JSON string (`variables_json`). A request's `body_content` is overloaded by `body_type`: JSON → raw text, form → JSON array of key-value rows, none → empty.

## Conventions & gotchas

- **Invoke argument naming (critical):** Tauri converts top-level command *parameters* to camelCase (Rust `collection_id` → JS `collectionId`), but nested struct *fields* use the Rust snake_case names via serde (e.g. `HttpRequestInput.query_params`, `environment_id`, `verify_ssl`). The TS types in `lib/types.ts` mirror the Rust snake_case field names exactly.
- **Theming:** all colors are semantic CSS variables — `:root` is light, `.dark` (a class on `<html>`) is dark; `@theme inline` in `src/index.css` maps them to Tailwind utilities (`bg-background`, `bg-surface`, `bg-elevated`, `text-syntax-key`, etc.). Never hardcode hex colors or `text-sky-*`-style classes in components; add a token instead.
- **`react-resizable-panels` is pinned to v3** — `src/components/ui/resizable.tsx` was rewritten for v3 (`PanelGroup`/`Panel`/`PanelResizeHandle` + `direction` prop). Do not upgrade to v4 (renames to `Group`/`Separator`/`orientation`).
- **Tailwind v4** (via `@tailwindcss/vite`), not v3 — no `tailwind.config.js`; theme lives in `src/index.css`.
- **shadcn/ui** components live in `src/components/ui/` and import `cn` from `@/lib/utils`; `npx shadcn@latest add <component>` may regenerate `from "cn"` imports that must be corrected back to `@/lib/utils`.
- **Rust edition 2024**, crate `cargorust` / lib `cargorust_lib`.
- Unit tests are colocated with `variables.rs` and `curl.rs` under `#[cfg(test)]`; the cURL parser and variable resolver are the trickiest pure logic and should stay covered.
