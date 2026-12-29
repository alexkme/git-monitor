import { realpathSync } from 'node:fs';
import path from 'node:path';
import { analyzeRepository } from './analyzer.js';
import { stableId } from './config.js';
import { runGit } from './git.js';
import type {
  CommitDetail,
  CommitDetailOptions,
  CommitFileChange,
  CondensedCommitSpan,
  CondensedGraphSummary,
  GraphCommitNode,
  GraphEdge,
  GraphOptions,
  GraphWorktreeRef,
  RepoGraphSummary,
  WorktreeInfo,
  WorktreeTopologyEntry,
  WorktreeTopologySummary,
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

interface RefIndex {
  localBranches: Map<string, string[]>;
  remoteBranches: Map<string, string[]>;
  tags: Map<string, string[]>;
}

function pushMapArray(
  map: Map<string, string[]>,
  key: string,
  value: string,
): void {
  const existing = map.get(key);
  if (existing) {
    existing.push(value);
  } else {
    map.set(key, [value]);
  }
}

async function buildRefIndex(repoPath: string): Promise<RefIndex> {
  const localBranches = new Map<string, string[]>();
  const remoteBranches = new Map<string, string[]>();
  const tags = new Map<string, string[]>();

  const res = await runGit(repoPath, [
    'for-each-ref',
    `--format=%(refname)%1f%(refname:short)%1f%(objectname)%1f%(*objectname)%1f%(symref)%1e`,
    'refs/heads',
    'refs/remotes',
    'refs/tags',
  ]);
  if (!res.ok) {
    return { localBranches, remoteBranches, tags };
  }

  for (const raw of res.stdout.split(RECORD_SEP)) {
    const record = raw.replace(/^\r?\n/, '');
    if (!record) continue;
    const [fullRef, shortName, oid, peeledOid, symref] = record.split(UNIT_SEP);
    if (!fullRef || !shortName || symref) continue;
    const commitOid = peeledOid || oid;
    if (!commitOid) continue;

    if (fullRef.startsWith('refs/heads/')) {
      pushMapArray(localBranches, commitOid, shortName);
    } else if (fullRef.startsWith('refs/remotes/')) {
      if (!shortName.endsWith('/HEAD')) {
        pushMapArray(remoteBranches, commitOid, shortName);
      }
    } else if (fullRef.startsWith('refs/tags/')) {
      pushMapArray(tags, commitOid, shortName);
    }
  }

  return { localBranches, remoteBranches, tags };
}

interface RawLogCommit {
  oid: string;
  shortOid: string;
  parents: string[];
  subject: string;
  authorName: string;
  authorDate: string;
}

function parseLogCommits(output: string): RawLogCommit[] {
  const commits: RawLogCommit[] = [];
  for (const raw of output.split(RECORD_SEP)) {
    const record = raw.replace(/^\r?\n/, '');
    if (!record) continue;
    const fields = record.split(UNIT_SEP);
    if (fields.length < 6) continue;
    const [oid, shortOid, parentsRaw, subject, authorName, authorDate] = fields;
    if (!oid) continue;
    commits.push({
      oid,
      shortOid,
      parents: parentsRaw ? parentsRaw.trim().split(/\s+/).filter(Boolean) : [],
      subject,
      authorName,
      authorDate,
    });
  }
  return commits;
}

function allocateLane(
  activeLanes: Array<string | null>,
  targetOid: string,
): number {
  const existing = activeLanes.indexOf(targetOid);
  if (existing !== -1) return existing;
  const emptyIdx = activeLanes.indexOf(null);
  if (emptyIdx !== -1) {
    activeLanes[emptyIdx] = targetOid;
    return emptyIdx;
  }
  activeLanes.push(targetOid);
  return activeLanes.length - 1;
}

function trimTrailingNulls(arr: Array<string | null>): void {
  while (arr.length > 0 && arr[arr.length - 1] === null) {
    arr.pop();
  }
}

export async function buildWorktreeTopology(
  repoPath: string,
  options?: {
    worktrees?: WorktreeInfo[];
    mainPath?: string;
    repoId?: string;
  },
): Promise<WorktreeTopologySummary> {
  const resolved = safeRealpath(repoPath);
  const summary = options?.worktrees
    ? null
    : await analyzeRepository(resolved, { includeFiles: false });

  const worktrees = options?.worktrees ?? summary?.worktrees ?? [];
  const mainWt = worktrees.find((w) => w.isMain) ?? worktrees[0];
  const mainPath = options?.mainPath ?? summary?.mainPath ?? mainWt?.path ?? resolved;
  const repoId = options?.repoId ?? summary?.id ?? `repo-${stableId(mainPath)}`;
  const mainHeadOid = mainWt?.headOid;

  const subjectCache = new Map<string, string | undefined>();
  const getSubject = async (oid: string): Promise<string | undefined> => {
    if (subjectCache.has(oid)) return subjectCache.get(oid);
    const res = await runGit(mainPath, [
      'show',
      '--no-patch',
      '--format=%s',
      oid,
    ]);
    const subj = res.ok ? res.stdout.trim() || undefined : undefined;
    subjectCache.set(oid, subj);
    return subj;
  };

  const entries: WorktreeTopologyEntry[] = await Promise.all(
    worktrees.map(async (wt): Promise<WorktreeTopologyEntry> => {
      const base: WorktreeTopologyEntry = {
        path: wt.path,
        name: wt.name,
        isMain: wt.isMain,
        branch: wt.branch,
        headOid: wt.headOid,
        shortHeadOid: wt.headOid?.slice(0, 7),
        detached: wt.detached,
        dirty: wt.dirty,
        ahead: wt.ahead,
        behind: wt.behind,
        upstream: wt.upstream,
        upstreamGone: wt.upstreamGone,
        locked: wt.locked,
        prunable: wt.prunable,
        missing: wt.missing,
        lastCommitDate: wt.lastCommitDate,
        lastCommitSubject: wt.lastCommitSubject,
        aheadOfMain: 0,
        behindMain: 0,
      };

      if (!mainHeadOid || !wt.headOid) {
        return base;
      }

      if (wt.isMain || wt.headOid === mainHeadOid) {
        return {
          ...base,
          mergeBaseOid: mainHeadOid,
          mergeBaseShortOid: mainHeadOid.slice(0, 7),
          mergeBaseSubject: wt.lastCommitSubject,
          aheadOfMain: 0,
          behindMain: 0,
        };
      }

      const [mbRes, revRes] = await Promise.all([
        runGit(mainPath, ['merge-base', mainHeadOid, wt.headOid]),
        runGit(mainPath, [
          'rev-list',
          '--left-right',
          '--count',
          `${mainHeadOid}...${wt.headOid}`,
        ]),
      ]);

      const mergeBaseOid = mbRes.ok ? mbRes.stdout.trim() || undefined : undefined;
      let behindMain = 0;
      let aheadOfMain = 0;
      if (revRes.ok) {
        const parts = revRes.stdout.trim().split(/\s+/);
        if (parts.length >= 2) {
          behindMain = Number.parseInt(parts[0], 10) || 0;
          aheadOfMain = Number.parseInt(parts[1], 10) || 0;
        }
      }

      const mergeBaseSubject = mergeBaseOid
        ? await getSubject(mergeBaseOid)
        : undefined;

      return {
        ...base,
        mergeBaseOid,
        mergeBaseShortOid: mergeBaseOid?.slice(0, 7),
        mergeBaseSubject,
        aheadOfMain,
        behindMain,
      };
    }),
  );

  return {
    repoId,
    mainPath,
    mainBranch: mainWt?.branch,
    mainHeadOid,
    worktrees: entries,
  };
}

export async function buildRepoGraph(
  repoPath: string,
  options?: GraphOptions,
): Promise<RepoGraphSummary> {
  const limit = Math.max(1, Math.min(options?.limit ?? 200, 2000));
  const activeWorktreeOnly = options?.activeWorktreeOnly ?? false;
  const resolved = safeRealpath(repoPath);

  const summary = options?.worktrees
    ? null
    : await analyzeRepository(resolved, { includeFiles: false });

  const worktrees = options?.worktrees ?? summary?.worktrees ?? [];
  const mainPath = summary?.mainPath ?? worktrees[0]?.path ?? resolved;
  const repoId = summary?.id ?? `repo-${stableId(mainPath)}`;

  const normalizedRequestedWt = options?.worktreePath
    ? safeRealpath(options.worktreePath)
    : undefined;
  const targetWorktree = normalizedRequestedWt
    ? worktrees.find(
        (wt) =>
          wt.path === options?.worktreePath ||
          safeRealpath(wt.path) === normalizedRequestedWt,
      )
    : undefined;
  const scopedWorktrees = targetWorktree ? [targetWorktree] : worktrees;

  const worktreesByOid = new Map<string, GraphWorktreeRef[]>();
  for (const wt of scopedWorktrees) {
    if (!wt.headOid) continue;
    const entry: GraphWorktreeRef = {
      path: wt.path,
      name: wt.name,
      isMain: wt.isMain,
      isDirty: wt.dirty.isDirty,
      branch: wt.branch,
      staged: wt.dirty.staged,
      unstaged: wt.dirty.unstaged,
      untracked: wt.dirty.untracked,
      conflicted: wt.dirty.conflicted,
      ahead: wt.ahead,
      behind: wt.behind,
      locked: wt.locked,
      prunable: wt.prunable || wt.missing,
    };
    const list = worktreesByOid.get(wt.headOid);
    if (list) {
      list.push(entry);
    } else {
      worktreesByOid.set(wt.headOid, [entry]);
    }
  }

  const refArgs: string[] = [];
  if (targetWorktree) {
    const refs = new Set<string>();
    if (targetWorktree.branch) {
      refs.add(`refs/heads/${targetWorktree.branch}`);
    } else if (targetWorktree.headOid) {
      refs.add(targetWorktree.headOid);
    }
    if (targetWorktree.upstream && !targetWorktree.upstreamGone) {
      refs.add(`refs/remotes/${targetWorktree.upstream}`);
    }
    if (refs.size > 0) {
      refArgs.push(...refs);
    } else {
      refArgs.push('HEAD');
    }
  } else if (activeWorktreeOnly && worktrees.length > 0) {
    const refs = new Set<string>();
    for (const wt of worktrees) {
      if (wt.branch) {
        refs.add(`refs/heads/${wt.branch}`);
      } else if (wt.headOid) {
        refs.add(wt.headOid);
      }
    }
    if (refs.size > 0) {
      refArgs.push(...refs);
    } else {
      refArgs.push('--all');
    }
  } else {
    refArgs.push('--all');
  }

  const [refIndex, logRes, topology] = await Promise.all([
    buildRefIndex(mainPath),
    runGit(mainPath, [
      'log',
      '--topo-order',
      '--date=iso-strict',
      `--max-count=${limit + 1}`,
      `--format=%H%x1f%h%x1f%P%x1f%s%x1f%an%x1f%aI%x1e`,
      ...refArgs,
    ]),
    buildWorktreeTopology(mainPath, { worktrees, mainPath, repoId }),
  ]);

  if (!logRes.ok) {
    return {
      repoId,
      mainPath,
      limit,
      activeWorktreeOnly,
      ...(targetWorktree
        ? {
            worktreePath: targetWorktree.path,
            worktreeName: targetWorktree.name,
            worktreeBranch: targetWorktree.branch,
          }
        : {}),
      maxLane: 0,
      truncated: false,
      commits: [],
      edges: [],
      topology,
    };
  }

  const rawCommits = parseLogCommits(logRes.stdout);
  const truncated = rawCommits.length > limit;
  const visibleCommits = truncated ? rawCommits.slice(0, limit) : rawCommits;

  const activeLanes: Array<string | null> = [];
  const commitLaneByOid = new Map<string, number>();
  const nodes: GraphCommitNode[] = [];
  let maxLane = 0;

  for (const c of visibleCommits) {
    let lane = activeLanes.indexOf(c.oid);
    if (lane === -1) {
      lane = allocateLane(activeLanes, c.oid);
    }

    // Collapse any duplicate lanes waiting for the same commit
    for (let i = 0; i < activeLanes.length; i++) {
      if (i !== lane && activeLanes[i] === c.oid) {
        activeLanes[i] = null;
      }
    }

    commitLaneByOid.set(c.oid, lane);
    if (lane > maxLane) maxLane = lane;

    if (c.parents.length === 0) {
      activeLanes[lane] = null;
    } else {
      const firstParent = c.parents[0];
      const existingFirstParentLane = activeLanes.indexOf(firstParent);
      if (existingFirstParentLane !== -1 && existingFirstParentLane !== lane) {
        activeLanes[lane] = null;
      } else {
        activeLanes[lane] = firstParent;
      }

      for (let pIdx = 1; pIdx < c.parents.length; pIdx++) {
        const parentOid = c.parents[pIdx];
        const assigned = allocateLane(activeLanes, parentOid);
        if (assigned > maxLane) maxLane = assigned;
      }
    }

    trimTrailingNulls(activeLanes);

    nodes.push({
      oid: c.oid,
      shortOid: c.shortOid,
      parents: c.parents,
      subject: c.subject,
      authorName: c.authorName,
      authorDate: c.authorDate,
      lane,
      localBranches: refIndex.localBranches.get(c.oid) ?? [],
      remoteBranches: refIndex.remoteBranches.get(c.oid) ?? [],
      tags: refIndex.tags.get(c.oid) ?? [],
      worktrees: worktreesByOid.get(c.oid) ?? [],
    });
  }

  const edges: GraphEdge[] = [];
  for (const node of nodes) {
    node.parents.forEach((parentOid, idx) => {
      const toLane = commitLaneByOid.get(parentOid);
      if (toLane !== undefined) {
        edges.push({
          fromOid: node.oid,
          toOid: parentOid,
          fromLane: node.lane,
          toLane,
          isMergeEdge: idx > 0,
        });
      }
    });
  }

  const result: RepoGraphSummary = {
    repoId,
    mainPath,
    limit,
    activeWorktreeOnly,
    ...(targetWorktree
      ? {
          worktreePath: targetWorktree.path,
          worktreeName: targetWorktree.name,
          worktreeBranch: targetWorktree.branch,
        }
      : {}),
    maxLane,
    truncated,
    commits: nodes,
    edges,
    topology,
  };
  result.condensed = condenseGraph(result);
  return result;
}

export function condenseGraph(graph: RepoGraphSummary): CondensedGraphSummary {
  const commits = graph.commits;
  if (commits.length === 0) {
    return {
      repoId: graph.repoId,
      mainPath: graph.mainPath,
      totalCommitCount: 0,
      anchorCount: 0,
      hiddenCommitCount: 0,
      maxLane: 0,
      commits: [],
      edges: [],
      spans: [],
    };
  }

  const byOid = new Map<string, GraphCommitNode>(
    commits.map((c) => [c.oid, c]),
  );
  const visibleParents = new Map<string, string[]>();
  const visibleChildren = new Map<string, string[]>();

  for (const c of commits) {
    visibleParents.set(c.oid, []);
    visibleChildren.set(c.oid, []);
  }

  for (const c of commits) {
    const vp = visibleParents.get(c.oid)!;
    for (const pOid of c.parents) {
      if (byOid.has(pOid)) {
        vp.push(pOid);
        visibleChildren.get(pOid)!.push(c.oid);
      }
    }
  }

  const isAnchor = new Set<string>();
  for (const c of commits) {
    const hasRef =
      c.worktrees.length > 0 ||
      c.localBranches.length > 0 ||
      c.remoteBranches.length > 0 ||
      c.tags.length > 0;
    const vp = visibleParents.get(c.oid)!;
    const vc = visibleChildren.get(c.oid)!;
    const isMerge = c.parents.length > 1;
    const isFork = vc.length > 1;
    const isTip = vc.length === 0;
    const isBottom = vp.length === 0;

    if (hasRef || isMerge || isFork || isTip || isBottom) {
      isAnchor.add(c.oid);
    }
  }

  // Trace condensed parent connections and collapsible linear spans from each anchor
  interface RawCondensedLink {
    fromOid: string;
    toOid: string;
    isMergeEdge: boolean;
    hidden: GraphCommitNode[];
  }

  const anchorCommitsRaw = commits.filter((c) => isAnchor.has(c.oid));
  const linksByFrom = new Map<string, RawCondensedLink[]>();

  for (const anchor of anchorCommitsRaw) {
    const links: RawCondensedLink[] = [];
    const vp = visibleParents.get(anchor.oid)!;
    vp.forEach((firstStepOid, idx) => {
      const hidden: GraphCommitNode[] = [];
      let curr = firstStepOid;
      const visited = new Set<string>([anchor.oid]);

      while (!isAnchor.has(curr) && !visited.has(curr)) {
        visited.add(curr);
        const node = byOid.get(curr);
        if (!node) break;
        hidden.push(node);
        const nextParents = visibleParents.get(curr);
        if (!nextParents || nextParents.length === 0) break;
        curr = nextParents[0];
      }

      if (isAnchor.has(curr)) {
        links.push({
          fromOid: anchor.oid,
          toOid: curr,
          isMergeEdge: idx > 0,
          hidden,
        });
      }
    });
    linksByFrom.set(anchor.oid, links);
  }

  // Re-allocate compact lanes for anchor commits
  const activeLanes: Array<string | null> = [];
  const laneByOid = new Map<string, number>();
  const condensedNodes: GraphCommitNode[] = [];
  let maxLane = 0;

  for (const anchor of anchorCommitsRaw) {
    let lane = activeLanes.indexOf(anchor.oid);
    if (lane === -1) {
      lane = allocateLane(activeLanes, anchor.oid);
    }

    for (let i = 0; i < activeLanes.length; i++) {
      if (i !== lane && activeLanes[i] === anchor.oid) {
        activeLanes[i] = null;
      }
    }

    laneByOid.set(anchor.oid, lane);
    if (lane > maxLane) maxLane = lane;

    const links = linksByFrom.get(anchor.oid) ?? [];
    if (links.length === 0) {
      activeLanes[lane] = null;
    } else {
      const firstParentOid = links[0].toOid;
      const existingFirstLane = activeLanes.indexOf(firstParentOid);
      if (existingFirstLane !== -1 && existingFirstLane !== lane) {
        activeLanes[lane] = null;
      } else {
        activeLanes[lane] = firstParentOid;
      }

      for (let i = 1; i < links.length; i++) {
        const assigned = allocateLane(activeLanes, links[i].toOid);
        if (assigned > maxLane) maxLane = assigned;
      }
    }

    trimTrailingNulls(activeLanes);
    condensedNodes.push({
      ...anchor,
      lane,
    });
  }

  const edges: GraphEdge[] = [];
  const spans: CondensedCommitSpan[] = [];
  let hiddenCommitCount = 0;

  for (const node of condensedNodes) {
    const links = linksByFrom.get(node.oid) ?? [];
    links.forEach((link, linkIdx) => {
      const toLane = laneByOid.get(link.toOid);
      if (toLane === undefined) return;
      let spanId: string | undefined;
      if (link.hidden.length > 0) {
        spanId = `span:${link.fromOid}->${link.toOid}:${linkIdx}`;
        const spanLane = link.isMergeEdge ? toLane : node.lane;
        spans.push({
          id: spanId,
          fromOid: link.fromOid,
          toOid: link.toOid,
          lane: spanLane,
          isMergeEdge: link.isMergeEdge,
          commits: link.hidden.map((c) => ({ ...c, lane: spanLane })),
        });
        hiddenCommitCount += link.hidden.length;
      }
      edges.push({
        fromOid: link.fromOid,
        toOid: link.toOid,
        fromLane: node.lane,
        toLane,
        isMergeEdge: link.isMergeEdge,
        collapsedCount: link.hidden.length,
        spanId,
      });
    });
  }

  return {
    repoId: graph.repoId,
    mainPath: graph.mainPath,
    totalCommitCount: commits.length,
    anchorCount: condensedNodes.length,
    hiddenCommitCount,
    maxLane,
    commits: condensedNodes,
    edges,
    spans,
  };
}

function parseNameStatusZ(
  output: string,
): Array<{ status: string; path: string; origPath?: string }> {
  const tokens = output.split('\0');
  const result: Array<{ status: string; path: string; origPath?: string }> = [];
  let i = 0;
  while (i < tokens.length) {
    const rawStatus = tokens[i]?.replace(/^\r?\n+/, '');
    if (!rawStatus) {
      i++;
      continue;
    }
    const code = rawStatus[0];
    if (code === 'R' || code === 'C') {
      const origPath = tokens[i + 1] ?? '';
      const newPath = tokens[i + 2] ?? '';
      if (newPath) {
        result.push({ status: code, path: newPath, origPath });
      }
      i += 3;
    } else {
      const filePath = tokens[i + 1] ?? '';
      if (filePath) {
        result.push({ status: code, path: filePath });
      }
      i += 2;
    }
  }
  return result;
}

function parseNumstatZ(
  output: string,
): Map<string, { additions: number | null; deletions: number | null }> {
  const tokens = output.split('\0');
  const map = new Map<
    string,
    { additions: number | null; deletions: number | null }
  >();
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i]?.replace(/^\r?\n+/, '');
    if (!token) {
      i++;
      continue;
    }
    const parts = token.split('\t');
    if (parts.length < 3) {
      i++;
      continue;
    }
    const addRaw = parts[0];
    const delRaw = parts[1];
    const additions = addRaw === '-' ? null : Number.parseInt(addRaw, 10);
    const deletions = delRaw === '-' ? null : Number.parseInt(delRaw, 10);
    const pathPart = parts.slice(2).join('\t');
    if (pathPart === '') {
      // Rename entry: <add>\t<del>\t\0<origPath>\0<newPath>\0
      const newPath = tokens[i + 2] ?? '';
      if (newPath) {
        map.set(newPath, {
          additions: Number.isNaN(additions ?? Number.NaN) ? null : additions,
          deletions: Number.isNaN(deletions ?? Number.NaN) ? null : deletions,
        });
      }
      i += 3;
    } else {
      map.set(pathPart, {
        additions: Number.isNaN(additions ?? Number.NaN) ? null : additions,
        deletions: Number.isNaN(deletions ?? Number.NaN) ? null : deletions,
      });
      i += 1;
    }
  }
  return map;
}

