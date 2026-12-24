import { existsSync } from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  analyzeRepository,
  buildRepoGraph,
  checkRemoteStatus,
  expandHomePath,
  getConfigPath,
  loadConfig,
  normalizeDirPath,
  runWithConcurrency,
  scanAll,
  type AttentionReason,
  type RemoteCheckMode,
  type RepositorySummary,
  type WatchedRoot,
} from '@git-monitor/core';

export interface CreateMcpServerOptions {
  configPath?: string;
}

function jsonText(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

async function resolveRepoPath(
  repo: string,
  configPath?: string,
): Promise<string> {
  const expanded = expandHomePath(repo);
  const normalized = normalizeDirPath(expanded);
  if (existsSync(normalized)) {
    return normalized;
  }

  const config = loadConfig(configPath);
  const scan = await scanAll(config);
  const lower = repo.toLowerCase();

  const byId = scan.repositories.find((r) => r.id === repo);
  if (byId) return byId.mainPath;

  const exactName = scan.repositories.filter(
    (r) => r.name.toLowerCase() === lower,
  );
  if (exactName.length === 1) return exactName[0].mainPath;
  if (exactName.length > 1) {
    throw new Error(
      `Multiple repositories match "${repo}": ${exactName
        .map((r) => `${r.name} (${r.mainPath})`)
        .join(', ')}`,
    );
  }

  const byWorktree = scan.repositories.filter((r) =>
    r.worktrees.some(
      (wt) => wt.name.toLowerCase() === lower || wt.path === repo,
    ),
  );
  if (byWorktree.length === 1) return byWorktree[0].mainPath;

  const partial = scan.repositories.filter(
    (r) =>
      r.name.toLowerCase().includes(lower) ||
      r.mainPath.toLowerCase().includes(lower),
  );
  if (partial.length === 1) return partial[0].mainPath;

  throw new Error(`Repository not found: "${repo}"`);
}

function buildRootsOverride(
  configRoots: WatchedRoot[],
  rootPath?: string,
  rootId?: string,
): WatchedRoot[] | undefined {
  if (rootPath) {
    const normalized = normalizeDirPath(rootPath);
    return [
      {
        id: 'adhoc',
        path: normalized,
        label: path.basename(normalized),
        enabled: true,
      },
    ];
  }
  if (rootId) {
    const normalized = normalizeDirPath(rootId);
    const matched = configRoots.filter(
      (r) =>
        r.id === rootId ||
        r.label === rootId ||
        normalizeDirPath(r.path) === normalized,
    );
    if (matched.length === 0) {
      throw new Error(`No watched root matched: "${rootId}"`);
    }
    return matched;
  }
  return undefined;
}

export function createGitMonitorMcpServer(
  options?: CreateMcpServerOptions,
): McpServer {
  const configPath = options?.configPath;

  const server = new McpServer({
    name: 'git-monitor',
    version: '0.1.0',
  });

  server.tool(
    'list_watched_roots',
    'List configured watched root directories and monitor settings (read-only).',
    {},
    async () => {
      const config = loadConfig(configPath);
      return jsonText({
        configPath: getConfigPath(configPath),
        remoteCheckMode: config.remoteCheckMode,
        defaultMaxDepth: config.defaultMaxDepth,
        concurrency: config.concurrency,
        ignoreDirs: config.ignoreDirs,
        excludedPaths: config.excludedPaths,
        roots: config.roots,
      });
    },
  );

  server.tool(
    'scan_repositories',
    'Scan watched root directories (or an ad-hoc directory) and return repository summaries with optional status filters (read-only).',
    {
      rootPath: z
        .string()
        .optional()
        .describe('Optional directory path to scan instead of saved roots'),
      rootId: z
        .string()
        .optional()
        .describe('Optional watched root ID, label, or path to filter'),
      dirtyOnly: z.boolean().optional(),
      unpushedOnly: z.boolean().optional(),
      behindOnly: z.boolean().optional(),
      stashedOnly: z.boolean().optional(),
      multiWorktreeOnly: z.boolean().optional(),
      attentionOnly: z.boolean().optional(),
      includeFiles: z
        .boolean()
        .optional()
        .describe('Include dirty file paths per worktree (default: false)'),
    },
    async (args) => {
      const config = loadConfig(configPath);
      const roots = buildRootsOverride(config.roots, args.rootPath, args.rootId);
      const scan = await scanAll(config, {
        roots,
        includeFiles: args.includeFiles ?? false,
      });

      let filtered: RepositorySummary[] = scan.repositories;
      if (args.dirtyOnly) filtered = filtered.filter((r) => r.dirty.isDirty);
      if (args.unpushedOnly) {
        filtered = filtered.filter((r) => r.totalAhead > 0 || r.ahead > 0);
      }
      if (args.behindOnly) {
        filtered = filtered.filter((r) => r.totalBehind > 0 || r.behind > 0);
      }
      if (args.stashedOnly) {
        filtered = filtered.filter((r) => r.stashes.length > 0);
      }
      if (args.multiWorktreeOnly) {
        filtered = filtered.filter((r) => r.worktreeCount > 1);
      }
      if (args.attentionOnly) {
        filtered = filtered.filter((r) => r.needsAttention);
      }

      return jsonText({
        scannedAt: scan.scannedAt,
        durationMs: scan.durationMs,
        stats: scan.stats,
        filteredCount: filtered.length,
        repositories: filtered,
        errors: scan.errors,
      });
    },
  );

  server.tool(
    'get_repository_detail',
    'Inspect a single Git repository by path, name, or ID, returning worktrees, branches, remote branches, stashes, tags, and dirty files (read-only).',
    {
      repo: z
        .string()
        .min(1)
        .describe('Repository path, name, worktree name, or repo ID'),
      includeFiles: z
        .boolean()
        .optional()
        .describe('Include dirty file entries per worktree (default: true)'),
    },
    async (args) => {
      const targetPath = await resolveRepoPath(args.repo, configPath);
      const detail = await analyzeRepository(targetPath, {
        includeFiles: args.includeFiles ?? true,
      });
      return jsonText(detail);
    },
  );

  server.tool(
    'get_worktree_summary',
    'Summarize all worktrees across watched repositories or a single repository (read-only).',
    {
      repo: z
        .string()
        .optional()
        .describe('Optional single repo path/name/ID; omit to inspect all watched repos'),
      dirtyOnly: z.boolean().optional(),
      prunableOrLockedOnly: z.boolean().optional(),
      multiWorktreeReposOnly: z.boolean().optional(),
    },
    async (args) => {
      let repos: RepositorySummary[];
      if (args.repo) {
        const targetPath = await resolveRepoPath(args.repo, configPath);
        repos = [await analyzeRepository(targetPath, { includeFiles: false })];
      } else {
        const config = loadConfig(configPath);
        const scan = await scanAll(config);
        repos = scan.repositories;
      }

      if (args.multiWorktreeReposOnly) {
        repos = repos.filter((r) => r.worktreeCount > 1);
      }

      const worktrees = repos.flatMap((repo) =>
        repo.worktrees
          .filter((wt) => {
            if (args.dirtyOnly && !wt.dirty.isDirty) return false;
            if (
              args.prunableOrLockedOnly &&
              !(wt.prunable || wt.missing || wt.locked)
            ) {
              return false;
            }
            return true;
          })
          .map((wt) => ({
            repoId: repo.id,
            repoName: repo.name,
            repoMainPath: repo.mainPath,
            ...wt,
          })),
      );

      return jsonText({
        repositoryCount: repos.length,
        worktreeCount: worktrees.length,
        worktrees,
      });
    },
  );

  server.tool(
    'get_branch_graph',
    'Build a commit DAG with lane assignments, local/remote branch refs, tags, and worktree badges for a repository (read-only).',
    {
      repo: z
        .string()
        .min(1)
        .describe('Repository path, name, worktree name, or repo ID'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(200)
        .optional()
        .describe('Maximum number of commits to return (default: 40)'),
      activeWorktreeOnly: z
        .boolean()
        .optional()
        .describe('If true, limit commit history to active worktree branches/HEADs'),
    },
    async (args) => {
      const targetPath = await resolveRepoPath(args.repo, configPath);
      const graph = await buildRepoGraph(targetPath, {
        limit: args.limit ?? 40,
        activeWorktreeOnly: args.activeWorktreeOnly ?? false,
      });
      return jsonText(graph);
    },
  );

  server.tool(
    'check_remote_status',
    'Compare local tracking refs against remotes. Uses non-mutating `git ls-remote` by default, or optional `fetch` mode.',
    {
      repo: z
        .string()
        .optional()
        .describe('Optional single repo path/name/ID; omit to check all watched repos'),
      rootId: z
        .string()
        .optional()
        .describe('Optional watched root ID or path when checking multiple repos'),
      mode: z
        .enum(['ls-remote', 'fetch'])
        .optional()
        .describe('Remote check mode (default: ls-remote)'),
    },
    async (args) => {
      const config = loadConfig(configPath);
      const mode: RemoteCheckMode = args.mode ?? config.remoteCheckMode;

      if (args.repo) {
        const targetPath = await resolveRepoPath(args.repo, configPath);
        const result = await checkRemoteStatus(targetPath, { mode });
        return jsonText({ mode, count: 1, results: [result] });
      }

      const roots = buildRootsOverride(config.roots, undefined, args.rootId);
      const scan = await scanAll(config, { roots });
      const results = await runWithConcurrency(
        scan.repositories,
        Math.min(config.concurrency, 4),
        (r) => checkRemoteStatus(r.mainPath, { mode }),
      );

      return jsonText({
        mode,
        count: results.length,
        updatedCount: results.filter((r) => r.hasRemoteUpdates).length,
        results,
      });
    },
  );

  server.tool(
    'find_attention_needed',
    'Find repositories requiring attention (conflicts, dirty files, unpushed commits, behind upstream, gone upstream, stashes, prunable/locked worktrees, detached HEAD) grouped by severity (read-only).',
    {
      rootPath: z.string().optional(),
      rootId: z.string().optional(),
      reasons: z
        .array(
          z.enum([
            'dirty',
            'conflicted',
            'unpushed',
            'behind',
            'upstream-gone',
            'stashed',
            'worktree-prunable',
            'worktree-locked',
            'detached-head',
            'remote-updates',
          ]),
        )
        .optional()
        .describe('Filter by specific attention reasons'),
    },
    async (args) => {
      const config = loadConfig(configPath);
      const roots = buildRootsOverride(config.roots, args.rootPath, args.rootId);
      const scan = await scanAll(config, { roots });
      const reasonFilter = args.reasons ? new Set<AttentionReason>(args.reasons) : null;

      const attentionRepos = scan.repositories
        .filter((r) => r.needsAttention)
        .filter((r) =>
          reasonFilter
            ? r.attentionReasons.some((reason) => reasonFilter.has(reason))
            : true,
        );

      const byReason: Record<string, Array<{ id: string; name: string; mainPath: string }>> = {};
      for (const repo of attentionRepos) {
        for (const reason of repo.attentionReasons) {
          if (reasonFilter && !reasonFilter.has(reason)) continue;
          if (!byReason[reason]) byReason[reason] = [];
          byReason[reason].push({
            id: repo.id,
            name: repo.name,
            mainPath: repo.mainPath,
          });
        }
      }

      return jsonText({
        scannedAt: scan.scannedAt,
        totalRepositories: scan.stats.totalRepositories,
        attentionCount: attentionRepos.length,
        byReason,
        repositories: attentionRepos.map((r) => ({
          id: r.id,
          name: r.name,
          mainPath: r.mainPath,
          currentBranch: r.currentBranch,
          attentionReasons: r.attentionReasons,
          dirty: r.dirty,
          worktreeCount: r.worktreeCount,
          dirtyWorktreeCount: r.dirtyWorktreeCount,
          totalAhead: r.totalAhead,
          totalBehind: r.totalBehind,
          stashCount: r.stashes.length,
          latestTag: r.latestTag,
          lastCommitDate: r.lastCommitDate,
        })),
      });
    },
  );

  return server;
}
