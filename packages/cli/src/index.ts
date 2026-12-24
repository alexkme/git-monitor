import path from 'node:path';
import { Command } from 'commander';
import {
  addExcludedPath,
  addWatchedRoot,
  analyzeRepository,
  buildRepoGraph,
  checkRemoteStatus,
  loadConfig,
  normalizeDirPath,
  removeExcludedPath,
  removeWatchedRoot,
  runWithConcurrency,
  scanAll,
  type RemoteCheckMode,
  type RepositorySummary,
  type WatchedRoot,
} from '@git-monitor/core';
import {
  formatGraph,
  formatInspect,
  formatRemoteChecks,
  formatRootsList,
  formatStatusTable,
} from './format.js';
import { resolveRepoTarget } from './resolve.js';

export interface CliIo {
  out: (text: string) => void;
  err: (text: string) => void;
}

const DEFAULT_IO: CliIo = {
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
};

export function createProgram(io: CliIo = DEFAULT_IO): Command {
  const program = new Command();
  program
    .name('gmon')
    .description(
      'Lightweight read-only Git repository, worktree & branch monitor',
    )
    .version('0.1.0')
    .option('-c, --config <path>', 'Path to config.json')
    .option('--no-color', 'Disable ANSI colors');

  const getGlobalOpts = () =>
    program.opts<{ config?: string; color?: boolean }>();

  // ── roots ──────────────────────────────────────────────
  const rootsCmd = program
    .command('roots')
    .description('Manage watched root directories');

  rootsCmd
    .command('list')
    .description('List watched root directories')
    .option('--json', 'Output JSON')
    .action((opts: { json?: boolean }) => {
      const globalOpts = getGlobalOpts();
      const config = loadConfig(globalOpts.config);
      if (opts.json) {
        io.out(JSON.stringify(config.roots, null, 2));
        return;
      }
      io.out(formatRootsList(config.roots, { color: globalOpts.color }));
    });

  rootsCmd
    .command('add <dir>')
    .description('Add a root directory to watch')
    .option('-l, --label <label>', 'Display label for the root')
    .option('-d, --depth <n>', 'Max scan depth', (v) => Number.parseInt(v, 10))
    .option('--json', 'Output JSON')
    .action(
      (
        dir: string,
        opts: { label?: string; depth?: number; json?: boolean },
      ) => {
        const globalOpts = getGlobalOpts();
        const res = addWatchedRoot(
          dir,
          { label: opts.label, maxDepth: opts.depth },
          globalOpts.config,
        );
        if (opts.json) {
          io.out(JSON.stringify(res, null, 2));
          return;
        }
        const verb = res.added ? 'Added' : 'Updated';
        io.out(`${verb} root: ${res.root.label} (${res.root.path})`);
      },
    );

  rootsCmd
    .command('remove <pathOrId>')
    .description('Remove a watched root directory')
    .option('--json', 'Output JSON')
    .action((pathOrId: string, opts: { json?: boolean }) => {
      const globalOpts = getGlobalOpts();
      const res = removeWatchedRoot(pathOrId, globalOpts.config);
      if (opts.json) {
        io.out(JSON.stringify(res, null, 2));
        return;
      }
      if (!res.removed) {
        io.err(`No watched root matched: ${pathOrId}`);
        process.exitCode = 1;
        return;
      }
      io.out(`Removed root: ${res.removed.label ?? res.removed.id} (${res.removed.path})`);
    });

  // ── ignore ─────────────────────────────────────────────
  const ignoreCmd = program
    .command('ignore')
    .description('Manage excluded paths (repositories or subdirectories to skip)');

  ignoreCmd
    .command('list')
    .description('List excluded paths')
    .option('--json', 'Output JSON')
    .action((opts: { json?: boolean }) => {
      const globalOpts = getGlobalOpts();
      const config = loadConfig(globalOpts.config);
      if (opts.json) {
        io.out(JSON.stringify(config.excludedPaths, null, 2));
        return;
      }
      if (config.excludedPaths.length === 0) {
        io.out('제외된 경로가 없습니다. `gmon ignore add <path>` 로 추가할 수 있습니다.');
        return;
      }
      for (const p of config.excludedPaths) {
        io.out(p);
      }
    });

  ignoreCmd
    .command('add <path>')
    .description('Exclude a repository or subdirectory path from scanning')
    .option('--json', 'Output JSON')
    .action((targetPath: string, opts: { json?: boolean }) => {
      const globalOpts = getGlobalOpts();
      const res = addExcludedPath(targetPath, globalOpts.config);
      if (opts.json) {
        io.out(JSON.stringify(res, null, 2));
        return;
      }
      io.out(res.added ? `Excluded: ${res.path}` : `Already excluded: ${res.path}`);
    });

  ignoreCmd
    .command('remove <path>')
    .description('Remove a path from the exclusion list')
    .option('--json', 'Output JSON')
    .action((targetPath: string, opts: { json?: boolean }) => {
      const globalOpts = getGlobalOpts();
      const res = removeExcludedPath(targetPath, globalOpts.config);
      if (opts.json) {
        io.out(JSON.stringify(res, null, 2));
        return;
      }
      if (!res.removed) {
        io.err(`No excluded path matched: ${targetPath}`);
        process.exitCode = 1;
        return;
      }
      io.out(`Restored: ${res.removed}`);
    });

  // ── status ─────────────────────────────────────────────
  program
    .command('status')
    .description('Scan watched roots and summarize Git repository status')
    .option('--dirty', 'Show only repositories with uncommitted changes')
    .option('--unpushed', 'Show only repositories with unpushed commits')
    .option('--behind', 'Show only repositories behind upstream')
    .option('--stashed', 'Show only repositories with stashes')
    .option('--worktrees', 'Show only multi-worktree repositories')
    .option('--attention', 'Show only repositories needing attention')
    .option('--root <idOrPath>', 'Filter by watched root ID or path')
    .option('--path <dir>', 'Scan an ad-hoc directory instead of saved roots')
    .option('--json', 'Output JSON')
    .action(
      async (opts: {
        dirty?: boolean;
        unpushed?: boolean;
        behind?: boolean;
        stashed?: boolean;
        worktrees?: boolean;
        attention?: boolean;
        root?: string;
        path?: string;
        json?: boolean;
      }) => {
        const globalOpts = getGlobalOpts();
        const config = loadConfig(globalOpts.config);

        let overrideRoots: WatchedRoot[] | undefined;
        if (opts.path) {
          const normalized = normalizeDirPath(opts.path);
          overrideRoots = [
            {
              id: 'adhoc',
              path: normalized,
              label: path.basename(normalized),
              enabled: true,
            },
          ];
        } else if (opts.root) {
          const normalizedRoot = normalizeDirPath(opts.root);
          const matched = config.roots.filter(
            (r) =>
              r.id === opts.root ||
              r.label === opts.root ||
              normalizeDirPath(r.path) === normalizedRoot,
          );
          if (matched.length === 0) {
            throw new Error(`No watched root matched: ${opts.root}`);
          }
          overrideRoots = matched;
        }

        const result = await scanAll(config, { roots: overrideRoots });
        let filtered: RepositorySummary[] = result.repositories;

        if (opts.dirty) filtered = filtered.filter((r) => r.dirty.isDirty);
        if (opts.unpushed) {
          filtered = filtered.filter((r) => r.totalAhead > 0 || r.ahead > 0);
        }
        if (opts.behind) {
          filtered = filtered.filter((r) => r.totalBehind > 0 || r.behind > 0);
        }
        if (opts.stashed) filtered = filtered.filter((r) => r.stashes.length > 0);
        if (opts.worktrees) {
          filtered = filtered.filter((r) => r.worktreeCount > 1);
        }
        if (opts.attention) filtered = filtered.filter((r) => r.needsAttention);

        if (opts.json) {
          io.out(
            JSON.stringify(
              {
                ...result,
                repositories: filtered,
                filteredCount: filtered.length,
              },
              null,
              2,
            ),
          );
          return;
        }

        io.out(formatStatusTable(result, filtered, { color: globalOpts.color }));
      },
    );

  // ── inspect ────────────────────────────────────────────
  program
    .command('inspect <repo>')
    .description('Show detailed worktrees, branches, stashes, and tags for a repo')
    .option('--files', 'Include dirty file lists for each worktree')
    .option('--json', 'Output JSON')
    .action(async (repo: string, opts: { files?: boolean; json?: boolean }) => {
      const globalOpts = getGlobalOpts();
      const targetPath = await resolveRepoTarget(repo, globalOpts.config);
      const summary = await analyzeRepository(targetPath, {
        includeFiles: Boolean(opts.files),
      });

      if (opts.json) {
        io.out(JSON.stringify(summary, null, 2));
        return;
      }

      io.out(formatInspect(summary, { color: globalOpts.color }));
    });

  // ── graph ──────────────────────────────────────────────
  program
    .command('graph <repo>')
    .description('Show commit, branch, and worktree graph summary for a repo')
    .option('-n, --limit <n>', 'Max commits to include', (v) =>
      Number.parseInt(v, 10),
    )
    .option('--worktrees-only', 'Show only branches/commits reachable from active worktrees')
    .option('--json', 'Output JSON')
    .action(
      async (
        repo: string,
        opts: { limit?: number; worktreesOnly?: boolean; json?: boolean },
      ) => {
        const globalOpts = getGlobalOpts();
        const targetPath = await resolveRepoTarget(repo, globalOpts.config);
        const graph = await buildRepoGraph(targetPath, {
          limit: opts.limit ?? 30,
          activeWorktreeOnly: Boolean(opts.worktreesOnly),
        });

        if (opts.json) {
          io.out(JSON.stringify(graph, null, 2));
          return;
        }

        io.out(formatGraph(graph, { color: globalOpts.color }));
      },
    );

  // ── remote-check ───────────────────────────────────────
  program
    .command('remote-check [repo]')
    .description(
      'Compare local tracking refs with remotes (read-only ls-remote by default, or --fetch)',
    )
    .option('--fetch', 'Run git fetch --all --prune --no-tags instead of ls-remote')
    .option('--root <idOrPath>', 'Check only repos under a specific watched root')
    .option('--json', 'Output JSON')
    .action(
      async (
        repo: string | undefined,
        opts: { fetch?: boolean; root?: string; json?: boolean },
      ) => {
        const globalOpts = getGlobalOpts();
        const config = loadConfig(globalOpts.config);
        const mode: RemoteCheckMode = opts.fetch
          ? 'fetch'
          : config.remoteCheckMode;

        if (repo) {
          const targetPath = await resolveRepoTarget(repo, globalOpts.config);
          const result = await checkRemoteStatus(targetPath, { mode });
          if (opts.json) {
            io.out(JSON.stringify(result, null, 2));
            return;
          }
          io.out(formatRemoteChecks([result], { color: globalOpts.color }));
          return;
        }

        let roots = config.roots;
        if (opts.root) {
          const normalizedRoot = normalizeDirPath(opts.root);
          roots = config.roots.filter(
            (r) =>
              r.id === opts.root ||
              r.label === opts.root ||
              normalizeDirPath(r.path) === normalizedRoot,
          );
        }

        const scan = await scanAll(config, { roots });
        const results = await runWithConcurrency(
          scan.repositories,
          Math.min(config.concurrency, 4),
          (r) => checkRemoteStatus(r.mainPath, { mode }),
        );

        if (opts.json) {
          io.out(JSON.stringify(results, null, 2));
          return;
        }

        io.out(formatRemoteChecks(results, { color: globalOpts.color }));
      },
    );

  return program;
}

export {
  formatGraph,
  formatInspect,
  formatRemoteChecks,
  formatRootsList,
  formatStatusTable,
  resolveRepoTarget,
};
