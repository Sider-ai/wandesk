import { app, BrowserWindow } from "electron";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { setTimeout as pause } from "node:timers/promises";
import { startKernel, stopKernel } from "../dist/shell/desktop/boot.js";
const root = path.resolve(import.meta.dirname, "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "wandesk-ui-"));
process.env.WANDESK_HOME = home;
app.setPath("userData", path.join(home, "profile"));
app.whenReady().then(async () => {
  let code = 1;
  try {
    const origin = await startKernel(root);
    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 840,
      webPreferences: {
        preload: path.join(root, "dist/shell/desktop/preload.cjs"),
        backgroundThrottling: false,
      },
    });
    const wc = win.webContents;
    wc.on("console-message", (e) => {
      if (e.level === "error") console.error(e.message);
    });
    await win.loadURL(origin);
    const run = (script) => wc.executeJavaScript(script);
    for (
      let i = 0;
      i < 50 && !(await run('!!document.querySelector("#t-clock")'));
      i++
    )
      await pause(100);
    assert.deepEqual(await run("Object.keys(window.wandeskShell)"), ["vision"]);
    assert.ok(await run('!!document.querySelector("#t-vision")'));
    await run('document.querySelector("#t-clock").click()');
    await pause(1500);
    const calendar = wc.mainFrame.frames.find((f) =>
      f.url.includes("calendar.localhost"),
    );
    assert.ok(calendar, "Calendar frame");
    assert.ok(
      await calendar.executeJavaScript(
        "!!window.wandesk && document.body.innerText.trim().length>10",
      ),
    );
    await calendar.executeJavaScript("window.beforeRebuild=true");
    const rebuilt = await fetch(origin + "/api/desktop/apps/calendar/rebuild", {
      method: "POST",
    });
    assert.ok(rebuilt.ok, await rebuilt.text());
    await pause(1000);
    const refreshed = wc.mainFrame.frames.find((f) =>
      f.url.includes("calendar.localhost"),
    );
    assert.ok(
      refreshed &&
        (await refreshed.executeJavaScript(
          "!window.beforeRebuild && document.body.innerText.trim().length>10",
        )),
    );
    console.log("Desktop and Calendar loaded before and after rebuild");
    win.destroy();
    code = 0;
  } catch (e) {
    console.error(e);
  } finally {
    stopKernel();
    await pause(300);
    fs.rmSync(home, { recursive: true, force: true });
    app.exit(code);
  }
});
