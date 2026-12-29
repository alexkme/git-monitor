export type RemoteCheckMode = 'ls-remote' | 'fetch';

export interface WatchedRoot {
  id: string;
  path: string;
  label?: string;
  maxDepth?: number;
  enabled: boolean;
}

export interface GitMonitorConfig {
  version: 1;
  roots: WatchedRoot[];
  ignoreDirs: string[];
  excludedPaths: string[];
  defaultMaxDepth: number;
  defaultGraphLimit: number;
  concurrency: number;
  remoteCheckMode: RemoteCheckMode;
  editorCommand?: string;
  terminalApp?: string;
}

export type DirtyCategory = 'staged' | 'unstaged' | 'untracked' | 'conflicted';

export interface DirtyFileEntry {
  path: string;
  origPath?: string;
  indexStatus: string;
  worktreeStatus: string;
  category: DirtyCategory;
}

export interface DirtySummary {
  isDirty: boolean;
  staged: number;
  unstaged: number;
  untracked: number;
  conflicted: number;
  total: number;
  files?: DirtyFileEntry[];
}

export interface RemoteInfo {
  name: string;
  fetchUrl: string;
  pushUrl: string;
}

export interface BranchInfo {
  name: string;
  headOid: string;
  isCurrent: boolean;
  upstream?: string;
  ahead: number;
  behind: number;
  upstreamGone: boolean;
  lastCommitDate?: string;
  lastCommitSubject?: string;
  worktreePath?: string;
}

export interface RemoteBranchInfo {
  name: string;
  remote: string;
  shortName: string;
  oid: string;
  lastCommitDate?: string;
}

export interface TagInfo {
  name: string;
  oid: string;
  date?: string;
  subject?: string;
  commitsSinceTag?: number;
}

export interface StashEntry {
  index: number;
  ref: string;
  oid: string;
  branch?: string;
  message: string;
  date?: string;
}

export interface WorktreeInfo {
  path: string;
  name: string;
  isMain: boolean;
  branch?: string;
  headOid?: string;
  detached: boolean;
  bare: boolean;
  locked: boolean;
  lockReason?: string;
  prunable: boolean;
  pruneReason?: string;
  missing: boolean;
  dirty: DirtySummary;
  upstream?: string;
  ahead: number;
  behind: number;
  upstreamGone: boolean;
  lastCommitDate?: string;
  lastCommitSubject?: string;
}

export type AttentionReason =
  | 'dirty'
  | 'conflicted'
  | 'unpushed'
  | 'behind'
  | 'upstream-gone'
  | 'stashed'
  | 'worktree-prunable'
  | 'worktree-locked'
  | 'detached-head'
  | 'remote-updates';

export interface DiscoveredRepo {
  commonGitDir: string;
  mainPath: string;
  isBare: boolean;
  discoveredPaths: string[];
  rootId?: string;
}

export interface RepositorySummary {
  id: string;
  name: string;
  rootId?: string;
  mainPath: string;
  commonGitDir: string;
  isBare: boolean;
  currentBranch?: string;
  headOid?: string;
  detached: boolean;
  remotes: RemoteInfo[];
  worktrees: WorktreeInfo[];
  worktreeCount: number;
  dirtyWorktreeCount: number;
  dirty: DirtySummary;
  branches: BranchInfo[];
  remoteBranches: RemoteBranchInfo[];
  stashes: StashEntry[];
  latestTag?: TagInfo;
  tags: TagInfo[];
  upstream?: string;
  ahead: number;
  behind: number;
  totalAhead: number;
  totalBehind: number;
  upstreamGone: boolean;
  lastCommitDate?: string;
  lastCommitSubject?: string;
  attentionReasons: AttentionReason[];
  needsAttention: boolean;
  scannedAt: string;
  scanDurationMs: number;
  error?: string;
}

export interface ScanStats {
  totalRepositories: number;
  totalWorktrees: number;
  dirtyCount: number;
  unpushedCount: number;
  behindCount: number;
  stashedCount: number;
  conflictedCount: number;
  multiWorktreeCount: number;
  attentionCount: number;
  cleanCount: number;
}

export interface ScanError {
  path: string;
  message: string;
}

export interface ScanResult {
  scannedAt: string;
  durationMs: number;
  roots: WatchedRoot[];
  repositories: RepositorySummary[];
  stats: ScanStats;
  errors: ScanError[];
}

export interface AnalyzeOptions {
  includeFiles?: boolean;
  maxTags?: number;
  rootId?: string;
}

export interface ScanOptions {
  roots?: WatchedRoot[];
  ignoreDirs?: string[];
  excludedPaths?: string[];
  defaultMaxDepth?: number;
  concurrency?: number;
  includeFiles?: boolean;
  maxTags?: number;
}

