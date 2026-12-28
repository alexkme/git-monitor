import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BrowserWindow, app, dialog, ipcMain, nativeImage } from 'electron';
import {
  addExcludedPath,
  addWatchedRoot,
  analyzeRepository,
  buildRepoGraph,
  checkRemoteStatus,
  filterStatusCacheForConfig,
  getCommitDetail,
  getConfigPath,
  loadConfig,
  loadStatusCache,
  mergeCachedRemoteChecks,
  removeExcludedPath,
  removeWatchedRoot,
  runWithConcurrency,
  saveStatusCache,
  scanAll,
  updateConfig,
  upsertCachedRepository,
  type CommitDetailOptions,
  type GitMonitorConfig,
  type RemoteCheckMode,
  type RemoteCheckResult,
  type ScanStats,
  type StatusCacheSnapshot,
} from '@git-monitor/core';
import type { McpSetupInfo } from '../shared/ipc.js';
import { copyText, openInEditor, openInFinder, openInTerminal } from './actions.js';
import { MonitorTray } from './tray.js';
import { GitRepoWatcher } from './watcher.js';

let mainWindow: BrowserWindow | null = null;
let tray: MonitorTray | null = null;
let watcher: GitRepoWatcher | null = null;
let latestCache: StatusCacheSnapshot | null = null;
let cacheSaveTimer: NodeJS.Timeout | null = null;

function resolveAppIconPath(): string | undefined {
  const iconPath = path.join(app.getAppPath(), 'resources', 'icon.png');
  return existsSync(iconPath) ? iconPath : undefined;
}

function persistCacheNow(snapshot: StatusCacheSnapshot | null): void {
  if (cacheSaveTimer) {
    clearTimeout(cacheSaveTimer);
    cacheSaveTimer = null;
  }
  if (!snapshot) return;
  try {
    latestCache = saveStatusCache({
      scannedAt: snapshot.scannedAt,
      repositories: snapshot.repositories,
      remoteChecks: snapshot.remoteChecks,
    });
  } catch {
    // Cache persistence is best-effort
  }
}

function persistCacheDebounced(snapshot: StatusCacheSnapshot): void {
  latestCache = snapshot;
  if (cacheSaveTimer) clearTimeout(cacheSaveTimer);
  cacheSaveTimer = setTimeout(() => {
    cacheSaveTimer = null;
    persistCacheNow(latestCache);
  }, 1000);
}

function syncCacheWithConfig(config: GitMonitorConfig): void {
  if (!latestCache) return;
  latestCache = filterStatusCacheForConfig(latestCache, config);
  persistCacheNow(latestCache);
}

function createMainWindow(): BrowserWindow {
  const iconPath = resolveAppIconPath();
  const win = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    title: 'Git Monitor',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: '#0b0f17',
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  return win;
}

function showOrCreateWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
}

function resolveMcpSetupInfo(): McpSetupInfo {
  const devRoot = path.resolve(app.getAppPath(), '..', '..');
  const devMcpBin = path.join(devRoot, 'packages', 'mcp', 'dist', 'bin.js');
  const fallbackRoot = path.join(os.homedir(), 'Projects', 'git-monitor');
  const repoRoot = existsSync(devMcpBin) ? devRoot : fallbackRoot;
  const mcpBinPath = path.join(repoRoot, 'packages', 'mcp', 'dist', 'bin.js');
  const cliBinPath = path.join(repoRoot, 'packages', 'cli', 'dist', 'bin.js');
  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        'git-monitor': {
          command: 'node',
          args: [mcpBinPath],
        },
      },
    },
    null,
    2,
  );
  return {
    configPath: getConfigPath(),
    mcpBinPath,
    cliBinPath,
    mcpConfigJson,
  };
}

