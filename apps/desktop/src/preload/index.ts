import { contextBridge, ipcRenderer } from 'electron';
import type { RepositorySummary } from '@git-monitor/core';
import type { DesktopApi } from '../shared/ipc.js';

const api: DesktopApi = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  updateConfig: (patch) => ipcRenderer.invoke('config:update', patch),
  pickAndAddRoot: () => ipcRenderer.invoke('roots:pickAndAdd'),
  addRoot: (dirPath, options) => ipcRenderer.invoke('roots:add', dirPath, options),
  removeRoot: (pathOrId) => ipcRenderer.invoke('roots:remove', pathOrId),
  pickAndAddExcludedPath: () => ipcRenderer.invoke('ignore:pickAndAdd'),
  addExcludedPath: (targetPath) => ipcRenderer.invoke('ignore:add', targetPath),
  removeExcludedPath: (targetPath) =>
    ipcRenderer.invoke('ignore:remove', targetPath),
  scanAll: () => ipcRenderer.invoke('scan:all'),
  getCachedState: () => ipcRenderer.invoke('cache:get'),
  getRepoDetail: (mainPath, includeFiles = true) =>
    ipcRenderer.invoke('repo:detail', mainPath, includeFiles),
  getRepoGraph: (mainPath, options) =>
    ipcRenderer.invoke('repo:graph', mainPath, options),
  getCommitDetail: (mainPath, oid, options) =>
    ipcRenderer.invoke('repo:commitDetail', mainPath, oid, options),
  checkRemote: (mainPath, mode) =>
    ipcRenderer.invoke('remote:check', mainPath, mode),
  checkAllRemotes: (mode) => ipcRenderer.invoke('remote:checkAll', mode),
  openInFinder: (targetPath) => ipcRenderer.invoke('action:openFinder', targetPath),
  openInEditor: (targetPath) => ipcRenderer.invoke('action:openEditor', targetPath),
  openInTerminal: (targetPath) =>
    ipcRenderer.invoke('action:openTerminal', targetPath),
  copyText: (text) => ipcRenderer.invoke('action:copyText', text),
  getMcpSetupInfo: () => ipcRenderer.invoke('meta:mcpSetupInfo'),
  onRepoUpdated: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, repo: RepositorySummary) => {
      listener(repo);
    };
    ipcRenderer.on('repo:updated', handler);
    return () => ipcRenderer.removeListener('repo:updated', handler);
  },
  onRefreshRequested: (listener) => {
    const handler = () => listener();
    ipcRenderer.on('tray:refreshRequested', handler);
    return () => ipcRenderer.removeListener('tray:refreshRequested', handler);
  },
  updateTrayStats: (stats) => ipcRenderer.invoke('tray:updateStats', stats),
};

contextBridge.exposeInMainWorld('gitMonitor', api);
