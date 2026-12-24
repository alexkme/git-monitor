import { existsSync } from 'node:fs';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import {
  analyzeRepository,
  type RepositorySummary,
} from '@git-monitor/core';

interface WatchedRepoEntry {
  repoId: string;
  mainPath: string;
  commonGitDir: string;
  rootId?: string;
}

export class GitRepoWatcher {
  private watcher: FSWatcher | null = null;
  private pathToRepo = new Map<string, WatchedRepoEntry>();
  private debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private onUpdated: (repo: RepositorySummary) => void;

  constructor(onUpdated: (repo: RepositorySummary) => void) {
    this.onUpdated = onUpdated;
  }

  async syncRepositories(repos: RepositorySummary[]): Promise<void> {
    await this.close();
    if (repos.length === 0) return;

    const watchTargets: string[] = [];
    this.pathToRepo.clear();

    for (const repo of repos) {
      const entry: WatchedRepoEntry = {
        repoId: repo.id,
        mainPath: repo.mainPath,
        commonGitDir: repo.commonGitDir,
        rootId: repo.rootId,
      };

      const candidates = [
        path.join(repo.commonGitDir, 'HEAD'),
        path.join(repo.commonGitDir, 'index'),
        path.join(repo.commonGitDir, 'packed-refs'),
        path.join(repo.commonGitDir, 'refs', 'heads'),
        path.join(repo.commonGitDir, 'refs', 'remotes'),
        path.join(repo.commonGitDir, 'refs', 'tags'),
        path.join(repo.commonGitDir, 'refs', 'stash'),
        path.join(repo.commonGitDir, 'worktrees'),
      ];

      for (const target of candidates) {
        if (existsSync(target)) {
          watchTargets.push(target);
          this.pathToRepo.set(target, entry);
        }
      }
    }

    if (watchTargets.length === 0) return;

    this.watcher = chokidar.watch(watchTargets, {
      ignoreInitial: true,
      depth: 3,
      awaitWriteFinish: {
        stabilityThreshold: 150,
        pollInterval: 50,
      },
      ignored: [/\.lock$/],
    });

    const handleEvent = (changedPath: string) => {
      const entry = this.findEntryForPath(changedPath);
      if (!entry) return;
      this.scheduleRefresh(entry);
    };

    this.watcher.on('change', handleEvent);
    this.watcher.on('add', handleEvent);
    this.watcher.on('unlink', handleEvent);
    this.watcher.on('error', () => {
      // Ignore transient watcher errors (e.g. deleted temp refs)
    });
  }

  private findEntryForPath(changedPath: string): WatchedRepoEntry | undefined {
    const direct = this.pathToRepo.get(changedPath);
    if (direct) return direct;
    for (const [watchedPath, entry] of this.pathToRepo.entries()) {
      if (changedPath.startsWith(`${watchedPath}${path.sep}`)) {
        return entry;
      }
    }
    return undefined;
  }

  private scheduleRefresh(entry: WatchedRepoEntry): void {
    const existing = this.debounceTimers.get(entry.repoId);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.debounceTimers.delete(entry.repoId);
      analyzeRepository(entry.mainPath, {
        includeFiles: false,
        rootId: entry.rootId,
      })
        .then((summary) => {
          this.onUpdated(summary);
        })
        .catch(() => {
          // Repo might have been deleted or mid-rebase; next full scan will reconcile
        });
    }, 450);

    this.debounceTimers.set(entry.repoId, timer);
  }

  async close(): Promise<void> {
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
    if (this.watcher) {
      const old = this.watcher;
      this.watcher = null;
      await old.close().catch(() => undefined);
    }
  }
}