export async function getCommitDetail(
  repoPath: string,
  oid: string,
  options?: CommitDetailOptions,
): Promise<CommitDetail> {
  const resolved = safeRealpath(repoPath);
  const includeDiff = options?.includeDiff ?? false;
  const maxDiffBytes = options?.maxDiffBytes ?? 64 * 1024;

  const [metaRes, nameStatusRes, numstatRes, diffRes] = await Promise.all([
    runGit(resolved, [
      'show',
      '--no-patch',
      '--date=iso-strict',
      `--format=%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%cn%x1f%ce%x1f%cI%x1f%s%x1f%b`,
      oid,
    ]),
    runGit(resolved, [
      'show',
      '--first-parent',
      '-m',
      '--format=',
      '--name-status',
      '-M',
      '-z',
      oid,
    ]),
    runGit(resolved, [
      'show',
      '--first-parent',
      '-m',
      '--format=',
      '--numstat',
      '-M',
      '-z',
      oid,
    ]),
    includeDiff
      ? runGit(resolved, [
          'show',
          '--first-parent',
          '-m',
          '--format=',
          '--patch',
          '--no-color',
          oid,
        ])
      : Promise.resolve(null),
  ]);

  if (!metaRes.ok || !metaRes.stdout.trim()) {
    throw new Error(
      `Failed to read commit ${oid}: ${metaRes.stderr.trim() || 'not found'}`,
    );
  }

  const fields = metaRes.stdout.split(UNIT_SEP);
  const [
    fullOid,
    shortOid,
    parentsRaw,
    authorName,
    authorEmail,
    authorDate,
    committerName,
    committerEmail,
    committerDate,
    subject,
    ...bodyParts
  ] = fields;

  const body = bodyParts.join(UNIT_SEP).trim();
  const parents = parentsRaw
    ? parentsRaw.trim().split(/\s+/).filter(Boolean)
    : [];

  const statusEntries = nameStatusRes.ok
    ? parseNameStatusZ(nameStatusRes.stdout)
    : [];
  const numstatMap = numstatRes.ok ? parseNumstatZ(numstatRes.stdout) : new Map();

  let totalAdditions = 0;
  let totalDeletions = 0;
  const files: CommitFileChange[] = statusEntries.map((entry) => {
    const stat = numstatMap.get(entry.path);
    const additions = stat?.additions ?? null;
    const deletions = stat?.deletions ?? null;
    if (additions !== null) totalAdditions += additions;
    if (deletions !== null) totalDeletions += deletions;
    return {
      status: entry.status,
      path: entry.path,
      origPath: entry.origPath,
      additions,
      deletions,
    };
  });

  let diff: string | undefined;
  let diffTruncated = false;
  if (includeDiff && diffRes?.ok) {
    if (diffRes.stdout.length > maxDiffBytes) {
      diff = diffRes.stdout.slice(0, maxDiffBytes);
      diffTruncated = true;
    } else {
      diff = diffRes.stdout;
    }
  }

  return {
    oid: fullOid,
    shortOid,
    parents,
    subject: subject ?? '',
    body,
    authorName: authorName ?? '',
    authorEmail: authorEmail ?? '',
    authorDate: authorDate ?? '',
    committerName: committerName ?? '',
    committerEmail: committerEmail ?? '',
    committerDate: committerDate ?? '',
    files,
    totalAdditions,
    totalDeletions,
    ...(includeDiff ? { diff, diffTruncated } : {}),
  };
}
