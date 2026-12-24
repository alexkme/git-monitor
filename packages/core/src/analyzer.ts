import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { stableId } from './config.js';
import { runGit, runWithConcurrency } from './git.js';
import type {
  AnalyzeOptions,
  AttentionReason,
  BranchInfo,
  DirtyFileEntry,
  DirtySummary,
  RemoteBranchDiff,
  RemoteBranchInfo,
  RemoteCheckEntry,
  RemoteCheckMode,
  RemoteCheckResult,
  RemoteInfo,
  RepositorySummary,
  ScanStats,
  StashEntry,
  TagInfo,
  WorktreeInfo,
} from './types.js';

const UNIT_SEP = '\x1f';
const RECORD_SEP = '\x1e';

function safeRealpath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

export function createEmptyDirtySummary(includeFiles = false): DirtySummary {
  return {
    isDirty: false,
    staged: 0,
    unstaged: 0,
    untracked: 0,
    conflicted: 0,
    total: 0,
    ...(includeFiles ? { files: [] } : {}),
  };
}

interface ParsedWorktreeRaw {
  path: string;
  headOid?: string;
  branch?: string;
  detached: boolean;
  bare: boolean;
  locked: boolean;
  lockReason?: string;
  prunable: boolean;
  pruneReason?: string;
}

export function parseWorktreeListPorcelain(output: string): ParsedWorktreeRaw[] {
  const blocks = output
    .trim()
    .split(/\r?\n\r?\n/)
    .filter((b) => b.trim().length > 0);

  const result: ParsedWorktreeRaw[] = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let wtPath = '';
    let headOid: string | undefined;
    let branch: string | undefined;
    let detached = false;
    let bare = false;
    let locked = false;
    let lockReason: string | undefined;
    let prunable = false;
    let pruneReason: string | undefined;

    for (const line of lines) {
      if (line.startsWith('worktree ')) {
        wtPath = line.slice('worktree '.length).trim();
      } else if (line.startsWith('HEAD ')) {
        const oid = line.slice('HEAD '.length).trim();
        if (oid && !/^0+$/.test(oid)) {
          headOid = oid;
        }
      } else if (line.startsWith('branch ')) {
        const ref = line.slice('branch '.length).trim();
        branch = ref.startsWith('refs/heads/')
          ? ref.slice('refs/heads/'.length)
          : ref;
      } else if (line === 'detached') {
        detached = true;
      } else if (line === 'bare') {
        bare = true;
      } else if (line === 'locked' || line.startsWith('locked ')) {
        locked = true;
        const reason = line.slice('locked'.length).trim();
        if (reason) lockReason = reason;
      } else if (line === 'prunable' || line.startsWith('prunable ')) {
        prunable = true;
        const reason = line.slice('prunable'.length).trim();
        if (reason) pruneReason = reason;
      }
    }

    if (wtPath) {
      result.push({
        path: safeRealpath(wtPath),
        headOid,
        branch,
        detached,
        bare,
        locked,
        lockReason,
        prunable,
        pruneReason,
      });
    }
  }
  return result;
}

export interface ParsedStatusV2 {
  oid?: string;
  branch?: string;
  detached: boolean;
  upstream?: string;
  ahead: number;
  behind: number;
  dirty: DirtySummary;
}

