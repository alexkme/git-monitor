import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addExcludedPath,
  addWatchedRoot,
  analyzeRepository,
  buildRepoGraph,
  checkRemoteStatus,
  discoverRepositories,
  getCommitDetail,
  loadConfig,
  removeExcludedPath,
  removeWatchedRoot,
  scanAll,
} from '../src/index.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_TERMINAL_PROMPT: '0',
      LC_ALL: 'C',
    },
  }).trim();
}

describe('@git-monitor/core', () => {
  let tempRoot: string;
  let workspaceDir: string;
  let remoteDir: string;
  let repoAlphaDir: string;
  let repoAlphaWtDir: string;
  let repoBetaDir: string;
  let peerCloneDir: string;
  let configPath: string;

  beforeAll(() => {
    tempRoot = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'git-monitor-test-')),
    );
    workspaceDir = path.join(tempRoot, 'workspace');
    remoteDir = path.join(tempRoot, 'remotes', 'alpha.git');
    peerCloneDir = path.join(tempRoot, 'peer-clone');
    configPath = path.join(tempRoot, 'config.json');

    fs.mkdirSync(workspaceDir, { recursive: true });
    fs.mkdirSync(remoteDir, { recursive: true });

    // 1. Bare remote repository
    git(remoteDir, ['init', '--bare', '--initial-branch=main']);

    // 2. Main repo alpha cloned from bare remote
    repoAlphaDir = path.join(workspaceDir, 'repo-alpha');
    git(workspaceDir, ['clone', remoteDir, repoAlphaDir]);
    git(repoAlphaDir, ['checkout', '-B', 'main']);

    fs.writeFileSync(path.join(repoAlphaDir, 'README.md'), '# Alpha\n');
    git(repoAlphaDir, ['add', 'README.md']);
    git(repoAlphaDir, ['commit', '-m', 'Initial commit']);
    git(repoAlphaDir, ['tag', '-a', 'v1.0.0', '-m', 'Release v1.0.0']);
    git(repoAlphaDir, ['push', '-u', 'origin', 'main', '--tags']);

    // Add one local unpushed commit after v1.0.0
    fs.writeFileSync(path.join(repoAlphaDir, 'README.md'), '# Alpha v2\n');
    git(repoAlphaDir, ['add', 'README.md']);
    git(repoAlphaDir, ['commit', '-m', 'Update README locally']);

    // Create a stash on main
    fs.writeFileSync(path.join(repoAlphaDir, 'README.md'), '# Alpha stashed\n');
    git(repoAlphaDir, ['stash', 'push', '-m', 'WIP draft changes']);

    // Add a linked worktree inside the SAME workspaceDir to test grouping!
    repoAlphaWtDir = path.join(workspaceDir, 'repo-alpha-wt-feat');
    git(repoAlphaDir, [
      'worktree',
      'add',
      '-b',
      'feat/ui',
      repoAlphaWtDir,
      'v1.0.0',
    ]);
    fs.writeFileSync(path.join(repoAlphaWtDir, 'ui.ts'), 'export const ui = 1;\n');
    git(repoAlphaWtDir, ['add', 'ui.ts']);
    git(repoAlphaWtDir, ['commit', '-m', 'Add UI module']);

    // Make worktree dirty: 1 staged, 1 unstaged, 1 untracked
    fs.writeFileSync(path.join(repoAlphaWtDir, 'staged.txt'), 'staged\n');
    git(repoAlphaWtDir, ['add', 'staged.txt']);
    fs.writeFileSync(path.join(repoAlphaWtDir, 'ui.ts'), 'export const ui = 2;\n');
    fs.writeFileSync(path.join(repoAlphaWtDir, 'untracked.tmp'), 'temp\n');

    // 3. Nested clean repo beta
    repoBetaDir = path.join(workspaceDir, 'nested', 'repo-beta');
    fs.mkdirSync(repoBetaDir, { recursive: true });
    git(repoBetaDir, ['init', '--initial-branch=main']);
    fs.writeFileSync(path.join(repoBetaDir, 'index.ts'), 'export {};\n');
    git(repoBetaDir, ['add', 'index.ts']);
    git(repoBetaDir, ['commit', '-m', 'Init beta']);

    // 4. Repo inside ignored node_modules (must be skipped)
    const ignoredRepo = path.join(workspaceDir, 'node_modules', 'ignored-pkg');
    fs.mkdirSync(ignoredRepo, { recursive: true });
    git(ignoredRepo, ['init', '--initial-branch=main']);

    // 5. Peer clone to push an upstream commit later for remote-check tests
    git(tempRoot, ['clone', remoteDir, peerCloneDir]);
  });

  afterAll(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('manages watched roots in config cleanly', () => {
    const initial = loadConfig(configPath);
    expect(initial.roots).toEqual([]);

    const first = addWatchedRoot(workspaceDir, { label: 'My Workspace' }, configPath);
    expect(first.added).toBe(true);
    expect(first.root.label).toBe('My Workspace');

    // Re-adding same path deduplicates instead of duplicating
    const dup = addWatchedRoot(workspaceDir, { maxDepth: 4 }, configPath);
    expect(dup.added).toBe(false);
    expect(dup.config.roots).toHaveLength(1);
    expect(dup.root.maxDepth).toBe(4);

    const removed = removeWatchedRoot(first.root.id, configPath);
    expect(removed.removed?.id).toBe(first.root.id);
    expect(loadConfig(configPath).roots).toHaveLength(0);
  });

  it('discovers git repos recursively, skips ignored dirs, and groups linked worktrees', async () => {
    const { repos, errors } = await discoverRepositories([
      { id: 'root-1', path: workspaceDir, enabled: true },
    ]);

    expect(errors).toEqual([]);
    expect(repos).toHaveLength(2);

    const alpha = repos.find((r) => r.mainPath === repoAlphaDir);
    const beta = repos.find((r) => r.mainPath === repoBetaDir);
    expect(alpha).toBeDefined();
    expect(beta).toBeDefined();
    // Both main and linked worktree paths grouped into one repo
    expect(alpha?.discoveredPaths).toContain(repoAlphaDir);
    expect(alpha?.discoveredPaths).toContain(repoAlphaWtDir);
  });

  it('analyzes worktrees, dirty files, branches, upstream ahead/behind, stashes, and tags', async () => {
    const summary = await analyzeRepository(repoAlphaDir, {
      includeFiles: true,
    });

    expect(summary.name).toBe('repo-alpha');
    expect(summary.currentBranch).toBe('main');
    expect(summary.worktreeCount).toBe(2);
    expect(summary.dirtyWorktreeCount).toBe(1);

    // Main worktree is clean and ahead by 1
    const mainWt = summary.worktrees.find((w) => w.isMain);
    expect(mainWt?.dirty.isDirty).toBe(false);
    expect(mainWt?.ahead).toBe(1);
    expect(mainWt?.behind).toBe(0);
    expect(mainWt?.upstream).toBe('origin/main');

    // Linked worktree has staged + unstaged + untracked files
    const featWt = summary.worktrees.find((w) => !w.isMain);
    expect(featWt?.branch).toBe('feat/ui');
    expect(featWt?.dirty.isDirty).toBe(true);
    expect(featWt?.dirty.staged).toBe(1);
    expect(featWt?.dirty.unstaged).toBe(1);
    expect(featWt?.dirty.untracked).toBe(1);
    expect(featWt?.dirty.total).toBe(3);
    expect(featWt?.dirty.files?.map((f) => f.path).sort()).toEqual([
      'staged.txt',
      'ui.ts',
      'untracked.tmp',
    ]);

    // Stash & latest tag
    expect(summary.stashes).toHaveLength(1);
    expect(summary.stashes[0]?.message).toContain('WIP draft changes');
    expect(summary.latestTag?.name).toBe('v1.0.0');
    expect(summary.latestTag?.commitsSinceTag).toBe(1);

    // Attention flags
    expect(summary.needsAttention).toBe(true);
    expect(summary.attentionReasons).toEqual(
      expect.arrayContaining(['dirty', 'unpushed', 'stashed']),
    );
  });

  it('builds a multi-lane commit/worktree DAG graph with refs and worktree badges', async () => {
    const graph = await buildRepoGraph(repoAlphaDir, { limit: 20 });

    expect(graph.commits.length).toBeGreaterThanOrEqual(3);
    expect(graph.maxLane).toBeGreaterThanOrEqual(1);
    expect(graph.edges.length).toBeGreaterThanOrEqual(2);

    const mainNode = graph.commits.find((c) => c.localBranches.includes('main'));
    const featNode = graph.commits.find((c) => c.localBranches.includes('feat/ui'));
    const tagNode = graph.commits.find((c) => c.tags.includes('v1.0.0'));

    expect(mainNode).toBeDefined();
    expect(mainNode?.worktrees.some((w) => w.isMain && !w.isDirty)).toBe(true);

    expect(featNode).toBeDefined();
    expect(featNode?.worktrees.some((w) => !w.isMain && w.isDirty)).toBe(true);

    expect(tagNode).toBeDefined();
  });

  it('checks remote updates in read-only ls-remote mode without mutating .git, then fetch mode', async () => {
    // Push a new commit from peer clone to remote
    fs.writeFileSync(path.join(peerCloneDir, 'remote-file.txt'), 'from remote\n');
    git(peerCloneDir, ['add', 'remote-file.txt']);
    git(peerCloneDir, ['commit', '-m', 'Remote update']);
    git(peerCloneDir, ['push', 'origin', 'main']);

    const trackingOidBefore = git(repoAlphaDir, ['rev-parse', 'refs/remotes/origin/main']);

    // 1. Read-only ls-remote mode
    const lsResult = await checkRemoteStatus(repoAlphaDir, { mode: 'ls-remote' });
    expect(lsResult.mode).toBe('ls-remote');
    expect(lsResult.hasRemoteUpdates).toBe(true);
    expect(lsResult.entries[0]?.reachable).toBe(true);
    expect(lsResult.entries[0]?.diffs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          branch: 'main',
          status: 'remote-changed',
        }),
      ]),
    );

    // Local remote-tracking ref must remain completely untouched
    const trackingOidAfterLs = git(repoAlphaDir, ['rev-parse', 'refs/remotes/origin/main']);
    expect(trackingOidAfterLs).toBe(trackingOidBefore);

    // 2. Opt-in fetch mode updates remote-tracking ref and reports exact behind count
    const fetchResult = await checkRemoteStatus(repoAlphaDir, { mode: 'fetch' });
    expect(fetchResult.mode).toBe('fetch');
    expect(fetchResult.hasRemoteUpdates).toBe(true);
    expect(fetchResult.updatedSummary?.behind).toBe(1);
    expect(fetchResult.updatedSummary?.ahead).toBe(1);
  });

  it('runs end-to-end scanAll and computes aggregate stats', async () => {
    const { config } = addWatchedRoot(workspaceDir, { label: 'WS' }, configPath);
    const result = await scanAll(config);

    expect(result.errors).toEqual([]);
    expect(result.repositories).toHaveLength(2);
    expect(result.stats.totalRepositories).toBe(2);
    expect(result.stats.totalWorktrees).toBe(3); // 2 in alpha + 1 in beta
    expect(result.stats.dirtyCount).toBe(1);
    expect(result.stats.unpushedCount).toBe(1);
    expect(result.stats.behindCount).toBe(1);
    expect(result.stats.stashedCount).toBe(1);
    expect(result.stats.multiWorktreeCount).toBe(1);
    expect(result.stats.attentionCount).toBe(1);
    expect(result.stats.cleanCount).toBe(1);
  });

  it('handles empty repos, detached HEAD, and activeWorktreeOnly graph mode', async () => {
    // Empty repo with 0 commits
    const emptyRepoDir = path.join(tempRoot, 'empty-repo');
    fs.mkdirSync(emptyRepoDir, { recursive: true });
    git(emptyRepoDir, ['init', '--initial-branch=main']);

    const emptySummary = await analyzeRepository(emptyRepoDir);
    expect(emptySummary.currentBranch).toBe('main');
    expect(emptySummary.headOid).toBeUndefined();
    expect(emptySummary.dirty.isDirty).toBe(false);

    const emptyGraph = await buildRepoGraph(emptyRepoDir);
    expect(emptyGraph.commits).toEqual([]);
    expect(emptyGraph.edges).toEqual([]);

    // activeWorktreeOnly graph filter on alpha (creates an extra inactive branch)
    git(repoAlphaDir, ['branch', 'archive/old-idea', 'v1.0.0']);
    const activeOnlyGraph = await buildRepoGraph(repoAlphaDir, {
      activeWorktreeOnly: true,
      limit: 20,
    });
    expect(activeOnlyGraph.activeWorktreeOnly).toBe(true);
    expect(
      activeOnlyGraph.commits.some((c) => c.localBranches.includes('main')),
    ).toBe(true);
    expect(
      activeOnlyGraph.commits.some((c) => c.localBranches.includes('feat/ui')),
    ).toBe(true);
  });

  it('excludes specific paths and subfolders (including repos with external linked worktrees)', async () => {
    const added = addExcludedPath(repoAlphaDir, configPath);
    expect(added.added).toBe(true);
    expect(loadConfig(configPath).excludedPaths).toContain(repoAlphaDir);

    // Excluding repoAlphaDir must exclude alpha even though repoAlphaWtDir is a sibling inside workspaceDir
    const scan1 = await scanAll(loadConfig(configPath));
    expect(scan1.repositories.map((r) => r.mainPath)).toEqual([repoBetaDir]);

    // Excluding parent folder "nested" must exclude repoBetaDir underneath it
    addExcludedPath(path.join(workspaceDir, 'nested'), configPath);
    const scan2 = await scanAll(loadConfig(configPath));
    expect(scan2.repositories).toEqual([]);

    // Removing exclusions restores both repos
    removeExcludedPath(repoAlphaDir, configPath);
    removeExcludedPath(path.join(workspaceDir, 'nested'), configPath);
    const scan3 = await scanAll(loadConfig(configPath));
    expect(scan3.repositories).toHaveLength(2);
  });

  it('reads commit detail including changed files and patch diff', async () => {
    const graph = await buildRepoGraph(repoAlphaDir, { limit: 10 });
    const headCommit = graph.commits.find((c) =>
      c.localBranches.includes('main'),
    );
    expect(headCommit).toBeDefined();

    const detail = await getCommitDetail(repoAlphaDir, headCommit!.oid, {
      includeDiff: true,
    });
    expect(detail.oid).toBe(headCommit!.oid);
    expect(detail.subject).toBe('Update README locally');
    expect(detail.files).toHaveLength(1);
    expect(detail.files[0]?.path).toBe('README.md');
    expect(detail.totalAdditions).toBeGreaterThanOrEqual(1);
    expect(detail.diff).toContain('# Alpha v2');
  });
});
