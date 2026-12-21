# Wandesk 2.0 Local

[简体中文](README.zh-CN.md) · [Local API and app contract](CONTRACT.md)

A local desktop built with Electron, React and a Node.js kernel using `node:sqlite`. It starts without an account. Files, app data, conversations and model settings live on this computer. The desktop includes a vision task stream, window assistants, an activity manager and ten interface languages.

## Start

Use Node.js 22.13 or newer and npm. Install Python 3 on PATH as `python3` for Python Workbench and integration tests.

```sh
npm ci
npm run app
```

For a local HTTP session, run `npm run build` then `npm start` and open http://127.0.0.1:9600. Electron selects a free port and logs it on startup. The standalone server accepts `WANDESK_PORT`. Set `WANDESK_HOME` before starting to choose a different profile.

In Settings → BYOK, enter your endpoint, model ID and API key. Test and save. The key is stored in local SQLite in plaintext. Requests go to the configured provider and may include files, screenshots or source code. Some apps also use network services. Only enable trusted providers and trusted local backends.

## Edit an app

The first launch copies missing app directories to `~/.wandesk/apps/`. An existing directory is left untouched, including deleted files. The 20 frontend apps and Python example include editable sources and prebuilt pages. Open an app directory in Codex or Claude Code, or ask the built-in assistant to use `app_source`. Edit `src/`, the root HTML entry if present, or `server/`. Save work in the app before reloading.

```sh
curl -X POST http://127.0.0.1:9600/api/desktop/apps/calendar/rebuild
```

Use the active kernel port. Successful builds replace `web/` and refresh that app's windows. A failed build leaves the previous output available. No per-app dependency install is required. Small apps use esbuild directly. Editors using module workers and asset transforms also use bundled Vite and may take several seconds. See [CONTRACT.md](CONTRACT.md) for reset and backend details.

## Verify

Run `npm run typecheck`, `npm run build`, `npm test` and, with a graphical session, `npm run test:vision` and `npm run test:desktop`. Use `npm run dist:mac` or `npm run dist:win` on the target system. The package includes prebuilt app files. To update a bundled build, copy the tested app source and its rebuilt web directory back to the corresponding project directory.

The imported apps come from [wandesk-apps](https://github.com/Sider-ai/wandesk-apps). See [third-party notices](THIRD_PARTY_NOTICES.md) and individual license files.