export function parseStatusPorcelainV2(
  output: string,
  includeFiles = false,
): ParsedStatusV2 {
  let oid: string | undefined;
  let branch: string | undefined;
  let detached = false;
  let upstream: string | undefined;
  let ahead = 0;
  let behind = 0;

  let staged = 0;
  let unstaged = 0;
  let untracked = 0;
  let conflicted = 0;
  let total = 0;
  const files: DirtyFileEntry[] = [];

  const lines = output.split(/\r?\n/);
  for (const line of lines) {
    if (!line) continue;

    if (line.startsWith('# ')) {
      if (line.startsWith('# branch.oid ')) {
        const val = line.slice('# branch.oid '.length).trim();
        if (val && val !== '(initial)') oid = val;
      } else if (line.startsWith('# branch.head ')) {
        const val = line.slice('# branch.head '.length).trim();
        if (val === '(detached)') {
          detached = true;
        } else if (val) {
          branch = val;
        }
      } else if (line.startsWith('# branch.upstream ')) {
        upstream = line.slice('# branch.upstream '.length).trim() || undefined;
      } else if (line.startsWith('# branch.ab ')) {
        const ab = line.slice('# branch.ab '.length).trim();
        const match = ab.match(/\+(\d+)\s+-(\d+)/);
        if (match) {
          ahead = Number.parseInt(match[1], 10);
          behind = Number.parseInt(match[2], 10);
        }
      }
      continue;
    }

    if (line.startsWith('1 ')) {
      // 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>
      const parts = line.split(' ');
      const xy = parts[1] ?? '..';
      const x = xy[0] ?? '.';
      const y = xy[1] ?? '.';
      const filePath = parts.slice(8).join(' ');
      if (x !== '.') staged++;
      if (y !== '.') unstaged++;
      total++;
      if (includeFiles) {
        files.push({
          path: filePath,
          indexStatus: x,
          worktreeStatus: y,
          category: x !== '.' && y === '.' ? 'staged' : 'unstaged',
        });
      }
    } else if (line.startsWith('2 ')) {
      // 2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\t<origPath>
      const parts = line.split(' ');
      const xy = parts[1] ?? '..';
      const x = xy[0] ?? '.';
      const y = xy[1] ?? '.';
      const rest = parts.slice(9).join(' ');
      const [filePath, origPath] = rest.split('\t');
      if (x !== '.') staged++;
      if (y !== '.') unstaged++;
      total++;
      if (includeFiles) {
        files.push({
          path: filePath ?? rest,
          origPath,
          indexStatus: x,
          worktreeStatus: y,
          category: x !== '.' && y === '.' ? 'staged' : 'unstaged',
        });
      }
    } else if (line.startsWith('u ')) {
      // u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>
      const parts = line.split(' ');
      const xy = parts[1] ?? 'UU';
      const filePath = parts.slice(10).join(' ');
      conflicted++;
      total++;
      if (includeFiles) {
        files.push({
          path: filePath,
          indexStatus: xy[0] ?? 'U',
          worktreeStatus: xy[1] ?? 'U',
          category: 'conflicted',
        });
      }
    } else if (line.startsWith('? ')) {
      const filePath = line.slice(2);
      untracked++;
      total++;
      if (includeFiles) {
        files.push({
          path: filePath,
          indexStatus: '?',
          worktreeStatus: '?',
          category: 'untracked',
        });
      }
    }
  }

  return {
    oid,
    branch,
    detached,
    upstream,
    ahead,
    behind,
    dirty: {
      isDirty: total > 0,
      staged,
      unstaged,
      untracked,
      conflicted,
      total,
      ...(includeFiles ? { files } : {}),
    },
  };
}

function parseUpstreamTrack(track: string): {
  ahead: number;
  behind: number;
  upstreamGone: boolean;
} {
  const aheadMatch = track.match(/ahead (\d+)/);
  const behindMatch = track.match(/behind (\d+)/);
  return {
    ahead: aheadMatch ? Number.parseInt(aheadMatch[1], 10) : 0,
    behind: behindMatch ? Number.parseInt(behindMatch[1], 10) : 0,
    upstreamGone: /\bgone\b/i.test(track),
  };
}

function parseLocalBranches(output: string): BranchInfo[] {
  const records = output.split(RECORD_SEP);
  const branches: BranchInfo[] = [];

  for (const raw of records) {
    const record = raw.replace(/^\r?\n/, '');
    if (!record) continue;
    const fields = record.split(UNIT_SEP);
    if (fields.length < 7) continue;
    const [
      name,
      headOid,
      headMarker,
      upstream,
      track,
      lastCommitDate,
      lastCommitSubject,
      worktreePath,
    ] = fields;
    if (!name) continue;
    const { ahead, behind, upstreamGone } = parseUpstreamTrack(track ?? '');
    branches.push({
      name,
      headOid,
      isCurrent: headMarker.trim() === '*',
      upstream: upstream || undefined,
      ahead,
      behind,
      upstreamGone,
      lastCommitDate: lastCommitDate || undefined,
      lastCommitSubject: lastCommitSubject || undefined,
      worktreePath: worktreePath ? safeRealpath(worktreePath) : undefined,
    });
  }
  return branches;
}

