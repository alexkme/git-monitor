import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { addWatchedRoot } from '@git-monitor/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGitMonitorMcpServer } from '../src/index.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'MCP Test',
      GIT_AUTHOR_EMAIL: 'mcp@example.com',
      GIT_COMMITTER_NAME: 'MCP Test',
      GIT_COMMITTER_EMAIL: 'mcp@example.com',
    },
  }).trim();
}

function parseToolJson<T>(res: { content?: unknown }): T {
  const arr = res.content as Array<{ type: string; text?: string }>;
  const text = arr?.[0]?.text ?? '{}';
  return JSON.parse(text) as T;
}

describe('@git-monitor/mcp', () => {
  let tmpDir: string;
  let workspaceDir: string;
  let configFile: string;
  let remoteDir: string;
  let repoDir: string;
  let wtDir: string;
  let client: Client;

  beforeAll(async () => {
    tmpDir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'gmon-mcp-test-')),
    );
    workspaceDir = path.join(tmpDir, 'ws');
    configFile = path.join(tmpDir, 'config.json');
    remoteDir = path.join(tmpDir, 'origin.git');
    repoDir = path.join(workspaceDir, 'service-a');
    wtDir = path.join(workspaceDir, 'service-a-hotfix');

    fs.mkdirSync(workspaceDir, { recursive: true });
    fs.mkdirSync(remoteDir, { recursive: true });
    git(remoteDir, ['init', '--bare', '--initial-branch=main']);

    fs.mkdirSync(repoDir, { recursive: true });
    git(repoDir, ['init', '--initial-branch=main']);
    git(repoDir, ['remote', 'add', 'origin', remoteDir]);
    fs.writeFileSync(path.join(repoDir, 'index.ts'), 'export const a = 1;\n');
    git(repoDir, ['add', 'index.ts']);
    git(repoDir, ['commit', '-m', 'chore: init']);
    git(repoDir, ['tag', 'v1.0.0']);
    git(repoDir, ['push', '-u', 'origin', 'main']);

    // Unpushed commit on main + stash + dirty linked worktree
    fs.writeFileSync(path.join(repoDir, 'index.ts'), 'export const a = 2;\n');
    git(repoDir, ['add', 'index.ts']);
    git(repoDir, ['commit', '-m', 'feat: bump a']);

    fs.writeFileSync(path.join(repoDir, 'temp.txt'), 'stash me\n');
    git(repoDir, ['stash', 'push', '-u', '-m', 'wip temp']);

    git(repoDir, ['worktree', 'add', '-b', 'hotfix/1', wtDir]);
    fs.writeFileSync(path.join(wtDir, 'patch.txt'), 'dirty\n');

    addWatchedRoot(workspaceDir, { label: 'ws' }, configFile);

    const server = createGitMonitorMcpServer({ configPath: configFile });
    client = new Client({ name: 'mcp-test-client', version: '0.1.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
  });

  afterAll(async () => {
    await client.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('registers all 7 read-only MCP tools', async () => {
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'check_remote_status',
      'find_attention_needed',
      'get_branch_graph',
      'get_repository_detail',
      'get_worktree_summary',
      'list_watched_roots',
      'scan_repositories',
    ]);
  });

  it('lists watched roots and scans repositories', async () => {
    const rootsRes = await client.callTool({
      name: 'list_watched_roots',
      arguments: {},
    });
    const rootsData = parseToolJson<{ roots: Array<{ path: string }> }>(rootsRes);
    expect(rootsData.roots).toHaveLength(1);
    expect(rootsData.roots[0].path).toBe(workspaceDir);

    const scanRes = await client.callTool({
      name: 'scan_repositories',
      arguments: { attentionOnly: true },
    });
    const scanData = parseToolJson<{
      filteredCount: number;
      repositories: Array<{ name: string; worktreeCount: number }>;
    }>(scanRes);
    expect(scanData.filteredCount).toBe(1);
    expect(scanData.repositories[0].name).toBe('service-a');
    expect(scanData.repositories[0].worktreeCount).toBe(2);
  });

  it('returns repository detail, worktree summary, graph, remote check, and attention report', async () => {
    const detailRes = await client.callTool({
      name: 'get_repository_detail',
      arguments: { repo: 'service-a', includeFiles: true },
    });
    const detail = parseToolJson<{
      name: string;
      stashes: unknown[];
      latestTag?: { name: string; commitsSinceTag?: number };
    }>(detailRes);
    expect(detail.name).toBe('service-a');
    expect(detail.stashes).toHaveLength(1);
    expect(detail.latestTag?.name).toBe('v1.0.0');
    expect(detail.latestTag?.commitsSinceTag).toBe(1);

    const wtRes = await client.callTool({
      name: 'get_worktree_summary',
      arguments: { dirtyOnly: true },
    });
    const wtData = parseToolJson<{
      worktreeCount: number;
      worktrees: Array<{ name: string }>;
    }>(wtRes);
    expect(wtData.worktreeCount).toBe(1);
    expect(wtData.worktrees[0].name).toBe('service-a-hotfix');

    const graphRes = await client.callTool({
      name: 'get_branch_graph',
      arguments: { repo: 'service-a', limit: 20 },
    });
    const graphData = parseToolJson<{ commits: Array<{ tags: string[] }> }>(
      graphRes,
    );
    expect(graphData.commits.length).toBeGreaterThanOrEqual(2);
    expect(graphData.commits.some((c) => c.tags.includes('v1.0.0'))).toBe(true);

    const remoteRes = await client.callTool({
      name: 'check_remote_status',
      arguments: { repo: 'service-a', mode: 'ls-remote' },
    });
    const remoteData = parseToolJson<{
      mode: string;
      count: number;
      results: Array<{ entries: Array<{ reachable: boolean }> }>;
    }>(remoteRes);
    expect(remoteData.mode).toBe('ls-remote');
    expect(remoteData.results[0].entries[0].reachable).toBe(true);

    const attnRes = await client.callTool({
      name: 'find_attention_needed',
      arguments: {},
    });
    const attnData = parseToolJson<{
      attentionCount: number;
      byReason: Record<string, unknown[]>;
    }>(attnRes);
    expect(attnData.attentionCount).toBe(1);
    expect(attnData.byReason.dirty).toHaveLength(1);
    expect(attnData.byReason.unpushed).toHaveLength(1);
    expect(attnData.byReason.stashed).toHaveLength(1);
  });
});