function registerIpcHandlers(): void {
  ipcMain.handle('config:get', () => loadConfig());

  ipcMain.handle(
    'config:update',
    (_event, patch: Partial<Omit<GitMonitorConfig, 'version'>>) =>
      updateConfig(patch),
  );

  ipcMain.handle('roots:pickAndAdd', async () => {
    const res = await dialog.showOpenDialog({
      title: '감시할 프로젝트 루트 폴더 선택',
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true };
    }
    const added = addWatchedRoot(res.filePaths[0]);
    return { canceled: false, ...added };
  });

  ipcMain.handle(
    'roots:add',
    (
      _event,
      dirPath: string,
      options?: { label?: string; maxDepth?: number },
    ) => addWatchedRoot(dirPath, options),
  );

  ipcMain.handle('roots:remove', (_event, pathOrId: string) => {
    const res = removeWatchedRoot(pathOrId);
    syncCacheWithConfig(res.config);
    return res;
  });

  ipcMain.handle('ignore:pickAndAdd', async () => {
    const res = await dialog.showOpenDialog({
      title: '스캔에서 제외할 폴더 또는 저장소 선택',
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true };
    }
    const added = addExcludedPath(res.filePaths[0]);
    syncCacheWithConfig(added.config);
    return { canceled: false, ...added };
  });

  ipcMain.handle('ignore:add', (_event, targetPath: string) => {
    const res = addExcludedPath(targetPath);
    syncCacheWithConfig(res.config);
    return res;
  });

  ipcMain.handle('ignore:remove', (_event, targetPath: string) =>
    removeExcludedPath(targetPath),
  );

  ipcMain.handle('cache:get', () => {
    const config = loadConfig();
    if (!latestCache) {
      latestCache = loadStatusCache();
    }
    if (!latestCache) return null;
    const filtered = filterStatusCacheForConfig(latestCache, config);
    latestCache = filtered;
    if (filtered.repositories.length > 0) {
      tray?.updateStats(filtered.stats);
    }
    return filtered;
  });

  ipcMain.handle('scan:all', async () => {
    const result = await scanAll();
    const validIds = new Set(result.repositories.map((r) => r.id));
    const retainedRemoteChecks: Record<string, RemoteCheckResult> = {};
    if (latestCache) {
      for (const [id, check] of Object.entries(latestCache.remoteChecks)) {
        if (validIds.has(id)) {
          retainedRemoteChecks[id] = check;
        }
      }
    }
    persistCacheNow({
      version: 1,
      savedAt: new Date().toISOString(),
      scannedAt: result.scannedAt,
      repositories: result.repositories,
      stats: result.stats,
      remoteChecks: retainedRemoteChecks,
    });
    tray?.updateStats(result.stats);
    void watcher?.syncRepositories(result.repositories);
    return result;
  });

  ipcMain.handle(
    'repo:detail',
    (_event, mainPath: string, includeFiles = true) =>
      analyzeRepository(mainPath, { includeFiles }),
  );

  ipcMain.handle(
    'repo:graph',
    (
      _event,
      mainPath: string,
      options?: { limit?: number; activeWorktreeOnly?: boolean; worktreePath?: string },
    ) => buildRepoGraph(mainPath, options),
  );

  ipcMain.handle(
    'repo:commitDetail',
    (
      _event,
      mainPath: string,
      oid: string,
      options?: CommitDetailOptions,
    ) => getCommitDetail(mainPath, oid, options),
  );

  ipcMain.handle(
    'remote:check',
    async (_event, mainPath: string, mode?: RemoteCheckMode) => {
      const config = loadConfig();
      const result = await checkRemoteStatus(mainPath, {
        mode: mode ?? config.remoteCheckMode,
      });
      latestCache = mergeCachedRemoteChecks(latestCache, [result]);
      persistCacheDebounced(latestCache);
      return result;
    },
  );

  ipcMain.handle('remote:checkAll', async (_event, mode?: RemoteCheckMode) => {
    const config = loadConfig();
    const activeMode = mode ?? config.remoteCheckMode;
    const scan = await scanAll(config);
    const results = await runWithConcurrency(
      scan.repositories,
      Math.min(config.concurrency, 4),
      (repo) => checkRemoteStatus(repo.mainPath, { mode: activeMode }),
    );
    const merged = mergeCachedRemoteChecks(
      {
        version: 1,
        savedAt: new Date().toISOString(),
        scannedAt: scan.scannedAt,
        repositories: scan.repositories,
        stats: scan.stats,
        remoteChecks: latestCache?.remoteChecks ?? {},
      },
      results,
    );
    persistCacheNow(merged);
    return results;
  });

  ipcMain.handle('action:openFinder', (_event, targetPath: string) =>
    openInFinder(targetPath),
  );

  ipcMain.handle('action:openEditor', (_event, targetPath: string) =>
    openInEditor(targetPath),
  );

  ipcMain.handle('action:openTerminal', (_event, targetPath: string) =>
    openInTerminal(targetPath),
  );

  ipcMain.handle('action:copyText', (_event, text: string) => {
    copyText(text);
  });

  ipcMain.handle('meta:mcpSetupInfo', () => resolveMcpSetupInfo());

  ipcMain.handle('tray:updateStats', (_event, stats: ScanStats) => {
    tray?.updateStats(stats);
  });
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') {
    const iconPath = resolveAppIconPath();
    if (iconPath) {
      const dockIcon = nativeImage.createFromPath(iconPath);
      if (!dockIcon.isEmpty()) {
        app.dock?.setIcon(dockIcon);
      }
    }
  }

  latestCache = loadStatusCache();
  registerIpcHandlers();

  watcher = new GitRepoWatcher((updatedRepo) => {
    const currentConfig = loadConfig();
    const isExcluded = currentConfig.excludedPaths.some(
      (p) =>
        updatedRepo.mainPath === p ||
        updatedRepo.mainPath.startsWith(`${p}${path.sep}`),
    );
    if (isExcluded) return;
    persistCacheDebounced(upsertCachedRepository(latestCache, updatedRepo));
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('repo:updated', updatedRepo);
    }
  });

  tray = new MonitorTray({
    onShowWindow: () => showOrCreateWindow(),
    onRefresh: () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tray:refreshRequested');
      }
    },
  });
  tray.init();

  mainWindow = createMainWindow();

  app.on('activate', () => {
    showOrCreateWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (cacheSaveTimer) {
    persistCacheNow(latestCache);
  }
  void watcher?.close();
  tray?.destroy();
});