function parseRemoteBranches(output: string): RemoteBranchInfo[] {
  const records = output.split(RECORD_SEP);
  const branches: RemoteBranchInfo[] = [];

  for (const raw of records) {
    const record = raw.replace(/^\r?\n/, '');
    if (!record) continue;
    const fields = record.split(UNIT_SEP);
    if (fields.length < 4) continue;
    const [name, oid, symref, lastCommitDate] = fields;
    if (!name || symref) continue;
    const slashIdx = name.indexOf('/');
    if (slashIdx <= 0) continue;
    const remote = name.slice(0, slashIdx);
    const shortName = name.slice(slashIdx + 1);
    if (shortName === 'HEAD') continue;
    branches.push({
      name,
      remote,
      shortName,
      oid,
      lastCommitDate: lastCommitDate || undefined,
    });
  }
  return branches;
}

function parseTags(output: string, maxTags: number): TagInfo[] {
  const records = output.split(RECORD_SEP);
  const tags: TagInfo[] = [];

  for (const raw of records) {
    const record = raw.replace(/^\r?\n/, '');
    if (!record) continue;
    const fields = record.split(UNIT_SEP);
    if (fields.length < 4) continue;
    const [name, oid, date, subject] = fields;
    if (!name) continue;
    tags.push({
      name,
      oid,
      date: date || undefined,
      subject: subject || undefined,
    });
    if (tags.length >= maxTags) break;
  }
  return tags;
}

function parseStashes(output: string): StashEntry[] {
  const records = output.split(RECORD_SEP);
  const stashes: StashEntry[] = [];

  for (const raw of records) {
    const record = raw.replace(/^\r?\n/, '');
    if (!record) continue;
    const fields = record.split(UNIT_SEP);
    if (fields.length < 4) continue;
    const [ref, oid, date, message] = fields;
    if (!ref) continue;
    const idxMatch = ref.match(/stash@\{(\d+)\}/);
    const branchMatch = message.match(/^(?:WIP on|On)\s+([^:]+):/i);
    stashes.push({
      index: idxMatch ? Number.parseInt(idxMatch[1], 10) : stashes.length,
      ref,
      oid,
      branch: branchMatch ? branchMatch[1] : undefined,
      message,
      date: date || undefined,
    });
  }
  return stashes;
}

function parseRemotes(output: string): RemoteInfo[] {
  const map = new Map<string, RemoteInfo>();
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(\S+)\s+(\S+)\s+\((fetch|push)\)$/);
    if (!match) continue;
    const [, name, url, kind] = match;
    const existing = map.get(name) ?? { name, fetchUrl: '', pushUrl: '' };
    if (kind === 'fetch') existing.fetchUrl = url;
    if (kind === 'push') existing.pushUrl = url;
    map.set(name, existing);
  }
  return Array.from(map.values());
}

