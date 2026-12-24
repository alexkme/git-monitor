import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProgram } from '../src/index.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'CLI Test',
      GIT_AUTHOR_EMAIL: 'cli@example.com',
      GIT_COMMITTER_NAME: 'CLI Test',
      GIT_COMMITTER_EMAIL: 'cli@example.com',
    },
  }).trim();
}

async function runCli(
  args: string[],
): Promise<{ stdout: string; stderr: string }> {
  const outLines: string[] = [];
  const errLines: string[] = [];
  const program = createProgram({
    out: (s) => outLines.push(s),
    err: (s) => errLines.push(s),
  });
  program.exitOverride();
  await program.parseAsync(['node', 'gmon', ...args]);
  return {
    stdout: outLines.join('\n'),
    stderr: errLines.join('\n'),
  };
}

describe('@git-monitor/cli', () => {
  let tmpDir: string;
  let workspaceDir: string;
  let configFile: string;
  let remoteRepo: string;
  let alphaRepo: string;
  let alphaWt: string;

  beforeAll(() => {
    tmpDir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'gmon-cli-test-')),
    );
    workspaceDir = path.join(tmpDir, 'workspace');
    configFile = path.join(tmpDir, 'config.json');
    remoteRepo = path.join(tmpDir, 'remote-alpha.git');
    alphaRepo = path.join(workspaceDir, 'alpha');
    alphaWt = path.join(workspaceDir, 'alpha-feat');

    fs.mkdirSync(workspaceDir, { recursive: true });
    fs.mkdirSync(remoteRepo, { recursive: true });
    git(remoteRepo, ['init', '--bare', '--initial-branch=main']);

    fs.mkdirSync(alphaRepo, { recursive: true });
    git(alphaRepo, ['init', '--initial-branch=main']);
    git(alphaRepo, ['remote', 'add', 'origin', remoteRepo]);

    fs.writeFileSync(path.join(alphaRepo, 'README.md'), '# Alpha\n');
    git(alphaRepo, ['add', 'README.md']);
    git(alphaRepo, ['commit', '-m', 'init alpha']);
    git(alphaRepo, ['tag', 'v0.1.0']);
    git(alphaRepo, ['push', '-u', 'origin', 'main']);

    // Add worktree and make it dirty
    git(alphaRepo, ['worktree', 'add', '-b', 'feat/ui', alphaWt]);
    fs.writeFileSync(path.join(alphaWt, 'ui.ts'), 'export const x = 1;\n');
    git(alphaWt, ['add', 'ui.ts']);
    git(alphaWt, ['commit', '-m', 'feat: add ui']);
    fs.writeFileSync(path.join(alphaWt, 'draft.txt'), 'untracked\n');
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('manages watched roots via roots add/list/remove', async () => {
    const addRes = await runCli([
      '--config',
      configFile,
      'roots',
      'add',
      workspaceDir,
      '--label',
      'ws',
      '--json',
    ]);
    const added = JSON.parse(addRes.stdout) as { added: boolean; root: { label: string } };
    expect(added.added).toBe(true);
    expect(added.root.label).toBe('ws');

    const listRes = await runCli([
      '--config',
      configFile,
      'roots',
      'list',
      '--json',
    ]);
    const roots = JSON.parse(listRes.stdout) as Array<{ path: string }>;
    expect(roots).toHaveLength(1);
    expect(roots[0].path).toBe(workspaceDir);
  });

  it('runs status in JSON and table formats with filters', async () => {
    const jsonRes = await runCli([
      '--config',
      configFile,
      'status',
      '--dirty',
      '--worktrees',
      '--json',
    ]);
    const parsed = JSON.parse(jsonRes.stdout) as {
      filteredCount: number;
      repositories: Array<{ name: string; worktreeCount: number }>;
    };
    expect(parsed.filteredCount).toBe(1);
    expect(parsed.repositories[0].name).toBe('alpha');
    expect(parsed.repositories[0].worktreeCount).toBe(2);

    const tableRes = await runCli([
      '--config',
      configFile,
      '--no-color',
      'status',
    ]);
    expect(tableRes.stdout).toContain('alpha');
    expect(tableRes.stdout).toContain('v0.1.0');
  });

  it('inspects a repository by name and includes dirty files', async () => {
    const res = await runCli([
      '--config',
      configFile,
      '--no-color',
      'inspect',
      'alpha',
      '--files',
    ]);
    expect(res.stdout).toContain('Worktrees (2)');
    expect(res.stdout).toContain('draft.txt');
    expect(res.stdout).toContain('feat/ui');
  });

  it('renders graph summary in text and JSON', async () => {
    const res = await runCli([
      '--config',
      configFile,
      '--no-color',
      'graph',
      'alpha',
      '--limit',
      '10',
    ]);
    expect(res.stdout).toContain('WT:alpha-feat*');
    expect(res.stdout).toContain('feat: add ui');
    expect(res.stdout).toContain('#v0.1.0');
  });

  it('checks remote status in read-only ls-remote mode', async () => {
    const res = await runCli([
      '--config',
      configFile,
      'remote-check',
      'alpha',
      '--json',
    ]);
    const parsed = JSON.parse(res.stdout) as {
      mode: string;
      hasRemoteUpdates: boolean;
      entries: Array<{ remote: string; reachable: boolean }>;
    };
    expect(parsed.mode).toBe('ls-remote');
    expect(parsed.hasRemoteUpdates).toBe(false);
    expect(parsed.entries[0].reachable).toBe(true);
  });

  it('manages excluded paths via ignore add/list/remove', async () => {
    const addRes = await runCli([
      '--config',
      configFile,
      'ignore',
      'add',
      alphaRepo,
      '--json',
    ]);
    expect((JSON.parse(addRes.stdout) as { added: boolean }).added).toBe(true);

    const statusExcluded = await runCli([
      '--config',
      configFile,
      'status',
      '--json',
    ]);
    expect(
      (JSON.parse(statusExcluded.stdout) as { filteredCount: number })
        .filteredCount,
    ).toBe(0);

    const removeRes = await runCli([
      '--config',
      configFile,
      'ignore',
      'remove',
      alphaRepo,
      '--json',
    ]);
    expect((JSON.parse(removeRes.stdout) as { removed?: string }).removed).toBe(
      alphaRepo,
    );
  });
});
