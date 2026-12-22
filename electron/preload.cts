import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApi, DesktopCommand } from "./api.cjs";

const api: DesktopApi = {
  load: () => ipcRenderer.invoke("document:load"),
  ready: () => ipcRenderer.send("document:ready"),
  loadFailed: (message) => ipcRenderer.send("document:load-failed", message),
  save: (request) => ipcRenderer.invoke("document:save", request),
  setDirty: (dirty) => ipcRenderer.send("document:dirty", dirty),
  confirmClose: () => ipcRenderer.invoke("window:confirm-close"),
  closeWindow: () => ipcRenderer.send("window:close"),
  cancelClose: () => ipcRenderer.send("window:cancel-close"),
  onCommand: (handler) => {
    ipcRenderer.on("command", (_event, command: DesktopCommand) => handler(command));
  },
};

contextBridge.exposeInMainWorld("sketchlabDesktop", api);