export async function analyzeRepository(
  repoPath: string,
  options?: AnalyzeOptions,
): Promise<RepositorySummary> {
  const startedAt = Date.now();
  const includeFiles = options?.includeFiles ?? false;
  const maxTags = options?.maxTags ?? 20;
  const resolvedInput = safeRealpath(repoPath);

  const rev = await runGit(resolvedInput, [
    'rev-parse',
    '--git-common-dir',
    '--is-bare-repository',
  ]);
  if (!rev.ok) {
    throw new Error(
      `Not a valid git repository: ${resolvedInput} (${rev.stderr.trim()})`,
    );
  }
  const revLines = rev.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rawCommonDir = revLines[0];
  const isBare = revLines[1] === 'true';
  const commonGitDir = safeRealpath(
    path.isAbsolute(rawCommonDir)
      ? rawCommonDir
      : path.resolve(resolvedInput, rawCommonDir),
  );

  // Run repo-wide queries in parallel
  const [wtRes, localBrRes, remoteBrRes, tagRes, stashRes, remoteRes] =
    await Promise.all([
      runGit(resolvedInput, ['worktree', 'list', '--porcelain']),
      runGit(resolvedInput, [
        'for-each-ref',
        '--sort=-committerdate',
        `--format=%(refname:short)%1f%(objectname)%1f%(HEAD)%1f%(upstream:short)%1f%(upstream:track)%1f%(committerdate:iso-strict)%1f%(contents:subject)%1f%(worktreepath)%1e`,
        'refs/heads',
      ]),
      runGit(resolvedInput, [
        'for-each-ref',
        '--sort=-committerdate',
        `--format=%(refname:short)%1f%(objectname)%1f%(symref)%1f%(committerdate:iso-strict)%1e`,
        'refs/remotes',
      ]),
      runGit(resolvedInput, [
        'for-each-ref',
        '--sort=-creatordate',
        `--format=%(refname:short)%1f%(objectname)%1f%(creatordate:iso-strict)%1f%(contents:subject)%1e`,
        'refs/tags',
      ]),
      runGit(resolvedInput, [
        'stash',
        'list',
        `--format=%gd%x1f%H%x1f%aI%x1f%gs%x1e`,
      ]),
      runGit(resolvedInput, ['remote', '-v']),
    ]);

  const rawWorktrees = wtRes.ok ? parseWorktreeListPorcelain(wtRes.stdout) : [];
  const mainPath =
    rawWorktrees[0]?.path ??
    (!isBare && path.basename(commonGitDir) === '.git'
      ? safeRealpath(path.dirname(commonGitDir))
      : resolvedInput);

  const branches = localBrRes.ok ? parseLocalBranches(localBrRes.stdout) : [];
  const branchByName = new Map(branches.map((b) => [b.name, b]));
  const remoteBranches = remoteBrRes.ok
    ? parseRemoteBranches(remoteBrRes.stdout)
    : [];
  const tags = tagRes.ok ? parseTags(tagRes.stdout, maxTags) : [];
  const stashes = stashRes.ok ? parseStashes(stashRes.stdout) : [];
  const remotes = remoteRes.ok ? parseRemotes(remoteRes.stdout) : [];

  // Analyze each worktree's status in parallel
  const worktrees: WorktreeInfo[] = await Promise.all(
    rawWorktrees.map(async (raw, index): Promise<WorktreeInfo> => {
      const isMain = index === 0;
      const exists = existsSync(raw.path);
      const branchMeta = raw.branch ? branchByName.get(raw.branch) : undefined;

      if (raw.bare || !exists) {
        return {
          path: raw.path,
          name: path.basename(raw.path),
          isMain,
          branch: raw.branch,
          headOid: raw.headOid,
          detached: raw.detached,
          bare: raw.bare,
          locked: raw.locked,
          lockReason: raw.lockReason,
          prunable: raw.prunable,
          pruneReason: raw.pruneReason,
          missing: !exists,
          dirty: createEmptyDirtySummary(includeFiles),
          upstream: branchMeta?.upstream,
          ahead: branchMeta?.ahead ?? 0,
          behind: branchMeta?.behind ?? 0,
          upstreamGone: branchMeta?.upstreamGone ?? false,
          lastCommitDate: branchMeta?.lastCommitDate,
          lastCommitSubject: branchMeta?.lastCommitSubject,
        };
      }

      const [statusRes, headLogRes] = await Promise.all([
        runGit(raw.path, ['status', '--porcelain=v2', '--branch']),
        !branchMeta
          ? runGit(raw.path, ['log', '-1', '--format=%cI%x1f%s'])
          : Promise.resolve(null),
      ]);

      const parsedStatus = statusRes.ok
        ? parseStatusPorcelainV2(statusRes.stdout, includeFiles)
        : {
            oid: raw.headOid,
            branch: raw.branch,
            detached: raw.detached,
            upstream: undefined,
            ahead: 0,
            behind: 0,
            dirty: createEmptyDirtySummary(includeFiles),
          };

      let lastCommitDate = branchMeta?.lastCommitDate;
      let lastCommitSubject = branchMeta?.lastCommitSubject;
      if (!lastCommitDate && headLogRes?.ok && headLogRes.stdout.trim()) {
        const [dt, subj] = headLogRes.stdout.trim().split(UNIT_SEP);
        lastCommitDate = dt || undefined;
        lastCommitSubject = subj || undefined;
      }

      const resolvedBranch = parsedStatus.branch ?? raw.branch;
      const resolvedBranchMeta = resolvedBranch
        ? branchByName.get(resolvedBranch)
        : branchMeta;

      return {
        path: raw.path,
        name: path.basename(raw.path),
        isMain,
        branch: resolvedBranch,
        headOid: parsedStatus.oid ?? raw.headOid,
        detached: parsedStatus.detached || raw.detached,
        bare: raw.bare,
        locked: raw.locked,
        lockReason: raw.lockReason,
        prunable: raw.prunable,
        pruneReason: raw.pruneReason,
        missing: false,
        dirty: parsedStatus.dirty,
        upstream: parsedStatus.upstream ?? resolvedBranchMeta?.upstream,
        ahead: parsedStatus.ahead || resolvedBranchMeta?.ahead || 0,
        behind: parsedStatus.behind || resolvedBranchMeta?.behind || 0,
        upstreamGone: resolvedBranchMeta?.upstreamGone ?? false,
        lastCommitDate,
        lastCommitSubject,
      };
    }),
  );

  // Determine latest tag + commits since tag on main worktree
  let latestTag: TagInfo | undefined;
  const mainWt = worktrees[0];
  if (tags.length > 0) {
    const descRes = !isBare
      ? await runGit(mainPath, ['describe', '--tags', '--abbrev=0'])
      : { ok: false, stdout: '', stderr: '', exitCode: 1 };

    if (descRes.ok && descRes.stdout.trim()) {
      const nearestName = descRes.stdout.trim();
      const matched =
        tags.find((t) => t.name === nearestName) ?? {
          name: nearestName,
          oid: '',
        };
      const countRes = await runGit(mainPath, [
        'rev-list',
        '--count',
        `${nearestName}..HEAD`,
      ]);
      const commitsSinceTag = countRes.ok
        ? Number.parseInt(countRes.stdout.trim(), 10)
        : undefined;
      latestTag = {
        ...matched,
        commitsSinceTag: Number.isNaN(commitsSinceTag ?? Number.NaN)
          ? undefined
          : commitsSinceTag,
      };
    } else {
      latestTag = { ...tags[0] };
    }
  }

  // Aggregate dirty summary across all worktrees
  const aggregatedDirty: DirtySummary = {
    isDirty: false,
    staged: 0,
    unstaged: 0,
    untracked: 0,
    conflicted: 0,
    total: 0,
    ...(includeFiles ? { files: mainWt?.dirty.files ?? [] } : {}),
  };

  let dirtyWorktreeCount = 0;
  for (const wt of worktrees) {
    if (wt.dirty.isDirty) dirtyWorktreeCount++;
    aggregatedDirty.staged += wt.dirty.staged;
    aggregatedDirty.unstaged += wt.dirty.unstaged;
    aggregatedDirty.untracked += wt.dirty.untracked;
    aggregatedDirty.conflicted += wt.dirty.conflicted;
    aggregatedDirty.total += wt.dirty.total;
  }
  aggregatedDirty.isDirty = aggregatedDirty.total > 0;

  const totalAhead = branches.reduce((acc, b) => acc + b.ahead, 0);
  const totalBehind = branches.reduce((acc, b) => acc + b.behind, 0);
  const anyUpstreamGone =
    branches.some((b) => b.upstreamGone) ||
    worktrees.some((wt) => wt.upstreamGone);

  // Most recent commit across branches/worktrees
  let lastCommitDate = mainWt?.lastCommitDate;
  let lastCommitSubject = mainWt?.lastCommitSubject;
  for (const b of branches) {
    if (
      b.lastCommitDate &&
      (!lastCommitDate || b.lastCommitDate > lastCommitDate)
    ) {
      lastCommitDate = b.lastCommitDate;
      lastCommitSubject = b.lastCommitSubject;
    }
  }

  const attentionReasons: AttentionReason[] = [];
  if (aggregatedDirty.conflicted > 0) attentionReasons.push('conflicted');
  if (aggregatedDirty.isDirty) attentionReasons.push('dirty');
  if (totalAhead > 0 || (mainWt?.ahead ?? 0) > 0) attentionReasons.push('unpushed');
  if (totalBehind > 0 || (mainWt?.behind ?? 0) > 0) attentionReasons.push('behind');
  if (anyUpstreamGone) attentionReasons.push('upstream-gone');
  if (stashes.length > 0) attentionReasons.push('stashed');
  if (worktrees.some((wt) => wt.prunable || wt.missing)) {
    attentionReasons.push('worktree-prunable');
  }
  if (worktrees.some((wt) => wt.locked)) attentionReasons.push('worktree-locked');
  if (worktrees.some((wt) => wt.detached && !wt.bare)) {
    attentionReasons.push('detached-head');
  }

  return {
    id: `repo-${stableId(commonGitDir)}`,
    name: path.basename(mainPath),
    rootId: options?.rootId,
    mainPath,
    commonGitDir,
    isBare,
    currentBranch: mainWt?.branch,
    headOid: mainWt?.headOid,
    detached: mainWt?.detached ?? false,
    remotes,
    worktrees,
    worktreeCount: worktrees.length,
    dirtyWorktreeCount,
    dirty: aggregatedDirty,
    branches,
    remoteBranches,
    stashes,
    latestTag,
    tags,
    upstream: mainWt?.upstream,
    ahead: mainWt?.ahead ?? 0,
    behind: mainWt?.behind ?? 0,
    totalAhead,
    totalBehind,
    upstreamGone: anyUpstreamGone,
    lastCommitDate,
    lastCommitSubject,
    attentionReasons,
    needsAttention: attentionReasons.length > 0,
    scannedAt: new Date().toISOString(),
    scanDurationMs: Date.now() - startedAt,
  };
}

