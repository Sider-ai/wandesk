# Wandesk local app contract

## Layout and lifecycle

The kernel listens on IPv4 loopback. Use the logged origin for desktop routes. Set `WANDESK_HOME` before launch, defaulting to `~/.wandesk`. The kernel database is `kernel.sqlite`. Persistent per-app data is under `data/<app_id>/`.

An application directory contains `app.json`, `src/`, `web/index.html`, and optionally a root `index.html`, assets and `server/`. Use lowercase letters, digits, hyphens and underscores, beginning with a letter or digit. On launch missing directories are staged from the distribution. Existing directories always win. A broken manifest is skipped independently. If a writable copy is absent the bundled directory can still be served.

Each iframe uses `http://<app_id>.localhost:<port>/apps/<app_id>/`. Static URLs resolve inside that app's `web/`. The host provides `/apps/wandesk-sdk.js` and the `window.wandesk` SDK. Use the SDK for desktop operations. The native capture and input interface is only for the desktop main frame.

## Desktop endpoints

| Method and path | Behavior |
| --- | --- |
| GET /api/desktop/me | Local user, installed IDs, hosted manifests |
| POST /api/desktop/apps/:appId/rebuild | Compile in a separate process and publish on success. Returns ok, path and elapsed ms |
| POST /api/desktop/apps/:appId/reset | Replace the entire writable app directory with its bundled version. Discards source edits and preserves separate app data |
| GET /api/desktop/apps/:appId/logs | Running PID and recent output |
| POST /api/desktop/apps/:appId/restart | Restart the configured backend |
| POST /api/desktop/apps/:appId/db | App-scoped SQLite request |
| GET, PUT, DELETE /api/desktop/services/llm | Inspect, save or clear BYOK configuration |
| POST /api/desktop/services/llm/test | Test a provider without saving |

The assistant tool `app_source` accepts `app_id`, `action` (list, read, write, rebuild), relative `path` and optional text `content`. Reset is explicit. Rebuild and reset notify connected desktops with `app_updated` and stop the previous backend. Unsaved iframe state may be lost.

## Backend

See [Python Workbench](apps/py-workbench/server/main.py). A manifest can declare the following server.

```json
{"server":{"command":["python3","main.py"],"cwd":"server","mode":"api","healthcheck":"/api/health","idleTimeoutSec":180}}
```

The command is an executable followed by arguments, with no shell expansion. Supply the runtime on PATH. Bind to 127.0.0.1 on `PORT`. The kernel sets `WANDESK_APP_ID`, `WANDESK_DATA_DIR`, `WANDESK_KERNEL_URL` and a per-process `WANDESK_APP_TOKEN`. Backends run with local user privileges and are not security sandboxes.

In api mode the app origin forwards `/api/*` unchanged. Proxy mode forwards page traffic too. Concurrent requests share startup. The health check must return a successful HTTP status. An idle backend stops after the configured interval (default 300 seconds, zero disables). The next request restarts an exited process.

Send JSON with `Authorization: Bearer <token>` to the kernel's `/api/syscall/activity` (title and text), `/api/syscall/notify` (text), or `/api/syscall/ai` (prompt). Identity comes from the live token. Never pass it to frontend code. AI calls use the user's configured provider.
