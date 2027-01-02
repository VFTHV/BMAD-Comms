// Preload for the BMAD Comms chat page. Exposes a small `window.bmadDesktop`
// bridge so the page can tell it runs inside the desktop app and talk to the
// terminal host in the main process. The page itself stays sandboxed with no
// Node access.

const { contextBridge, ipcRenderer } = require("electron");

let config = { assetsBase: "" };
try {
  config = ipcRenderer.sendSync("bmad-term-config") || config;
} catch {
  // main not ready; terminals stay unavailable
}

contextBridge.exposeInMainWorld("bmadDesktop", {
  isElectron: true,
  terminalAssetsBase: config.assetsBase || "",
  terminals: {
    list: () => ipcRenderer.invoke("bmad-term-list"),
    attach: (id) => ipcRenderer.invoke("bmad-term-attach", id),
    detach: (id) => ipcRenderer.invoke("bmad-term-detach", id),
    write: (id, data) => ipcRenderer.send("bmad-term-input", id, data),
    resize: (id, cols, rows) => ipcRenderer.send("bmad-term-resize", id, cols, rows),
    kill: (id) => ipcRenderer.invoke("bmad-term-kill", id),
    onData: (callback) => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on("bmad-term-data", listener);
      return () => ipcRenderer.removeListener("bmad-term-data", listener);
    },
    onChanged: (callback) => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on("bmad-term-changed", listener);
      return () => ipcRenderer.removeListener("bmad-term-changed", listener);
    },
  },
});
