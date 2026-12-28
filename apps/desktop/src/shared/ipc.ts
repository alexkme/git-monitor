import type {
  CommitDetail,
  CommitDetailOptions,
  GitMonitorConfig,
  RemoteCheckMode,
  RemoteCheckResult,
  RepoGraphSummary,
  RepositorySummary,
  ScanResult,
  ScanStats,
  StatusCacheSnapshot,
  WatchedRoot,
} from '@git-monitor/core';

export interface McpSetupInfo {
  configPath: string;
  mcpBinPath: string;
  cliBinPath: string;
  mcpConfigJson: string;
}

export interface DesktopApi {
  getConfig: () => Promise<GitMonitorConfig>;
  updateConfig: (
    patch: Partial<Omit<GitMonitorConfig, 'version'>>,
  ) => Promise<GitMonitorConfig>;
  pickAndAddRoot: () => Promise<{
    canceled: boolean;
    config?: GitMonitorConfig;
    root?: WatchedRoot;
    added?: boolean;
  }>;
  addRoot: (
    dirPath: string,
    options?: { label?: string; maxDepth?: number },
  ) => Promise<{ config: GitMonitorConfig; root: WatchedRoot; added: boolean }>;
  removeRoot: (
    pathOrId: string,
  ) => Promise<{ config: GitMonitorConfig; removed?: WatchedRoot }>;
  pickAndAddExcludedPath: () => Promise<{
    canceled: boolean;
    config?: GitMonitorConfig;
    path?: string;
    added?: boolean;
  }>;
  addExcludedPath: (
    targetPath: string,
  ) => Promise<{ config: GitMonitorConfig; path: string; added: boolean }>;
  removeExcludedPath: (
    targetPath: string,
  ) => Promise<{ config: GitMonitorConfig; removed?: string }>;
  scanAll: () => Promise<ScanResult>;
  getCachedState: () => Promise<StatusCacheSnapshot | null>;
  getRepoDetail: (
    mainPath: string,
    includeFiles?: boolean,
  ) => Promise<RepositorySummary>;
  getRepoGraph: (
    mainPath: string,
    options?: { limit?: number; activeWorktreeOnly?: boolean; worktreePath?: string },
  ) => Promise<RepoGraphSummary>;
  getCommitDetail: (
    mainPath: string,
    oid: string,
    options?: CommitDetailOptions,
  ) => Promise<CommitDetail>;
  checkRemote: (
    mainPath: string,
    mode?: RemoteCheckMode,
  ) => Promise<RemoteCheckResult>;
  checkAllRemotes: (mode?: RemoteCheckMode) => Promise<RemoteCheckResult[]>;
  openInFinder: (targetPath: string) => Promise<void>;
  openInEditor: (targetPath: string) => Promise<void>;
  openInTerminal: (targetPath: string) => Promise<void>;
  copyText: (text: string) => Promise<void>;
  getMcpSetupInfo: () => Promise<McpSetupInfo>;
  onRepoUpdated: (
    listener: (repo: RepositorySummary) => void,
  ) => () => void;
  onRefreshRequested: (listener: () => void) => () => void;
  updateTrayStats: (stats: ScanStats) => Promise<void>;
}
