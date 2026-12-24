import type {
  RemoteCheckResult,
  RepositorySummary,
  ScanStats,
} from '@git-monitor/core';

export type SmartView =
  | 'all'
  | 'attention'
  | 'multi-worktree'
  | 'stashed'
  | 'clean';

export type StatusFilter =
  | 'all'
  | 'dirty'
  | 'unpushed'
  | 'behind'
  | 'stashed'
  | 'conflicted';

export type SortKey = 'attention' | 'recent' | 'name';

export function formatRelativeTime(isoDate?: string): string {
  if (!isoDate) return '-';
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return '-';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '방금 전';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}분 전`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}시간 전`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}일 전`;
  const diffMon = Math.floor(diffDay / 30);
  if (diffMon < 12) return `${diffMon}개월 전`;
  return `${Math.floor(diffMon / 12)}년 전`;
}

export function formatClock(isoDate?: string): string {
  if (!isoDate) return '-';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function shortenPath(fullPath: string): string {
  return fullPath.replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~');
}

export function computeClientStats(repos: RepositorySummary[]): ScanStats {
  let totalWorktrees = 0;
  let dirtyCount = 0;
  let unpushedCount = 0;
  let behindCount = 0;
  let stashedCount = 0;
  let conflictedCount = 0;
  let multiWorktreeCount = 0;
  let attentionCount = 0;
  let cleanCount = 0;

  for (const r of repos) {
    totalWorktrees += r.worktreeCount;
    if (r.dirty.isDirty) dirtyCount++;
    if (r.dirty.conflicted > 0) conflictedCount++;
    if (r.totalAhead > 0 || r.ahead > 0) unpushedCount++;
    if (r.totalBehind > 0 || r.behind > 0) behindCount++;
    if (r.stashes.length > 0) stashedCount++;
    if (r.worktreeCount > 1) multiWorktreeCount++;
    if (r.needsAttention) attentionCount++;
    else cleanCount++;
  }

  return {
    totalRepositories: repos.length,
    totalWorktrees,
    dirtyCount,
    unpushedCount,
    behindCount,
    stashedCount,
    conflictedCount,
    multiWorktreeCount,
    attentionCount,
    cleanCount,
  };
}

export function filterAndSortRepos(
  repos: RepositorySummary[],
  opts: {
    selectedRootId: string | null;
    smartView: SmartView;
    statusFilter: StatusFilter;
    query: string;
    sortKey: SortKey;
    remoteChecks: Record<string, RemoteCheckResult>;
  },
): RepositorySummary[] {
  const q = opts.query.trim().toLowerCase();

  const filtered = repos.filter((repo) => {
    if (opts.selectedRootId && repo.rootId !== opts.selectedRootId) {
      return false;
    }

    if (opts.smartView === 'attention' && !repo.needsAttention) return false;
    if (opts.smartView === 'multi-worktree' && repo.worktreeCount <= 1) {
      return false;
    }
    if (opts.smartView === 'stashed' && repo.stashes.length === 0) return false;
    if (opts.smartView === 'clean' && repo.needsAttention) return false;

    const remoteCheck = opts.remoteChecks[repo.id];
    if (opts.statusFilter === 'dirty' && !repo.dirty.isDirty) return false;
    if (
      opts.statusFilter === 'unpushed' &&
      !(repo.totalAhead > 0 || repo.ahead > 0)
    ) {
      return false;
    }
    if (
      opts.statusFilter === 'behind' &&
      !(
        repo.totalBehind > 0 ||
        repo.behind > 0 ||
        remoteCheck?.hasRemoteUpdates
      )
    ) {
      return false;
    }
    if (opts.statusFilter === 'stashed' && repo.stashes.length === 0) {
      return false;
    }
    if (opts.statusFilter === 'conflicted' && repo.dirty.conflicted === 0) {
      return false;
    }

    if (q) {
      const haystacks = [
        repo.name,
        repo.mainPath,
        repo.currentBranch ?? '',
        repo.latestTag?.name ?? '',
        ...repo.branches.map((b) => b.name),
        ...repo.worktrees.map((w) => `${w.name} ${w.path} ${w.branch ?? ''}`),
      ];
      if (!haystacks.some((h) => h.toLowerCase().includes(q))) {
        return false;
      }
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (opts.sortKey === 'name') {
      return a.name.localeCompare(b.name);
    }
    if (opts.sortKey === 'recent') {
      const da = a.lastCommitDate ?? '';
      const db = b.lastCommitDate ?? '';
      if (da !== db) return db.localeCompare(da);
      return a.name.localeCompare(b.name);
    }
    // Default: attention priority
    const score = (r: RepositorySummary) => {
      let s = 0;
      if (r.dirty.conflicted > 0) s += 100;
      if (r.dirty.isDirty) s += 40;
      if (r.totalAhead > 0) s += 25;
      if (r.totalBehind > 0 || opts.remoteChecks[r.id]?.hasRemoteUpdates) s += 20;
      if (r.upstreamGone) s += 15;
      if (r.stashes.length > 0) s += 10;
      if (r.worktrees.some((w) => w.prunable || w.missing)) s += 10;
      return s;
    };
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    const da = a.lastCommitDate ?? '';
    const db = b.lastCommitDate ?? '';
    if (da !== db) return db.localeCompare(da);
    return a.name.localeCompare(b.name);
  });

  return sorted;
}
