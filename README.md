<div align="center">

# Wandesk 2.0 Local

**Open-source, local-first AI desktop OS — Electron + Node 22 + `node:sqlite`, 16 editable apps, and native visual desktop control.**

[简体中文](README.zh-CN.md) · [Download macOS (v2.1.0)](https://github.com/Sider-ai/wandesk/releases/tag/v2.1.0) · [Cloud Version (wandesk.ai)](https://wandesk.ai) · [API & App Contract](CONTRACT.md)

[![Release](https://img.shields.io/github/v/release/Sider-ai/wandesk?style=flat-square&color=4f46e5)](https://github.com/Sider-ai/wandesk/releases/tag/v2.1.0)
[![Node](https://img.shields.io/badge/Node.js-22.13%2B-339933?style=flat-square)](https://nodejs.org/)
[![License](https://img.shields.io/badge/License-MIT-0ea5e9?style=flat-square)](LICENSE)

<br />

<img src="docs/media/demo.gif" alt="Wandesk 2.0 Local Demo" width="900" />

</div>

---

## Highlights

- **100% Local-First & Private**: All files, per-app `node:sqlite` databases, conversations, and model settings stay on your machine under `~/.wandesk/`—no cloud dependency or account lock-in.
- **Pure Node 22 Kernel (No `workerd`)**: Single-runtime local kernel using built-in `node:sqlite`, HTTP + WebSocket APIs, and isolated per-app origins (`<app_id>.localhost`).
- **Electron Native Vision Operator**: Pixel-accurate `capturePage` + trusted `sendInputEvent` control with the floating **Aurora Capsule** and task timeline—works out of the box with no macOS Screen Recording or Accessibility permissions required.
- **16 Editable-Source Apps**: Ships ready-to-run prebuilt apps (`web/`) alongside clean editable source code (`src/`), without bloating the installer with heavy build-time `node_modules`.
- **Any-Language Local App Backends**: Declare a `server` process in `apps/<id>/app.json` (Python, Node, Go, Rust, or any binary) with automatic port allocation, `/api/*` reverse proxy, crash recovery, and authenticated host AI syscalls.
- **Pure BYOK (Bring Your Own Key)**: Built-in presets for OpenAI (GPT-6), Anthropic, Gemini, DeepSeek, OpenRouter, and local Ollama.

---

## Screenshots

<div align="center">
  <img src="docs/media/desktop.png" alt="Full Local Desktop & Pure BYOK Model Configuration" width="880" />
  <p><sub><b>Full Desktop & Pure BYOK</b> — 16 editable local apps + system tools (10 languages) with OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, and local Ollama presets stored in <code>~/.wandesk/</code>.</sub></p>
  <br />
  <img src="docs/media/byok-and-vision.png" alt="Aurora Vision Operator Driving Spreadsheet Live" width="880" />
  <p><sub><b>Electron Native Vision Operator</b> — The floating Aurora Capsule observes the screen and drives <b>Spreadsheet</b> formulas and live charts directly via pixel-accurate desktop input.</sub></p>
  <br />
  <img src="docs/media/workspace-apps.png" alt="Window AI Sidebar Building Slide Decks in Presentation" width="880" />
  <p><sub><b>Window AI Sidebar</b> — Structured in-app execution building and saving a multi-column deck inside <b>Presentation</b> via each app's exposed contract.</sub></p>
  <br />
  <img src="docs/media/source-hot-reload.png" alt="Live Source Editing and Hot Reload in Tasks" width="880" />
  <p><sub><b>Editable App Source & Live Hot-Reload</b> — Inspecting and patching <code>~/.wandesk/apps/tasks</code> via <code>app_source</code> to add a Pomodoro timer and rebuild in place without restarting the window.</sub></p>
</div>

---

## Download & Quick Start

### Option 1: macOS Installer (Apple Silicon, Signed & Notarized)
Download **`Wandesk_2.1.0_arm64.dmg`** from [GitHub Releases](https://github.com/Sider-ai/wandesk/releases/tag/v2.1.0), drag `Wandesk.app` into `/Applications`, and launch.

### Option 2: Run from Source
Requires **Node.js 22.13+** and `npm` (plus `python3` on `PATH` for Python Workbench and backend integration tests).

```sh
git clone https://github.com/Sider-ai/wandesk.git
cd wandesk
npm ci
npm run app
```

To run the standalone local HTTP kernel without Electron:

```sh
npm run build
npm start
# Open http://127.0.0.1:9600 (override port via WANDESK_PORT, profile dir via WANDESK_HOME)
```

### Configure Your Model (BYOK)
Open **Settings → BYOK**, choose a preset (OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, Ollama) or enter a custom endpoint, model ID, and API key, then click **Test** and **Save**.

> **Privacy & Security Note**: Your API key is stored locally in SQLite on this machine. Requests go directly to your configured provider and may include selected files, screenshots, or app source code. Only enable trusted providers and trusted local app backends.

---

## Built-in Apps (16)

| Category | Apps |
|---|---|
| **Office & Productivity** | Documents, Spreadsheet, Presentation, PDF, Notes, Tasks, Calendar, Contacts, Expenses, Projects, Wiki, Weather |
| **Creative & Media** | Photo Studio, Vector Studio, Whiteboard, Music Studio |
| **System Built-ins** | Chat, Window AI Sidebar, Files, App Store, Task Manager, Settings |
| **Local Backend Examples** | `examples/py-workbench/` (Python full-stack backend + host AI syscall), `examples/clock/` |

---

## Edit & Rebuild Any App

On first launch, bundled apps are seeded into `~/.wandesk/apps/<app_id>/` (existing user directories and edits are never overwritten). Every app includes both ready-to-run `web/` output and clean `src/` source code.

1. Open `~/.wandesk/apps/<app_id>/` in **Codex**, **Claude Code**, your editor, or ask the built-in assistant to edit it via `app_source`.
2. If you're running the packaged `.app` and editing a bundled Vite/esbuild app for the first time, install its dependencies inside that app directory:
   ```sh
   cd ~/.wandesk/apps/<app_id>
   npm install
   ```
3. Rebuild and live-reload the app window (replace port with the active kernel port):
   ```sh
   curl -X POST http://127.0.0.1:9600/api/desktop/apps/calendar/rebuild
   ```
   A successful build atomically replaces `web/` and refreshes open windows; a failed build preserves the previous working version. See [CONTRACT.md](CONTRACT.md) for app reset and custom backend specs.

---

## Development, Testing & Packaging

```sh
npm run typecheck      # Typecheck kernel & desktop UI
npm run build          # Verify apps, build UI & kernel
npm test               # Run kernel, app rebuild, and Python backend tests
npm run test:desktop   # Run real Electron desktop & live-rebuild test
npm run test:vision    # Run real Electron capturePage + input test
npm run dist:mac       # Build local macOS .app (use dist:mac:release for signed+notarized DMG)
npm run dist:win       # Build Windows NSIS installer (on Windows)
```

---

## Credits & License

- Built-in web apps are sourced from [Sider-ai/wandesk-apps](https://github.com/Sider-ai/wandesk-apps).
- Licensed under [MIT](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and individual app `LICENSE` files for third-party attributions.
