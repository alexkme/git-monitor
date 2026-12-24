import { describe, expect, it } from 'vitest';
import type { RepositorySummary } from '@git-monitor/core';
import {
  computeClientStats,
  filterAndSortRepos,
} from '../src/renderer/src/utils/format.js';

function makeRepo(overrides: Partial<RepositorySummary>): RepositorySummary {
  return {
    id: 'repo-1',
    name: 'alpha',
    mainPath: '/tmp/alpha',
    commonGitDir: '/tmp/alpha/.git',
    isBare: false,
    currentBranch: 'main',
    detached: false,
    remotes: [],
    worktrees: [],
    worktreeCount: 1,
    dirtyWorktreeCount: 0,
    dirty: {
      isDirty: false,
      staged: 0,
      unstaged: 0,
      untracked: 0,
      conflicted: 0,
      total: 0,
    },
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
    scannedAt: new Date().toISOString(),
    scanDurationMs: 10,
    ...overrides,
  };
}

describe('@git-monitor/desktop UI helpers', () => {
  it('computes stats and prioritizes attention repositories', () => {
    const clean = makeRepo({ id: 'r1', name: 'clean-app' });
    const dirty = makeRepo({
      id: 'r2',
      name: 'dirty-app',
      worktreeCount: 2,
      dirtyWorktreeCount: 1,
      dirty: {
        isDirty: true,
        staged: 1,
        unstaged: 1,
        untracked: 0,
        conflicted: 0,
        total: 2,
      },
      attentionReasons: ['dirty'],
      needsAttention: true,
    });
    const conflicted = makeRepo({
      id: 'r3',
      name: 'conflict-app',
      dirty: {
        isDirty: true,
        staged: 0,
        unstaged: 0,
        untracked: 0,
        conflicted: 1,
        total: 1,
      },
      attentionReasons: ['conflicted', 'dirty'],
      needsAttention: true,
    });

    const stats = computeClientStats([clean, dirty, conflicted]);
    expect(stats.totalRepositories).toBe(3);
    expect(stats.dirtyCount).toBe(2);
    expect(stats.conflictedCount).toBe(1);
    expect(stats.multiWorktreeCount).toBe(1);
    expect(stats.cleanCount).toBe(1);

    const sorted = filterAndSortRepos([clean, dirty, conflicted], {
      selectedRootId: null,
      smartView: 'all',
      statusFilter: 'all',
      query: '',
      sortKey: 'attention',
      remoteChecks: {},
    });
    expect(sorted.map((r) => r.name)).toEqual([
      'conflict-app',
      'dirty-app',
      'clean-app',
    ]);

    const multiOnly = filterAndSortRepos([clean, dirty, conflicted], {
      selectedRootId: null,
      smartView: 'multi-worktree',
      statusFilter: 'all',
      query: '',
      sortKey: 'name',
      remoteChecks: {},
    });
    expect(multiOnly.map((r) => r.name)).toEqual(['dirty-app']);
  });
});
