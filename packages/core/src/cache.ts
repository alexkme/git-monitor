import fs from 'node:fs';
import path from 'node:path';
import { computeScanStats } from './analyzer.js';
import { expandHomePath, getConfigPath, normalizeDirPath } from './config.js';
import type {
  GitMonitorConfig,
  RemoteCheckResult,
  RepositorySummary,
  StatusCacheSnapshot,
} from './types.js';

export const STATUS_CACHE_VERSION = 1;

export function getCachePath(overridePath?: string): string {
  if (overridePath) {
    return expandHomePath(overridePath);
  }
  const envPath = process.env.GIT_MONITOR_CACHE;
  if (envPath && envPath.trim().length > 0) {
    return expandHomePath(envPath.trim());
  }
  return path.join(path.dirname(getConfigPath()), 'cache.json');
}

export function loadStatusCache(
  cachePath?: string,
): StatusCacheSnapshot | null {
  const target = getCachePath(cachePath);
  if (!fs.existsSync(target)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(target, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StatusCacheSnapshot> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.version !== STATUS_CACHE_VERSION ||
      !Array.isArray(parsed.repositories)
    ) {
      return null;
    }
    const repositories = parsed.repositories;
    const remoteChecks =
      parsed.remoteChecks && typeof parsed.remoteChecks === 'object'
        ? parsed.remoteChecks
        : {};
    return {
      version: STATUS_CACHE_VERSION,
      savedAt:
        typeof parsed.savedAt === 'string'
          ? parsed.savedAt
          : new Date().toISOString(),
      scannedAt:
        typeof parsed.scannedAt === 'string' ? parsed.scannedAt : undefined,
      repositories,
      stats: computeScanStats(repositories),
      remoteChecks,
    };
  } catch {
    return null;
  }
}

export function saveStatusCache(
  input: {
    scannedAt?: string;
    repositories: RepositorySummary[];
    remoteChecks?: Record<string, RemoteCheckResult>;
  },
  cachePath?: string,
): StatusCacheSnapshot {
  const snapshot: StatusCacheSnapshot = {
    version: STATUS_CACHE_VERSION,
    savedAt: new Date().toISOString(),
    scannedAt: input.scannedAt,
    repositories: input.repositories,
    stats: computeScanStats(input.repositories),
    remoteChecks: input.remoteChecks ?? {},
  };
  const target = getCachePath(cachePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tempFile = `${target}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(snapshot), 'utf8');
  fs.renameSync(tempFile, target);
  return snapshot;
}

export function clearStatusCache(cachePath?: string): void {
  const target = getCachePath(cachePath);
  try {
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  } catch {
    // ignore cleanup errors
  }
}

function isExcludedByConfig(
  repoPath: string,
  normalizedExcluded: string[],
): boolean {
  if (normalizedExcluded.length === 0) return false;
  const normalizedRepo = normalizeDirPath(repoPath);
  return normalizedExcluded.some(
    (excluded) =>
      normalizedRepo === excluded ||
      normalizedRepo.startsWith(`${excluded}${path.sep}`),
  );
}

export function filterStatusCacheForConfig(
  snapshot: StatusCacheSnapshot,
  config: GitMonitorConfig,
): StatusCacheSnapshot {
  const activeRootIds = new Set(
    config.roots.filter((r) => r.enabled).map((r) => r.id),
  );
  const normalizedExcluded = config.excludedPaths.map((p) =>
    normalizeDirPath(p),
  );

  const repositories = snapshot.repositories.filter((repo) => {
    if (activeRootIds.size === 0) return false;
    if (repo.rootId && !activeRootIds.has(repo.rootId)) return false;
    if (isExcludedByConfig(repo.mainPath, normalizedExcluded)) return false;
    return true;
  });

  const validIds = new Set(repositories.map((r) => r.id));
  const remoteChecks: Record<string, RemoteCheckResult> = {};
  for (const [id, result] of Object.entries(snapshot.remoteChecks)) {
    if (validIds.has(id)) {
      remoteChecks[id] = result;
    }
  }

  return {
    ...snapshot,
    repositories,
    stats: computeScanStats(repositories),
    remoteChecks,
  };
}

export function upsertCachedRepository(
  snapshot: StatusCacheSnapshot | null,
  repo: RepositorySummary,
): StatusCacheSnapshot {
  const prevRepos = snapshot?.repositories ?? [];
  const exists = prevRepos.some((r) => r.id === repo.id);
  const repositories = exists
    ? prevRepos.map((r) => (r.id === repo.id ? repo : r))
    : [repo, ...prevRepos];

  return {
    version: STATUS_CACHE_VERSION,
    savedAt: new Date().toISOString(),
    scannedAt: repo.scannedAt ?? snapshot?.scannedAt,
    repositories,
    stats: computeScanStats(repositories),
    remoteChecks: snapshot?.remoteChecks ?? {},
  };
}

export function mergeCachedRemoteChecks(
  snapshot: StatusCacheSnapshot | null,
  results: RemoteCheckResult[],
): StatusCacheSnapshot {
  const remoteChecks: Record<string, RemoteCheckResult> = {
    ...(snapshot?.remoteChecks ?? {}),
  };
  let repositories = snapshot?.repositories ?? [];

  for (const item of results) {
    remoteChecks[item.repoId] = item;
    if (item.updatedSummary) {
      const updated = item.updatedSummary;
      repositories = repositories.map((r) =>
        r.id === updated.id ? updated : r,
      );
    }
  }

  return {
    version: STATUS_CACHE_VERSION,
    savedAt: new Date().toISOString(),
    scannedAt: snapshot?.scannedAt,
    repositories,
    stats: computeScanStats(repositories),
    remoteChecks,
  };
}