export type RemoteBranchDiffStatus =
  | 'up-to-date'
  | 'remote-changed'
  | 'remote-only'
  | 'remote-gone';

export interface RemoteBranchDiff {
  branch: string;
  remoteRef: string;
  localTrackingOid?: string;
  remoteOid?: string;
  status: RemoteBranchDiffStatus;
}

export interface RemoteCheckEntry {
  remote: string;
  url: string;
  reachable: boolean;
  error?: string;
  hasChanges: boolean;
  diffs: RemoteBranchDiff[];
}

export interface RemoteCheckResult {
  repoId: string;
  mainPath: string;
  mode: RemoteCheckMode;
  checkedAt: string;
  durationMs: number;
  hasRemoteUpdates: boolean;
  entries: RemoteCheckEntry[];
  updatedSummary?: RepositorySummary;
}

export interface GraphWorktreeRef {
  path: string;
  name: string;
  isMain: boolean;
  isDirty: boolean;
  branch?: string;
  staged?: number;
  unstaged?: number;
  untracked?: number;
  conflicted?: number;
  ahead?: number;
  behind?: number;
  locked?: boolean;
  prunable?: boolean;
}

export interface WorktreeTopologyEntry {
  path: string;
  name: string;
  isMain: boolean;
  branch?: string;
  headOid?: string;
  shortHeadOid?: string;
  detached: boolean;
  dirty: DirtySummary;
  ahead: number;
  behind: number;
  upstream?: string;
  upstreamGone: boolean;
  locked: boolean;
  prunable: boolean;
  missing: boolean;
  lastCommitDate?: string;
  lastCommitSubject?: string;
  mergeBaseOid?: string;
  mergeBaseShortOid?: string;
  mergeBaseSubject?: string;
  aheadOfMain: number;
  behindMain: number;
}

export interface WorktreeTopologySummary {
  repoId: string;
  mainPath: string;
  mainBranch?: string;
  mainHeadOid?: string;
  worktrees: WorktreeTopologyEntry[];
}

export interface GraphCommitNode {
  oid: string;
  shortOid: string;
  parents: string[];
  subject: string;
  authorName: string;
  authorDate: string;
  lane: number;
  localBranches: string[];
  remoteBranches: string[];
  tags: string[];
  worktrees: GraphWorktreeRef[];
}

export interface GraphEdge {
  fromOid: string;
  toOid: string;
  fromLane: number;
  toLane: number;
  isMergeEdge: boolean;
  collapsedCount?: number;
  spanId?: string;
}

export interface CondensedCommitSpan {
  id: string;
  fromOid: string;
  toOid: string;
  lane: number;
  isMergeEdge?: boolean;
  commits: GraphCommitNode[];
}

export interface CondensedGraphSummary {
  repoId: string;
  mainPath: string;
  totalCommitCount: number;
  anchorCount: number;
  hiddenCommitCount: number;
  maxLane: number;
  commits: GraphCommitNode[];
  edges: GraphEdge[];
  spans: CondensedCommitSpan[];
}

export interface RepoGraphSummary {
  repoId: string;
  mainPath: string;
  limit: number;
  activeWorktreeOnly: boolean;
  worktreePath?: string;
  worktreeName?: string;
  worktreeBranch?: string;
  maxLane: number;
  truncated: boolean;
  commits: GraphCommitNode[];
  edges: GraphEdge[];
  topology?: WorktreeTopologySummary;
  condensed?: CondensedGraphSummary;
}

export interface GraphOptions {
  limit?: number;
  activeWorktreeOnly?: boolean;
  worktreePath?: string;
  worktrees?: WorktreeInfo[];
}

export interface CommitFileChange {
  status: string;
  path: string;
  origPath?: string;
  additions: number | null;
  deletions: number | null;
}

export interface CommitDetail {
  oid: string;
  shortOid: string;
  parents: string[];
  subject: string;
  body: string;
  authorName: string;
  authorEmail: string;
  authorDate: string;
  committerName: string;
  committerEmail: string;
  committerDate: string;
  files: CommitFileChange[];
  totalAdditions: number;
  totalDeletions: number;
  diff?: string;
  diffTruncated?: boolean;
}

export interface CommitDetailOptions {
  includeDiff?: boolean;
  maxDiffBytes?: number;
}

export interface StatusCacheSnapshot {
  version: 1;
  savedAt: string;
  scannedAt?: string;
  repositories: RepositorySummary[];
  stats: ScanStats;
  remoteChecks: Record<string, RemoteCheckResult>;
}
