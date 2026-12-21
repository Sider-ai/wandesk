import {
  nativeImage,
  type BrowserWindow,
  type KeyboardInputEvent,
} from "electron";
import { setTimeout as pause } from "node:timers/promises";
import type { VisionAction } from "../packages/shared/vision.js";

export async function capture(win: BrowserWindow) {
  const [width, height] = win.getContentSize();
  const shot = await win.webContents.capturePage();
  if (shot.isEmpty() || !width || !height) throw Error("Empty capture");
  // Strip Retina scale metadata before resizing to the logical viewport.
  const single = nativeImage.createFromBuffer(
    shot.toPNG({ scaleFactor: Math.max(...shot.getScaleFactors()) }),
  );
  const ratio = Math.min(1, 1280 / Math.max(width, height));
  const img = single.resize({
    width: Math.round(width * ratio),
    height: Math.round(height * ratio),
    quality: "best",
  });
  return {
    image: "data:image/jpeg;base64," + img.toJPEG(72).toString("base64"),
    width,
    height,
  };
}
export async function act(win: BrowserWindow, a: VisionAction) {
  const wc = win.webContents;
  if (a.type === "screenshot") return capture(win);
  if (a.type === "wait") return pause(Math.min(3000, a.ms || 500));
  if (a.type === "type" || a.type === "keypress") {
    wc.focus();
    if (a.type === "type") return wc.insertText(a.text || "");
    const modifiers: KeyboardInputEvent["modifiers"] = [];
    const map: Record<string, string> = {
      arrowup: "Up",
      arrowdown: "Down",
      arrowright: "Right",
      arrowleft: "Left",
      enter: "Return",
      return: "Return",
      esc: "Escape",
      escape: "Escape",
      backspace: "Backspace",
      tab: "Tab",
      delete: "Delete",
      space: "Space",
    };
    let keyCode = "";
    for (const raw of (a.keys || []).flatMap((k) => k.split("+"))) {
      const k = raw.toLowerCase();
      if (["ctrl", "control", "cmd", "command", "meta", "super"].includes(k))
        modifiers.push(process.platform === "darwin" ? "meta" : "control");
      else if (k === "shift") modifiers.push("shift");
      else if (k === "alt" || k === "option") modifiers.push("alt");
      else keyCode = map[k] || raw.toUpperCase();
    }
    if (!keyCode) throw Error("Missing key");
    wc.sendInputEvent({ type: "keyDown", keyCode, modifiers });
    if (keyCode === "Return" || (keyCode.length === 1 && !modifiers.length))
      wc.sendInputEvent({
        type: "char",
        keyCode: keyCode === "Return" ? "\r" : keyCode,
        modifiers,
      });
    wc.sendInputEvent({ type: "keyUp", keyCode, modifiers });
    return;
  }
  const point = a.path?.[0] || a;
  const x = Math.round(point.x!),
    y = Math.round(point.y!);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error("Invalid point");
  if (a.type !== "move") wc.focus();
  const button = a.button || "left";
  wc.sendInputEvent({ type: "mouseMove", x, y });
  if (a.type === "move") return;
  if (a.type === "scroll")
    return wc.sendInputEvent({
      type: "mouseWheel",
      x,
      y,
      deltaX: -Math.round(a.scroll_x || 0),
      deltaY: -Math.round(a.scroll_y || 0),
      canScroll: true,
    });
  for (
    let clickCount = 1;
    clickCount <= (a.type === "double_click" ? 2 : 1);
    clickCount++
  ) {
    let end = { x, y };
    wc.sendInputEvent({ type: "mouseDown", x, y, button, clickCount });
    try {
      for (const p of a.path?.slice(1) || []) {
        end = { x: Math.round(p.x), y: Math.round(p.y) };
        wc.sendInputEvent({
          type: "mouseMove",
          ...end,
          button,
          modifiers: [
            button === "right"
              ? "rightbuttondown"
              : button === "middle"
                ? "middlebuttondown"
                : "leftbuttondown",
          ],
        });
        await pause(16);
      }
    } finally {
      wc.sendInputEvent({ type: "mouseUp", ...end, button, clickCount });
    }
  }
}