export function computeScanStats(repositories: RepositorySummary[]): ScanStats {
  let totalWorktrees = 0;
  let dirtyCount = 0;
  let unpushedCount = 0;
  let behindCount = 0;
  let stashedCount = 0;
  let conflictedCount = 0;
  let multiWorktreeCount = 0;
  let attentionCount = 0;
  let cleanCount = 0;

  for (const repo of repositories) {
    totalWorktrees += repo.worktreeCount;
    if (repo.dirty.isDirty) dirtyCount++;
    if (repo.dirty.conflicted > 0) conflictedCount++;
    if (repo.totalAhead > 0 || repo.ahead > 0) unpushedCount++;
    if (repo.totalBehind > 0 || repo.behind > 0) behindCount++;
    if (repo.stashes.length > 0) stashedCount++;
    if (repo.worktreeCount > 1) multiWorktreeCount++;
    if (repo.needsAttention) {
      attentionCount++;
    } else {
      cleanCount++;
    }
  }

  return {
    totalRepositories: repositories.length,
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

function parseLsRemoteHeads(output: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [oid, ref] = trimmed.split(/\s+/);
    if (!oid || !ref || !ref.startsWith('refs/heads/')) continue;
    map.set(ref.slice('refs/heads/'.length), oid);
  }
  return map;
}

export async function checkRemoteStatus(
  repoPath: string,
  options?: {
    mode?: RemoteCheckMode;
    timeoutMs?: number;
    includeFiles?: boolean;
  },
): Promise<RemoteCheckResult> {
  const startedAt = Date.now();
  const mode: RemoteCheckMode = options?.mode ?? 'ls-remote';
  const timeoutMs = options?.timeoutMs ?? 20_000;
  const resolved = safeRealpath(repoPath);

  const summaryBefore = await analyzeRepository(resolved, {
    includeFiles: false,
  });

  if (mode === 'fetch') {
    const fetchRes = await runGit(
      summaryBefore.mainPath,
      ['fetch', '--all', '--prune', '--no-tags'],
      { timeoutMs },
    );
    const updatedSummary = await analyzeRepository(summaryBefore.mainPath, {
      includeFiles: options?.includeFiles ?? false,
    });

    const entries: RemoteCheckEntry[] = summaryBefore.remotes.map((remote) => {
      const beforeMap = new Map(
        summaryBefore.remoteBranches
          .filter((b) => b.remote === remote.name)
          .map((b) => [b.shortName, b.oid]),
      );
      const afterMap = new Map(
        updatedSummary.remoteBranches
          .filter((b) => b.remote === remote.name)
          .map((b) => [b.shortName, b.oid]),
      );

      const diffs: RemoteBranchDiff[] = [];
      for (const [branch, afterOid] of afterMap.entries()) {
        const beforeOid = beforeMap.get(branch);
        if (!beforeOid) {
          diffs.push({
            branch,
            remoteRef: `${remote.name}/${branch}`,
            remoteOid: afterOid,
            status: 'remote-only',
          });
        } else if (beforeOid !== afterOid) {
          diffs.push({
            branch,
            remoteRef: `${remote.name}/${branch}`,
            localTrackingOid: beforeOid,
            remoteOid: afterOid,
            status: 'remote-changed',
          });
        }
      }
      for (const [branch, beforeOid] of beforeMap.entries()) {
        if (!afterMap.has(branch)) {
          diffs.push({
            branch,
            remoteRef: `${remote.name}/${branch}`,
            localTrackingOid: beforeOid,
            status: 'remote-gone',
          });
        }
      }

      return {
        remote: remote.name,
        url: remote.fetchUrl || remote.pushUrl,
        reachable: fetchRes.ok,
        error: fetchRes.ok ? undefined : fetchRes.stderr.trim(),
        hasChanges: diffs.length > 0,
        diffs,
      };
    });

    return {
      repoId: updatedSummary.id,
      mainPath: updatedSummary.mainPath,
      mode,
      checkedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      hasRemoteUpdates:
        entries.some((e) => e.hasChanges) || updatedSummary.totalBehind > 0,
      entries,
      updatedSummary,
    };
  }

  // Default read-only mode: git ls-remote --heads <remote> (zero .git mutations)
  const entries = await runWithConcurrency(
    summaryBefore.remotes,
    4,
    async (remote): Promise<RemoteCheckEntry> => {
      const localMap = new Map(
        summaryBefore.remoteBranches
          .filter((b) => b.remote === remote.name)
          .map((b) => [b.shortName, b.oid]),
      );

      const lsRes = await runGit(
        summaryBefore.mainPath,
        ['ls-remote', '--heads', remote.name],
        { timeoutMs },
      );

      if (!lsRes.ok) {
        return {
          remote: remote.name,
          url: remote.fetchUrl || remote.pushUrl,
          reachable: false,
          error: lsRes.stderr.trim() || 'ls-remote failed',
          hasChanges: false,
          diffs: [],
        };
      }

      const remoteMap = parseLsRemoteHeads(lsRes.stdout);
      const diffs: RemoteBranchDiff[] = [];

      for (const [branch, remoteOid] of remoteMap.entries()) {
        const localOid = localMap.get(branch);
        if (!localOid) {
          diffs.push({
            branch,
            remoteRef: `${remote.name}/${branch}`,
            remoteOid,
            status: 'remote-only',
          });
        } else if (localOid !== remoteOid) {
          diffs.push({
            branch,
            remoteRef: `${remote.name}/${branch}`,
            localTrackingOid: localOid,
            remoteOid,
            status: 'remote-changed',
          });
        }
      }

      for (const [branch, localOid] of localMap.entries()) {
        if (!remoteMap.has(branch)) {
          diffs.push({
            branch,
            remoteRef: `${remote.name}/${branch}`,
            localTrackingOid: localOid,
            status: 'remote-gone',
          });
        }
      }

      return {
        remote: remote.name,
        url: remote.fetchUrl || remote.pushUrl,
        reachable: true,
        hasChanges: diffs.length > 0,
        diffs,
      };
    },
  );

  return {
    repoId: summaryBefore.id,
    mainPath: summaryBefore.mainPath,
    mode,
    checkedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    hasRemoteUpdates: entries.some((e) => e.hasChanges),
    entries,
  };
}
