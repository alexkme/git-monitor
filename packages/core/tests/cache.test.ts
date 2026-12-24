import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearStatusCache,
  createEmptyDirtySummary,
  filterStatusCacheForConfig,
  getDefaultConfig,
  loadStatusCache,
  mergeCachedRemoteChecks,
  saveStatusCache,
  upsertCachedRepository,
  type GitMonitorConfig,
  type RemoteCheckResult,
  type RepositorySummary,
} from '../src/index.js';

const tempDirs: string[] = [];

function createTempCacheFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-monitor-cache-'));
  tempDirs.push(dir);
  return path.join(dir, 'cache.json');
}

function makeRepo(overrides: Partial<RepositorySummary> = {}): RepositorySummary {
  const id = overrides.id ?? 'repo-1';
  const mainPath = overrides.mainPath ?? '/tmp/projects/app-a';
  return {
    id,
    name: overrides.name ?? 'app-a',
    rootId: overrides.rootId ?? 'root-1',
    mainPath,
    commonGitDir: `${mainPath}/.git`,
    isBare: false,
    currentBranch: 'main',
    headOid: 'abc1234',
    detached: false,
    remotes: [],
    worktrees: [],
    worktreeCount: 1,
    dirtyWorktreeCount: 0,
    dirty: createEmptyDirtySummary(),
    branches: [],
    remoteBranches: [],
    stashes: [],
    tags: [],
    ahead: 0,
    behind: 0,
    totalAhead: 0,
    totalBehind: 0,
    upstreamGone: false,
    attentionReasons: [],
    needsAttention: false,
    scannedAt: '2026-12-21T00:00:00.000Z',
    scanDurationMs: 12,
    ...overrides,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('status cache', () => {
  it('saves, loads, and clears status cache atomically', () => {
    const cacheFile = createTempCacheFile();
    expect(loadStatusCache(cacheFile)).toBeNull();

    const repo = makeRepo({
      dirty: {
        isDirty: true,
        staged: 1,
        unstaged: 0,
        untracked: 0,
        conflicted: 0,
        total: 1,
      },
      needsAttention: true,
      attentionReasons: ['dirty'],
    });

    const saved = saveStatusCache(
      {
        scannedAt: '2026-12-21T01:00:00.000Z',
        repositories: [repo],
      },
      cacheFile,
    );
    expect(saved.stats.dirtyCount).toBe(1);

    const loaded = loadStatusCache(cacheFile);
    expect(loaded).not.toBeNull();
    expect(loaded?.repositories).toHaveLength(1);
    expect(loaded?.repositories[0].id).toBe('repo-1');
    expect(loaded?.stats.dirtyCount).toBe(1);

    clearStatusCache(cacheFile);
    expect(loadStatusCache(cacheFile)).toBeNull();
  });

  it('returns null safely when cache file is corrupted or has wrong version', () => {
    const cacheFile = createTempCacheFile();
    fs.writeFileSync(cacheFile, '{invalid-json', 'utf8');
    expect(loadStatusCache(cacheFile)).toBeNull();

    fs.writeFileSync(
      cacheFile,
      JSON.stringify({ version: 999, repositories: [] }),
      'utf8',
    );
    expect(loadStatusCache(cacheFile)).toBeNull();
  });

  it('filters cached repos and remote checks against excluded paths and removed roots', () => {
    const repoA = makeRepo({
      id: 'repo-a',
      name: 'app-a',
      rootId: 'root-1',
      mainPath: '/tmp/ws/app-a',
    });
    const repoB = makeRepo({
      id: 'repo-b',
      name: 'app-b',
      rootId: 'root-1',
      mainPath: '/tmp/ws/ignored/app-b',
    });
    const repoC = makeRepo({
      id: 'repo-c',
      name: 'app-c',
      rootId: 'root-removed',
      mainPath: '/tmp/other/app-c',
    });

    const remoteCheckA: RemoteCheckResult = {
      repoId: 'repo-a',
      mainPath: repoA.mainPath,
      mode: 'ls-remote',
      checkedAt: '2026-12-21T01:00:00.000Z',
      durationMs: 20,
      hasRemoteUpdates: true,
      entries: [],
    };
    const remoteCheckB: RemoteCheckResult = {
      ...remoteCheckA,
      repoId: 'repo-b',
      mainPath: repoB.mainPath,
    };

    const cacheFile = createTempCacheFile();
    const snapshot = saveStatusCache(
      {
        repositories: [repoA, repoB, repoC],
        remoteChecks: { 'repo-a': remoteCheckA, 'repo-b': remoteCheckB },
      },
      cacheFile,
    );

    const config: GitMonitorConfig = {
      ...getDefaultConfig(),
      roots: [{ id: 'root-1', path: '/tmp/ws', enabled: true }],
      excludedPaths: ['/tmp/ws/ignored'],
    };

    const filtered = filterStatusCacheForConfig(snapshot, config);
    expect(filtered.repositories.map((r) => r.id)).toEqual(['repo-a']);
    expect(Object.keys(filtered.remoteChecks)).toEqual(['repo-a']);
    expect(filtered.stats.totalRepositories).toBe(1);
  });

  it('upserts individual repositories and merges remote check results', () => {
    const repo1 = makeRepo({ id: 'repo-1', totalAhead: 0 });
    const afterUpsert = upsertCachedRepository(null, repo1);
    expect(afterUpsert.repositories).toHaveLength(1);

    const updatedRepo = makeRepo({
      id: 'repo-1',
      totalAhead: 2,
      needsAttention: true,
      attentionReasons: ['unpushed'],
    });
    const merged = mergeCachedRemoteChecks(afterUpsert, [
      {
        repoId: 'repo-1',
        mainPath: repo1.mainPath,
        mode: 'fetch',
        checkedAt: '2026-12-21T02:00:00.000Z',
        durationMs: 30,
        hasRemoteUpdates: false,
        entries: [],
        updatedSummary: updatedRepo,
      },
    ]);

    expect(merged.repositories[0].totalAhead).toBe(2);
    expect(merged.stats.unpushedCount).toBe(1);
    expect(merged.remoteChecks['repo-1']?.mode).toBe('fetch');
  });
});
