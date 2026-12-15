import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { RendererIpc } from './bridge-ipc.ts';
import { createBridge } from './ipc.ts';
import { applyLegacyStorage } from './legacy-storage/apply.ts';
import {
  LEGACY_STORAGE_CHANNEL,
  LEGACY_STORAGE_DONE_CHANNEL,
} from './legacy-storage/channels.ts';

const ipc: RendererIpc = {
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  send: (channel, ...args) => {
    ipcRenderer.send(channel, ...args);
  },
  on: (channel, listener) => ipcRenderer.on(channel, listener),
  off: (channel, listener) => ipcRenderer.off(channel, listener),
  pathForFile: (file) => webUtils.getPathForFile(file),
};

// Before the page runs: the settings it saved when it still loaded from a
// file come over to its new origin, once (#1377).
const legacy: unknown = ipcRenderer.sendSync(LEGACY_STORAGE_CHANNEL);
if (typeof legacy === 'string') {
  try {
    applyLegacyStorage(window.localStorage, JSON.parse(legacy));
    ipcRenderer.send(LEGACY_STORAGE_DONE_CHANNEL);
  } catch {
    // Not copied: main keeps them for the next window.
  }
}

// The renderer's only way out: each feature's part of the bridge, over IPC.
contextBridge.exposeInMainWorld('ariadne', createBridge(ipc));
