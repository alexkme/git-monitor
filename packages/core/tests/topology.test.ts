import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildRepoGraph,
  buildWorktreeTopology,
  condenseGraph,
} from '../src/index.js';

const tempDirs: string[] = [];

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
    },
  }).trim();
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('worktree topology & unified graph', () => {
  it('computes merge-base, ahead/behind main, and dirty WIP counts across worktrees', async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gmon-topo-'));
    tempDirs.push(baseDir);

    const mainDir = path.join(baseDir, 'main-repo');
    const wtDir = path.join(baseDir, 'wt-feature');
    fs.mkdirSync(mainDir, { recursive: true });

    git(mainDir, ['init', '-b', 'main']);
    fs.writeFileSync(path.join(mainDir, 'README.md'), 'init\n');
    git(mainDir, ['add', '.']);
    git(mainDir, ['commit', '-m', 'base commit']);
    const baseOid = git(mainDir, ['rev-parse', 'HEAD']);

    // Create linked worktree on feat/graph with 2 new commits + 1 dirty file
    git(mainDir, ['worktree', 'add', '-b', 'feat/graph', wtDir]);
    fs.writeFileSync(path.join(wtDir, 'a.txt'), 'a\n');
    git(wtDir, ['add', 'a.txt']);
    git(wtDir, ['commit', '-m', 'feat commit 1']);
    fs.writeFileSync(path.join(wtDir, 'b.txt'), 'b\n');
    git(wtDir, ['add', 'b.txt']);
    git(wtDir, ['commit', '-m', 'feat commit 2']);
    fs.writeFileSync(path.join(wtDir, 'wip.txt'), 'untracked wip\n');

    // Add 1 commit on main after branching
    fs.writeFileSync(path.join(mainDir, 'main-next.txt'), 'next\n');
    git(mainDir, ['add', 'main-next.txt']);
    git(mainDir, ['commit', '-m', 'main advance']);

    const topo = await buildWorktreeTopology(mainDir);
    expect(topo.worktrees).toHaveLength(2);

    const mainEntry = topo.worktrees.find((w) => w.isMain);
    const wtEntry = topo.worktrees.find((w) => !w.isMain);

    expect(mainEntry?.branch).toBe('main');
    expect(mainEntry?.aheadOfMain).toBe(0);
    expect(mainEntry?.behindMain).toBe(0);

    expect(wtEntry?.branch).toBe('feat/graph');
    expect(wtEntry?.mergeBaseOid).toBe(baseOid);
    expect(wtEntry?.mergeBaseSubject).toBe('base commit');
    expect(wtEntry?.aheadOfMain).toBe(2);
    expect(wtEntry?.behindMain).toBe(1);
    expect(wtEntry?.dirty.isDirty).toBe(true);
    expect(wtEntry?.dirty.untracked).toBe(1);

    const graph = await buildRepoGraph(mainDir);
    expect(graph.topology?.worktrees).toHaveLength(2);
    const featHeadNode = graph.commits.find((c) =>
      c.worktrees.some((w) => w.branch === 'feat/graph'),
    );
    expect(featHeadNode).toBeDefined();
    expect(featHeadNode?.worktrees[0].isDirty).toBe(true);
    expect(featHeadNode?.worktrees[0].untracked).toBe(1);
  });

  it('condenses linear intermediate commits while preserving forks, refs, and tags', async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gmon-condense-'));
    tempDirs.push(baseDir);

    const mainDir = path.join(baseDir, 'repo');
    fs.mkdirSync(mainDir, { recursive: true });
    git(mainDir, ['init', '-b', 'main']);

    // Create 1 base commit + tag v1.0.0
    fs.writeFileSync(path.join(mainDir, 'f.txt'), '0\n');
    git(mainDir, ['add', '.']);
    git(mainDir, ['commit', '-m', 'root']);
    git(mainDir, ['tag', 'v1.0.0']);

    // Create 4 linear intermediate commits + 1 tip commit on main (total 6 commits)
    for (let i = 1; i <= 5; i++) {
      fs.writeFileSync(path.join(mainDir, 'f.txt'), `${i}\n`);
      git(mainDir, ['add', '.']);
      git(mainDir, ['commit', '-m', `linear ${i}`]);
    }

    const full = await buildRepoGraph(mainDir, { limit: 30 });
    expect(full.commits).toHaveLength(6);

    const condensed = condenseGraph(full);
    // Only main HEAD and tagged root should remain as anchors; 4 middle commits collapse into 1 span
    expect(condensed.anchorCount).toBe(2);
    expect(condensed.hiddenCommitCount).toBe(4);
    expect(condensed.spans).toHaveLength(1);
    expect(condensed.spans[0].commits.map((c) => c.subject)).toEqual([
      'linear 4',
      'linear 3',
      'linear 2',
      'linear 1',
    ]);
    expect(condensed.edges).toHaveLength(1);
    expect(condensed.edges[0].collapsedCount).toBe(4);
  });

  it('scopes buildRepoGraph to a single worktree when worktreePath is provided', async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gmon-wt-scope-'));
    tempDirs.push(baseDir);

    const mainDir = path.join(baseDir, 'main-repo');
    const wtDir = path.join(baseDir, 'wt-only');
    fs.mkdirSync(mainDir, { recursive: true });

    git(mainDir, ['init', '-b', 'main']);
    fs.writeFileSync(path.join(mainDir, 'README.md'), 'init\n');
    git(mainDir, ['add', '.']);
    git(mainDir, ['commit', '-m', 'shared base']);

    git(mainDir, ['worktree', 'add', '-b', 'feat/scoped', wtDir]);
    fs.writeFileSync(path.join(wtDir, 'wt.txt'), 'wt\n');
    git(wtDir, ['add', 'wt.txt']);
    git(wtDir, ['commit', '-m', 'scoped wt commit']);
    fs.writeFileSync(path.join(wtDir, 'dirty.txt'), 'wip\n');

    // Add an unrelated commit on main that should not appear in wt-only graph
    fs.writeFileSync(path.join(mainDir, 'main-only.txt'), 'main\n');
    git(mainDir, ['add', 'main-only.txt']);
    git(mainDir, ['commit', '-m', 'main only commit']);

    const scoped = await buildRepoGraph(mainDir, { worktreePath: wtDir });
    expect(scoped.worktreeBranch).toBe('feat/scoped');
    expect(scoped.worktreeName).toBe('wt-only');
    expect(scoped.worktreePath).toBe(fs.realpathSync(wtDir));

    const subjects = scoped.commits.map((c) => c.subject);
    expect(subjects).toContain('scoped wt commit');
    expect(subjects).toContain('shared base');
    expect(subjects).not.toContain('main only commit');

    // Only the targeted worktree badge/WIP should be attached
    const attachedWts = scoped.commits.flatMap((c) => c.worktrees);
    expect(attachedWts).toHaveLength(1);
    expect(attachedWts[0].branch).toBe('feat/scoped');
    expect(attachedWts[0].isDirty).toBe(true);
    expect(scoped.condensed).toBeDefined();
  });

  it('assigns distinct span IDs and isMergeEdge flags for diamond merge branches', async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gmon-diamond-'));
    tempDirs.push(baseDir);

    const repoDir = path.join(baseDir, 'repo');
    fs.mkdirSync(repoDir, { recursive: true });
    git(repoDir, ['init', '-b', 'main']);

    fs.writeFileSync(path.join(repoDir, 'base.txt'), '0\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'fork base']);

    // Side branch with 3 commits
    git(repoDir, ['checkout', '-b', 'side']);
    for (let i = 1; i <= 3; i++) {
      fs.writeFileSync(path.join(repoDir, `side-${i}.txt`), `${i}\n`);
      git(repoDir, ['add', '.']);
      git(repoDir, ['commit', '-m', `side ${i}`]);
    }

    // Main branch with 2 commits, then merge side and delete side branch ref
    git(repoDir, ['checkout', 'main']);
    for (let i = 1; i <= 2; i++) {
      fs.writeFileSync(path.join(repoDir, `main-${i}.txt`), `${i}\n`);
      git(repoDir, ['add', '.']);
      git(repoDir, ['commit', '-m', `main ${i}`]);
    }
    git(repoDir, ['merge', '--no-ff', 'side', '-m', 'merge side into main']);
    git(repoDir, ['branch', '-d', 'side']);

    const full = await buildRepoGraph(repoDir, { limit: 50 });
    const condensed = condenseGraph(full);

    expect(condensed.spans).toHaveLength(2);
    expect(condensed.spans[0].id).not.toBe(condensed.spans[1].id);
    expect(condensed.spans[0].isMergeEdge).toBe(false);
    expect(condensed.spans[0].commits).toHaveLength(2);
    expect(condensed.spans[1].isMergeEdge).toBe(true);
    expect(condensed.spans[1].commits).toHaveLength(3);
  });
});
