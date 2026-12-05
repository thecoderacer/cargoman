<p align="center">
  <img src="src-tauri/icons/icon.png" alt="Cargoman" width="96" height="96" />
</p>

<h1 align="center">Cargoman</h1>

<p align="center">
  <strong>A fast, minimalist native macOS API client &amp; CLI built with Rust and Tauri. In Rust We Trust.</strong>
</p>

<p align="center">
  <a href="https://github.com/thecoderacer/cargoman/releases"><img src="https://img.shields.io/github/v/release/thecoderacer/cargoman?label=release&color=3B82F6" alt="Release" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-10B981" alt="License" /></a>
  <a href="https://tauri.app"><img src="https://img.shields.io/badge/built%20with-Tauri%20v2%20%26%20Rust-34D399" alt="Built with Tauri v2 & Rust" /></a>
  <a href="https://ko-fi.com/thecoderacer"><img src="https://img.shields.io/badge/Ko--fi-Support%20Cargoman-FF5E5B?logo=ko-fi&logoColor=white" alt="Ko-fi" /></a>
</p>

> ⚠️ **Alpha notice** — Cargoman is early-stage software (`v0.1.1-alpha`). The auto-updater is wired up but ships unsigned until a release signing key is configured, and the `cargoman-cli` companion is under active development. Use it, break it, and [open issues](https://github.com/thecoderacer/cargoman/issues).

Cargoman is a Postman/Insomnia-style API client that ships as a **native macOS app** plus a **terminal companion (`cargoman-cli`)**. Every request is executed from a shared Rust core via `reqwest` (never the browser), so CORS is a non-issue and self-signed / local endpoints just work. The adaptive logo lives in [`src/components/CargomanLogo.tsx`](src/components/CargomanLogo.tsx).

---

## ✨ Key Features

- **Native Rust performance** — all HTTP runs through `reqwest`, with a persistent cookie jar and per-request SSL toggle; collections persist in embedded SQLite.
- **8 auth types** — Inherit, No Auth, Basic, Bearer, JWT Bearer, Digest, OAuth 1.0, and OAuth 2.0 (with token fetch).
- **Environments & `{{variable}}` interpolation** — Global + per-environment variables with cycle detection and secret toggles.
- **Smart cURL import & multi-language code generator (`</>`)** — paste a cURL command and Cargoman parses it into a request, or export any request as a code snippet in 8 languages.
- **Postman Collection/Environment v2.1 import & export** — drag-and-drop a `.json` file onto the sidebar, or export any collection back to Postman format.
- **JSON code folding** — CodeMirror 6 with fold gutter in the JSON body editor and pretty response view.
- **Drag-and-drop tree organization** — native pointer-based reordering of collections, folders, and requests.
- **Light / Dark / System themes** — a polished dark-first palette with hairline borders throughout.
- **In-app auto-updater** — checks for releases on launch and installs updates with a progress bar.
- **`cargoman-cli` companion** — run and inspect collections straight from the terminal, with CI/CD-friendly `--json` output.

---

## 📦 Installation (macOS)

### Homebrew (Recommended)

```bash
brew tap thecoderacer/tap
brew trust --tap thecoderacer/tap
brew install --cask thecoderacer/tap/cargoman
brew install thecoderacer/tap/cargoman-cli
```

### Manual download

1. Grab the latest `.dmg` from the [Releases](https://github.com/thecoderacer/cargoman/releases) page.
2. Open the `.dmg`, drag **Cargoman** into `Applications`, and launch it.
3. If macOS Gatekeeper blocks an unsigned build, allow it with:

   ```bash
   xattr -cr /Applications/Cargoman.app
   ```

> **Troubleshooting:** If macOS shows *"Cargoman is damaged and can't be opened"*, the quarantine attribute wasn't cleared. Run `xattr -cr /Applications/Cargoman.app` in Terminal and relaunch.

> Apple Silicon (aarch64) and Intel (x86_64) builds are both published. The `cargoman-cli` binary is also released standalone as `cargoman-cli-macos-arm64.tar.gz` / `cargoman-cli-macos-x64.tar.gz`, or install it from inside the app via **Help (`⌘/`) → Install CLI to PATH…**.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `⌘ N` | New request tab |
| `⌘ Enter` | Send request |
| `⌘ S` | Save current request |
| `⌘ W` | Close active tab |
| `⌘ L` | Focus URL bar (paste a cURL command) |
| `⌘ F` / `⌘ K` | Search collections & history |
| `⌘ E` | Switch environment |
| `⌘ ⇧ E` | Manage environments & variables |
| `⌘ ⇧ F` | Format / prettify JSON body |
| `⌘ ⇧ C` | Generate code snippet |
| `⌘ ⇧ L` | Toggle Light / Dark / System theme |
| `⌘ /` | Open keyboard shortcuts help |
| `Enter` / `F2` | Inline-rename selected item (or double-click) |

---

## 🖥️ `cargoman-cli` Usage & CI/CD Guide

`cargoman-cli` shares the exact same execution engine, variable resolver, and auth handler as the GUI, so results match the app one-for-one. It reads collections directly from Cargoman's local SQLite database or from a Postman Collection v2.1 `.json` file.

```bash
cargoman-cli --version          # cargoman-cli 0.1.1-alpha — In Rust We Trust.
cargoman-cli list               # list collections & environments in the local DB
cargoman-cli run "Your Collection"      # run a collection by name (or ID)
cargoman-cli run collection.json # …or from a Postman .json file
```

### Options

```bash
cargoman-cli run "Your Collection" \
  --env "Production"        # environment by name, or an env .json path
  --folder "Tasks"          # only requests inside a matching folder
  --bail                    # stop on the first HTTP error (>= 400) or network failure
  --insecure                # disable SSL certificate verification
  --delay 250               # wait 250ms between requests
  --json                    # machine-readable JSON report
```

Each run prints a method badge, folder/request path, color-coded status, latency, and size, then a summary footer (`Total / Passed / Failed / Duration`).

### In CI/CD

Combine `--json` and `--bail` to gate a pipeline on a collection's health:

```bash
cargoman-cli run "Smoke Tests" --env "staging" --bail --json
# exits 0 when every request passes, 1 otherwise
```

---

## 🛠️ Development

**Prerequisites:** Node.js 18+ and a stable Rust toolchain.

```bash
npm install          # install frontend dependencies
npm run tauri dev    # launch the app (Vite + cargo + GUI)
```

Other useful commands:

```bash
npx tsc --noEmit     # typecheck the frontend
npm run build        # typecheck + production bundle
# in src-tauri/:
cargo check                      # fast compile check
cargo test                       # unit tests (variables, cURL parser, Postman parser)
cargo build --bin cargoman-cli   # build the CLI companion
```

### Building the `.dmg` locally

```bash
npm run tauri build
```

This produces `Cargoman.app` and the `.dmg` under `src-tauri/target/release/bundle/`. To bundle the CLI alongside it, build `cargoman-cli` and drop it into `src-tauri/binaries/` first (`bundle.resources: ["binaries/*"]`).

> `createUpdaterArtifacts` is enabled, so release builds sign the update manifest. Until a real signing key is set, the updater fails silently at runtime. To skip updater signing for a purely local build, set `bundle.createUpdaterArtifacts` to `false` in `src-tauri/tauri.conf.json`.

### Releasing a new version

1. Bump `version` to `0.1.1-alpha` (or the next tag) in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `package.json`, and the `cargoman-cli` version string in `src-tauri/src/bin/cargoman-cli.rs`.
2. Generate a signing key once (if you haven't yet):

   ```bash
   npm run tauri signer generate -- --password "<a strong password>"
   ```

   Paste the printed **public key** into `src-tauri/tauri.conf.json` under `plugins.updater.pubkey`, and add the **private key** as the `TAURI_SIGNING_PRIVATE_KEY` repository secret (password as `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`).

3. Tag and push — the [release workflow](.github/workflows/release.yml) builds the DMGs **and** the `cargoman-cli` binaries and publishes them to the same release:

   ```bash
   git tag v0.1.1-alpha
   git push origin main --tags
   ```

---

## ☕ Support

If Cargoman saves you time, consider supporting its ongoing development:

[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20Cargoman-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/thecoderacer)

Every contribution helps keep Cargoman fast, maintained, and free.

---

## 📄 License & Author

[MIT License](./LICENSE) · Built by [@thecoderacer](https://github.com/thecoderacer/)
