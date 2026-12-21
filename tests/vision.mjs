import { app, BrowserWindow, nativeImage } from "electron";
import assert from "node:assert/strict";
import { capture, act } from "../dist/shell/desktop/vision.js";
import { setTimeout as pause } from "node:timers/promises";
app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({
      width: 1600,
      height: 900,
      show: false,
      webPreferences: { offscreen: true },
    });
    await win.loadURL(
      "data:text/html," +
        encodeURIComponent(
          '<input autofocus><script>window.events=[];for(const name of ["mousedown","mouseup","mousemove","dblclick","wheel","keydown"])window.addEventListener(name,e=>events.push(name))</script>',
        ),
    );
    await pause(250);
    const shot = await capture(win);
    assert.deepEqual([shot.width, shot.height], win.getContentSize());
    const size = nativeImage.createFromDataURL(shot.image).getSize();
    assert.equal(Math.max(size.width, size.height), 1280);
    await act(win, { type: "type", text: "一段中文 abc" });
    await act(win, { type: "keypress", keys: ["Enter"] });
    for (const type of ["move", "click", "double_click", "scroll"])
      await act(win, { type, x: 30, y: 15, scroll_y: 60 });
    await act(win, {
      type: "drag",
      path: [
        { x: 20, y: 14 },
        { x: 90, y: 15 },
      ],
    });
    await act(win, { type: "wait", ms: 150 });
    const [value, events] = await win.webContents.executeJavaScript(
      '[document.querySelector("input").value,window.events]',
    );
    assert.equal(value, "一段中文 abc");
    for (const name of [
      "mousedown",
      "mouseup",
      "mousemove",
      "dblclick",
      "wheel",
      "keydown",
    ])
      assert.ok(events.includes(name), name + ": " + events.join(","));
    console.log("Electron vision passed", size);
    app.exit(0);
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});
