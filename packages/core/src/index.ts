import {
  analyzeRepository,
  checkRemoteStatus,
  computeScanStats,
  createEmptyDirtySummary,
  parseStatusPorcelainV2,
  parseWorktreeListPorcelain,
} from './analyzer.js';
import {
  STATUS_CACHE_VERSION,
  clearStatusCache,
  filterStatusCacheForConfig,
  getCachePath,
  loadStatusCache,
  mergeCachedRemoteChecks,
  saveStatusCache,
  upsertCachedRepository,
} from './cache.js';
import {
  DEFAULT_IGNORE_DIRS,
  addExcludedPath,
  addWatchedRoot,
  expandHomePath,
  getConfigPath,
  getDefaultConfig,
  loadConfig,
  normalizeDirPath,
  removeExcludedPath,
  removeWatchedRoot,
  saveConfig,
  stableId,
  updateConfig,
} from './config.js';
import { runGit, runWithConcurrency } from './git.js';
import {
  buildRepoGraph,
  buildWorktreeTopology,
  condenseGraph,
  getCommitDetail,
} from './graph.js';
import { discoverRepositories } from './scanner.js';
import type {
  GitMonitorConfig,
  RepositorySummary,
  ScanError,
  ScanOptions,
  ScanResult,
} from './types.js';

export * from './types.js';
export {
  DEFAULT_IGNORE_DIRS,
  STATUS_CACHE_VERSION,
  addExcludedPath,
  addWatchedRoot,
  analyzeRepository,
  buildRepoGraph,
  buildWorktreeTopology,
  checkRemoteStatus,
  clearStatusCache,
  computeScanStats,
  condenseGraph,
  createEmptyDirtySummary,
  discoverRepositories,
  expandHomePath,
  filterStatusCacheForConfig,
  getCachePath,
  getCommitDetail,
  getConfigPath,
  getDefaultConfig,
  loadConfig,
  loadStatusCache,
  mergeCachedRemoteChecks,
  normalizeDirPath,
  parseStatusPorcelainV2,
  parseWorktreeListPorcelain,
  removeExcludedPath,
  removeWatchedRoot,
  runGit,
  runWithConcurrency,
  saveConfig,
  saveStatusCache,
  stableId,
  updateConfig,
  upsertCachedRepository,
};

export async function scanAll(
  configInput?: GitMonitorConfig,
  options?: ScanOptions,
): Promise<ScanResult> {
  const startedAt = Date.now();
  const config = configInput ?? loadConfig();
  const roots = options?.roots ?? config.roots;
  const ignoreDirs = options?.ignoreDirs ?? config.ignoreDirs;
  const excludedPaths = options?.excludedPaths ?? config.excludedPaths;
  const defaultMaxDepth = options?.defaultMaxDepth ?? config.defaultMaxDepth;
  const concurrency = options?.concurrency ?? config.concurrency;

  const { repos: discovered, errors: discoverErrors } =
    await discoverRepositories(roots, {
      ignoreDirs,
      excludedPaths,
      defaultMaxDepth,
      concurrency,
    });

  const errors: ScanError[] = [...discoverErrors];
  const analyzed = await runWithConcurrency(
    discovered,
    concurrency,
    async (repo): Promise<RepositorySummary | null> => {
      try {
        return await analyzeRepository(repo.mainPath, {
          includeFiles: options?.includeFiles ?? false,
          maxTags: options?.maxTags ?? 20,
          rootId: repo.rootId,
        });
      } catch (err: unknown) {
        errors.push({
          path: repo.mainPath,
          message: err instanceof Error ? err.message : String(err),
        });
        return null;
      }
    },
  );

  const repositories = analyzed
    .filter((r): r is RepositorySummary => r !== null)
    .sort((a, b) => {
      if (a.needsAttention !== b.needsAttention) {
        return a.needsAttention ? -1 : 1;
      }
      const dateA = a.lastCommitDate ?? '';
      const dateB = b.lastCommitDate ?? '';
      if (dateA !== dateB) {
        return dateB.localeCompare(dateA);
      }
      return a.name.localeCompare(b.name);
    });

  return {
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    roots,
    repositories,
    stats: computeScanStats(repositories),
    errors,
  };
}
