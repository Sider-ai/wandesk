const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("wandeskShell", {
  vision: {
    capture: (opts) => ipcRenderer.invoke("vision.capture", opts),
    act: (action) => ipcRenderer.invoke("vision.act", action),
  },
});
